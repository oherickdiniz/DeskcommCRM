/**
 * POST /api/v1/cobranca/pagar — a página de pagamento do Mercado Pago
 * (`/cobranca/pagar/<token>`): devolve o Pix (QR Code e copia e cola), cobra ou cadastra
 * o cartão, para a cobrança automática, ou confere se o pagamento já entrou.
 *
 * Pública: quem paga recebeu o link por e-mail ou WhatsApp e pode não ter login. A
 * autoridade é o token (HMAC, `lib/cobranca/pagina-de-pagamento.ts`), que diz a
 * empresa; o valor sai sempre do banco, nunca do corpo. Antes de cobrar o provedor é
 * relido: quem já pagou não paga de novo.
 *
 * O número do cartão nunca passa por aqui: chega um código de uso único que o navegador
 * pegou direto no Mercado Pago. Nome, e-mail e documento de quem paga vão ao provedor e
 * não são gravados nem auditados.
 *
 * Mensalidade no cartão é sempre automática, e existe no máximo UMA por empresa. Cartão
 * em dia é TROCADO no lugar (se o novo não passar, o antigo continua). Nos outros casos o
 * antigo é encerrado antes e o provedor é relido, porque ele pode ter cobrado nesse meio
 * tempo. Quem tem o link pode parar a cobrança automática: o pior que isso faz é a empresa
 * voltar a pagar pelo link.
 */
