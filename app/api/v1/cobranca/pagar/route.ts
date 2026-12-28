/**
 * POST /api/v1/cobranca/pagar — a página de pagamento do Mercado Pago
 * (`/cobranca/pagar/<token>`): cria o checkout da forma escolhida, abre o cadastro do
 * cartão automático, para a cobrança automática, ou confere se o pagamento já entrou.
 *
 * Pública: quem paga recebeu o link por e-mail ou WhatsApp e pode não ter login. A
 * autoridade é o token (HMAC, `lib/cobranca/pagina-de-pagamento.ts`), que diz a
 * empresa; o valor sai sempre do banco, nunca do corpo. Antes de criar o checkout o
 * provedor é relido: quem já pagou não paga de novo.
 *
 * Mensalidade no cartão é sempre automática. Uma escolha nova ENCERRA primeiro o cartão
 * que já cobra e relê o provedor: se ele cobrou nesse meio tempo, o que se deve mudou. Quem tem o link pode parar a cobrança automática: o pior que isso faz é
 * a empresa voltar a pagar pelo link.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { marcaDaSaida } from "@/lib/branding/saida";
import { limiteDoProvedorPorOrg, recusaDoProvedor } from "@/lib/cobranca/falhas";
import { conferirReferencia, guardarCartao, lerCobrancaDoLink } from "@/lib/cobranca/pagar-pelo-link";
import { lerTokenDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { segredoDoWebhook } from "@/lib/cobranca/configuracao";
import { adaptadorDoMercadoPago } from "@/lib/cobranca/provedores";
import { ErroDoProvedor } from "@/lib/cobranca/provedores/contrato";
import { sincronizar } from "@/lib/cobranca/sincronizar";
import { env } from "@/lib/env";
import { ipDoCliente } from "@/lib/http/ip-do-cliente";
import { traduzir } from "@/lib/i18n/dicionario";
import { normalizarIdioma } from "@/lib/i18n/idiomas";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const token = z.string().max(80);
const corpoSchema = z.discriminatedUnion("acao", [
  // `email`: só no cartão da mensalidade. O Mercado Pago o exige; não é gravado nem auditado.
  z.strictObject({ acao: z.literal("pagar"), token, forma: z.enum(["pix", "cartao"]), email: z.string().trim().toLowerCase().email().max(120).optional() }),
  z.strictObject({ acao: z.literal("parar_cartao"), token }),
  z.strictObject({ acao: z.literal("conferir"), token, referencia: z.string().regex(/^crm-[a-z0-9-]{1,60}$/) }),
]);

const FORA_DO_AR = "O provedor de pagamento não respondeu. Nada mudou; tente de novo em alguns minutos.";
const muitas = (requestId: string) =>
  fail("rate_limited", "Muitas tentativas seguidas. Aguarde um minuto e tente de novo.", 429, { requestId, headers: { "Retry-After": "60" } });

export async function POST(req: NextRequest) {
  const requestId = randomUUID();
  // Por IP ANTES de ler corpo ou banco; por empresa antes de tocar o provedor.
  if (!(await checkRateLimit(`cobranca-pagar:ip:${ipDoCliente(req.headers) ?? "sem-ip"}`, 30, 60)).allowed) return muitas(requestId);
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) return fail("validation_failed", "Dados inválidos.", 422, { requestId });

  const admin = createAdminClient();
  const segredo = await segredoDoWebhook("mercadopago");
  const dono = segredo === null ? null : lerTokenDaPagina(corpo.data.token, segredo);
  if (dono === null || !(await moduloLigado(admin, "cobranca"))) return fail("not_found", "Not found", 404, { requestId });
  const { orgId } = dono;
  if (!(await limiteDoProvedorPorOrg(orgId))) return muitas(requestId);

  try {
    const leitura = await sincronizar(admin, orgId);
    if (leitura.tipo === "falhou") return fail("provedor_indisponivel", FORA_DO_AR, 503, { requestId });
    if (corpo.data.acao === "conferir") {
      return ok(await conferirReferencia(admin, orgId, dono.tipo, corpo.data.referencia), { requestId });
    }

    const nada = () => fail("state_conflict", "Não há nada a pagar neste link agora.", 409, { requestId });
    const ad = adaptadorDoMercadoPago();
    const auditar = (action: "cobranca.checkout_iniciado" | "cobranca.cartao_automatico_parado", metadata: Record<string, unknown>) =>
      void audit({
        action, actorUserId: null, organizationId: orgId, bypassedRls: true,
        resourceType: "cobranca_assinatura", resourceId: orgId, requestId, metadata: { provedor: "mercadopago", ...metadata },
      });
    let cobranca = await lerCobrancaDoLink(admin, corpo.data.token, new Date());
    if (cobranca === null) return fail("not_found", "Not found", 404, { requestId });
    if (cobranca.tipo === "nada_a_pagar") return nada();
    const pedido = corpo.data;
    if (cobranca.tipo === "mensalidade") {
      // O que se pediu cabe? Confere ANTES de encerrar o cartão que já funciona.
      if (pedido.acao === "pagar" && pedido.forma === "pix" && !cobranca.aPagar) return nada();
      if (pedido.acao === "pagar" && pedido.forma === "cartao" && !pedido.email) {
        return fail("validation_failed", "Informe o e-mail de quem vai pagar.", 422, { requestId });
      }
      const { cartao } = cobranca.assinatura;
      // Cadastro aberto e nunca concluído não impede o Pix: ele segue na referência, e se um
      // dia cobrar, conta como período pago. Trocar de cartão o encerra, senão ele se perderia.
      if (cartao && !(cartao.estado === "parado" && pedido.acao === "pagar" && pedido.forma === "pix")) {
        await ad.encerrarCartao(cartao.id);
        if (cartao.estado !== "parado") {
          auditar("cobranca.cartao_automatico_parado", { motivo: pedido.acao === "parar_cartao" ? "pedido" : `troca_para_${pedido.forma}` });
        }
        const releitura = await sincronizar(admin, orgId);
        if (releitura.tipo !== "aplicada") return fail("provedor_indisponivel", FORA_DO_AR, 503, { requestId });
        cobranca = await lerCobrancaDoLink(admin, pedido.token, new Date());
        if (cobranca?.tipo !== "mensalidade") return nada();
      }
      if (pedido.acao === "parar_cartao") return ok({ parado: true }, { requestId });
      // Encerrado o cartão, ele pode ter cobrado no último instante: aí não há o que pagar por Pix.
      if (pedido.forma === "pix" && !cobranca.aPagar) return nada();
    } else if (pedido.acao === "parar_cartao") {
      return nada();
    }
    const { forma } = pedido;
    const valorCents = forma === "pix" ? cobranca.pixCents : cobranca.cartaoCents;
    const marca = await marcaDaSaida(null);
    const t = (texto: string) => traduzir(texto, normalizarIdioma(cobranca.idioma));
    const base = (env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
    const titulo = `${marca.nome} — ${cobranca.tipo === "ajuste" ? `${t("Ajuste do upgrade")}: ` : ""}${cobranca.plano}`;
    const urlDeVolta = `${base}/cobranca/pagar/${pedido.token}?voltou=${cobranca.referencia}`;
    let url: string;
    if (cobranca.tipo === "mensalidade" && forma === "cartao") {
      let novo: { id: string; url: string };
      try {
        novo = await ad.criarCobrancaNoCartao({ orgId, assinatura: cobranca.assinatura, titulo, valorCents, email: pedido.email!, urlDeVolta });
      } catch (e) {
        if (!(e instanceof ErroDoProvedor) || e.status !== 400) throw e;
        logger.warn("cobranca.cartao_automatico_recusado", { requestId, organization_id: orgId, codigo: e.codigo });
        return fail("provedor_recusou", "O Mercado Pago não abriu o cadastro do cartão. Confira o e-mail de quem vai pagar ou use o Pix.", 422, { requestId });
      }
      // Sem gravar, ninguém leria esta cobrança: melhor nem entregar o endereço dela.
      if (!(await guardarCartao(admin, orgId, cobranca.assinatura, novo.id))) {
        await ad.encerrarCartao(novo.id).catch(() => {});
        return fail("state_conflict", "Sua assinatura mudou agora há pouco. Recarregue a página e tente de novo.", 409, { requestId });
      }
      url = novo.url;
    } else {
      url = await ad.criarPreferencia({ orgId, referencia: cobranca.referencia, titulo, valorCents, forma, urlDeVolta });
    }
    auditar("cobranca.checkout_iniciado", {
      pagina: cobranca.tipo, forma, automatico: cobranca.tipo === "mensalidade" && forma === "cartao", valor_cents: valorCents, referencia: cobranca.referencia,
    });
    return ok({ url }, { requestId });
  } catch (e) {
    if (!(e instanceof ErroDoProvedor)) {
      logger.error("cobranca.pagar_pelo_link_falhou", { requestId, organization_id: orgId, erro: e instanceof Error ? e.message : "desconhecido" });
      return fail("internal_error", "Não foi possível gerar o link de pagamento. Tente de novo em instantes.", 500, { requestId });
    }
    logger.warn("cobranca.pagar_pelo_link_recusado", { requestId, organization_id: orgId, status: e.status, codigo: e.codigo });
    if (e.codigo === "forma_indisponivel") {
      return fail("provedor_recusou", "Esta forma de pagamento não está disponível agora. Use a outra.", 502, { requestId });
    }
    const r = recusaDoProvedor(e);
    return fail(r.code, r.message, r.status, { requestId });
  }
}
