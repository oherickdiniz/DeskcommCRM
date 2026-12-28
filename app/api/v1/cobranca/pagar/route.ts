/**
 * POST /api/v1/cobranca/pagar — a página de pagamento do Mercado Pago
 * (`/cobranca/pagar/<token>`): cria o checkout da forma escolhida, ou confere se o
 * pagamento já entrou.
 *
 * Pública: quem paga recebeu o link por e-mail ou WhatsApp e pode não ter login. A
 * autoridade é o token (HMAC, `lib/cobranca/pagina-de-pagamento.ts`), que diz a
 * empresa; o valor sai sempre do banco, nunca do corpo. Antes de criar o checkout o
 * provedor é relido: quem já pagou não paga de novo.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { marcaDaSaida } from "@/lib/branding/saida";
import { limiteDoProvedorPorOrg, recusaDoProvedor } from "@/lib/cobranca/falhas";
import { lerCobrancaDoLink, referenciaFoiPaga } from "@/lib/cobranca/pagar-pelo-link";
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
  z.strictObject({ acao: z.literal("pagar"), token, forma: z.enum(["pix", "cartao"]) }),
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
      return ok({ pago: await referenciaFoiPaga(admin, orgId, dono.tipo, corpo.data.referencia) }, { requestId });
    }

    const cobranca = await lerCobrancaDoLink(admin, corpo.data.token, new Date());
    if (cobranca === null) return fail("not_found", "Not found", 404, { requestId });
    if (cobranca.tipo === "nada_a_pagar") {
      return fail("state_conflict", "Não há nada a pagar neste link agora.", 409, { requestId });
    }
    const { forma } = corpo.data;
    const valorCents = forma === "pix" ? cobranca.pixCents : cobranca.cartaoCents;
    const marca = await marcaDaSaida(null);
    const t = (texto: string) => traduzir(texto, normalizarIdioma(cobranca.idioma));
    const base = (env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
    const url = await adaptadorDoMercadoPago().criarPreferencia({
      orgId,
      referencia: cobranca.referencia,
      titulo: `${marca.nome} — ${cobranca.pagina === "ajuste" ? `${t("Ajuste do upgrade")}: ` : ""}${cobranca.plano}`,
      valorCents,
      forma,
      urlDeVolta: `${base}/cobranca/pagar/${corpo.data.token}?voltou=${cobranca.referencia}`,
    });
    void audit({
      action: "cobranca.checkout_iniciado",
      actorUserId: null,
      organizationId: orgId,
      bypassedRls: true,
      resourceType: "cobranca_assinatura",
      resourceId: orgId,
      requestId,
      metadata: { provedor: "mercadopago", pagina: cobranca.pagina, forma, valor_cents: valorCents, referencia: cobranca.referencia },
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