import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { z } from "zod";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { marcaDaSaida } from "@/lib/branding/saida";
import { documentoDoPagador } from "@/lib/cobranca/documento";
import { limiteDoProvedorPorOrg, recusaDoProvedor } from "@/lib/cobranca/falhas";
import { conferirReferencia, guardarCartao, lerCobrancaDoLink } from "@/lib/cobranca/pagar-pelo-link";
import { lerTokenDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { segredoDoWebhook } from "@/lib/cobranca/configuracao";
import { adaptadorDoMercadoPago } from "@/lib/cobranca/provedores";
import { ErroDoProvedor } from "@/lib/cobranca/provedores/contrato";
import { cadastroEmAndamento, reservaDeCartao } from "@/lib/cobranca/provedores/mercadopago";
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
const email = z.string().trim().toLowerCase().email().max(120);
/** Normaliza e confere o dígito: sai só com os caracteres do CPF ou CNPJ. */
const documento = z.string().max(20).transform((bruto, ctx) => {
  const lido = documentoDoPagador(bruto);
  if (lido === null) ctx.addIssue({ code: "custom", message: "documento inválido" });
  return lido ?? "";
});
const corpoSchema = z.discriminatedUnion("acao", [
  z.strictObject({ acao: z.literal("pix"), token, email, documento }),
  z.strictObject({
    acao: z.literal("cartao"), token, email, documento,
    /** O código de uso único do MercadoPago.js, e a bandeira (`visa`, `master`…). */
    cartao: z.string().regex(/^[A-Za-z0-9]{16,64}$/),
    metodo: z.string().regex(/^[a-z_]{2,30}$/),
  }),
  z.strictObject({ acao: z.literal("parar_cartao"), token }),
  z.strictObject({ acao: z.literal("conferir"), token, referencia: z.string().regex(/^crm-[a-z0-9-]{1,60}$/) }),
]);

/** Página pública com campo de cartão atrai quem testa cartão roubado: poucas tentativas por hora. */
const CARTOES_POR_HORA = 8;
const FORA_DO_AR = "O provedor de pagamento não respondeu. Nada mudou; tente de novo em alguns minutos.";
const muitas = (requestId: string) =>
  fail("rate_limited", "Muitas tentativas seguidas. Aguarde um minuto e tente de novo.", 429, { requestId, headers: { "Retry-After": "60" } });

/** Recusa de verdade (dados ou cartão): o provedor respondeu que NÃO fez. Limite, chave e queda não entram aqui. */
const foiRecusado = (e: unknown): e is ErroDoProvedor => e instanceof ErroDoProvedor && (e.status === 400 || e.status === 402 || e.status === 422);

/** A assinatura já guarda um cartão de verdade (este, ou qualquer um)? */
async function cartaoGuardado(admin: SupabaseClient, link: string, id: string | null): Promise<boolean> {
  const lida = await lerCobrancaDoLink(admin, link, new Date());
  const cartao = lida?.tipo === "mensalidade" ? lida.assinatura.cartao : undefined;
  return cartao !== undefined && (id === null ? cartao.estado !== "parado" : cartao.id === id);
}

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
    const mudou = () => fail("state_conflict", "Sua assinatura mudou agora há pouco. Recarregue a página e tente de novo.", 409, { requestId });
    const recusado = () => fail("cartao_recusado", "O cartão não foi aprovado. Confira os dados, tente outro cartão ou pague com Pix.", 422, { requestId });
    let cobranca = await lerCobrancaDoLink(admin, corpo.data.token, new Date());
    if (cobranca === null) return fail("not_found", "Not found", 404, { requestId });
    if (cobranca.tipo === "nada_a_pagar") return nada();
    const pedido = corpo.data;
    if (pedido.acao === "cartao" && !(await checkRateLimit(`cobranca-cartao:${orgId}`, CARTOES_POR_HORA, 3600)).allowed) {
      return fail("rate_limited", "Muitas tentativas com cartão. Tente de novo mais tarde ou pague com Pix.", 429, { requestId, headers: { "Retry-After": "3600" } });
    }
    const forma = pedido.acao === "pix" ? "pix" : "cartao";
    if (cobranca.tipo === "mensalidade") {
      if (cadastroEmAndamento(cobranca.assinatura, new Date())) {
        return fail("state_conflict", "Um cartão está sendo cadastrado agora. Aguarde dois minutos e recarregue a página.", 409, { requestId });
      }
      // O que se pediu cabe? Confere ANTES de mexer no cartão que já funciona.
      if (pedido.acao === "pix" && !cobranca.aPagar) return nada();
      const { cartao } = cobranca.assinatura;
      if (pedido.acao === "cartao" && cartao?.estado === "ativo") {
        try {
          await ad.trocarCartao({ id: cartao.id, cartao: pedido.cartao, valorCents: cobranca.cartaoCents });
        } catch (e) {
          if (!foiRecusado(e)) throw e;
          return recusado();
        }
        auditar("cobranca.checkout_iniciado", { pagina: "mensalidade", forma, automatico: true, troca_de_cartao: true, valor_cents: cobranca.cartaoCents, referencia: cobranca.referencia });
        return ok({ referencia: cobranca.referencia, trocado: true }, { requestId });
      }
      // Cartão parado não impede o Pix: ele segue na referência, e se um dia cobrar, conta
      // como período pago. Para cadastrar outro ele é encerrado, senão se perderia.
      if (cartao && !(cartao.estado === "parado" && pedido.acao === "pix")) {
        await ad.encerrarCartao(cobranca.assinatura);
        if (cartao.estado !== "parado") {
          auditar("cobranca.cartao_automatico_parado", { motivo: pedido.acao === "parar_cartao" ? "pedido" : `troca_para_${forma}` });
        }
        const releitura = await sincronizar(admin, orgId);
        if (releitura.tipo !== "aplicada") return fail("provedor_indisponivel", FORA_DO_AR, 503, { requestId });
        cobranca = await lerCobrancaDoLink(admin, pedido.token, new Date());
        if (cobranca?.tipo !== "mensalidade") return nada();
      }
      if (pedido.acao === "parar_cartao") return ok({ parado: true }, { requestId });
      // Encerrado o cartão, ele pode ter cobrado no último instante: aí não há o que pagar por Pix.
      if (pedido.acao === "pix" && !cobranca.aPagar) return nada();
    } else if (pedido.acao === "parar_cartao") {
      return nada();
    }
    const valorCents = forma === "pix" ? cobranca.pixCents : cobranca.cartaoCents;
    const marca = await marcaDaSaida(null);
    const t = (texto: string) => traduzir(texto, normalizarIdioma(cobranca!.idioma));
    const titulo = `${marca.nome} — ${cobranca.tipo === "ajuste" ? `${t("Ajuste do upgrade")}: ` : ""}${cobranca.plano}`;
    const { referencia } = cobranca;
    const avulsa = { orgId, referencia, titulo, valorCents, email: pedido.email, documento: pedido.documento };
    const auditarInicio = () =>
      auditar("cobranca.checkout_iniciado", { pagina: cobranca!.tipo, forma, automatico: cobranca!.tipo === "mensalidade" && forma === "cartao", valor_cents: valorCents, referencia });

    if (pedido.acao === "pix") {
      const pix = await ad.criarPix(avulsa);
      auditarInicio();
      return ok(
        { referencia, pix: { copia_e_cola: pix.copiaECola, imagem: pix.imagem, expira_em: pix.expiraEm.toISOString() } },
        { requestId, headers: { "cache-control": "no-store" } },
      );
    }
    if (cobranca.tipo === "ajuste") {
      auditarInicio();
      try {
        if (!(await ad.cobrarNoCartao({ ...avulsa, cartao: pedido.cartao, metodo: pedido.metodo }))) return recusado();
      } catch (e) {
        if (!foiRecusado(e)) throw e;
        return recusado();
      }
      return ok({ referencia }, { requestId });
    }

    // Reserva ANTES de pedir: a partir daqui o cartão pode ser cobrado, e quem ler a
    // assinatura no meio do caminho sabe que há um cadastro para procurar no provedor.
    const reservada = await guardarCartao(admin, orgId, cobranca.assinatura, reservaDeCartao(new Date()));
    if (reservada === null) return mudou();
    auditarInicio();
    const base = (env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
    let id: string;
    try {
      id = await ad.criarCobrancaNoCartao({
        orgId, assinatura: cobranca.assinatura, titulo, valorCents, email: pedido.email, cartao: pedido.cartao, urlDeVolta: `${base}/cobranca/pagar/${pedido.token}`,
      });
    } catch (e) {
      if (foiRecusado(e)) {
        await guardarCartao(admin, orgId, reservada, null);
        logger.warn("cobranca.cartao_automatico_recusado", { requestId, organization_id: orgId, codigo: e.codigo });
        return recusado();
      }
      // Pode ter sido criada: a reserva FICA, e a leitura procura a cobrança no provedor.
      logger.error("cobranca.cartao_automatico_sem_resposta", { requestId, organization_id: orgId, erro: e instanceof ErroDoProvedor ? e.codigo : "desconhecido" });
      await sincronizar(admin, orgId);
      if (await cartaoGuardado(admin, pedido.token, null)) return ok({ referencia }, { requestId });
      return fail("provedor_indisponivel", "O Mercado Pago não confirmou o cadastro do cartão. Aguarde dois minutos e recarregue a página antes de tentar de novo.", 503, { requestId });
    }
    if ((await guardarCartao(admin, orgId, reservada, { id, estado: "parado", contadas: 0 })) === null) {
      // Uma leitura no meio do caminho pode já ter achado este mesmo cadastro.
      await sincronizar(admin, orgId);
      if (!(await cartaoGuardado(admin, pedido.token, id))) {
        // Sem gravar, ninguém contaria o que este cartão pagar: a cobrança não pode ficar viva.
        await ad.encerrarCartao({ ...cobranca.assinatura, cartao: { id, estado: "parado", contadas: 0 } });
        return mudou();
      }
    }
    return ok({ referencia }, { requestId });
  } catch (e) {
    if (!(e instanceof ErroDoProvedor)) {
      logger.error("cobranca.pagar_pelo_link_falhou", { requestId, organization_id: orgId, erro: e instanceof Error ? e.message : "desconhecido" });
      return fail("internal_error", "Não foi possível concluir agora. Tente de novo.", 500, { requestId });
    }
    logger.warn("cobranca.pagar_pelo_link_recusado", { requestId, organization_id: orgId, status: e.status, codigo: e.codigo });
    if (e.codigo === "forma_indisponivel") {
      return fail("provedor_recusou", "Esta forma de pagamento não está disponível agora. Use a outra.", 502, { requestId });
    }
    const r = recusaDoProvedor(e);
    return fail(r.code, r.message, r.status, { requestId });
  }
}
