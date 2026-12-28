import type { SupabaseClient } from "@supabase/supabase-js";

import { percentualDaTaxaDoCartao, segredoDoWebhook } from "@/lib/cobranca/configuracao";
import { lerTokenDaPagina, type TipoDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { adaptadorDoMercadoPago } from "@/lib/cobranca/provedores";
import { horaDePagar, lerAssinatura, referenciaDaCobranca, vencimentoDe } from "@/lib/cobranca/provedores/mercadopago";
import { valorNoCartao } from "@/lib/cobranca/taxa-do-cartao";

/**
 * O que o link de pagamento do Mercado Pago cobra AGORA, lido do banco. A página
 * mostra e a rota cobra pela mesma leitura: um link antigo nunca cobra um preço que
 * mudou, um ajuste desistido nem uma assinatura encerrada.
 */
export type CobrancaDoLink =
  | {
      tipo: "a_pagar";
      orgId: string;
      empresa: string;
      idioma: string | null;
      pagina: TipoDaPagina;
      referencia: string;
      plano: string;
      intervalo: "mes" | "ano";
      pixCents: number;
      cartaoCents: number;
      percentual: number;
    }
  | {
      tipo: "nada_a_pagar";
      orgId: string;
      empresa: string;
      idioma: string | null;
      /** `null` = não há assinatura em curso (cancelada, encerrada, ajuste desistido). */
      pagoAte: Date | null;
    };

/** `null` = link que não é nosso. Leitura de banco que falha LANÇA: nunca vira "nada a pagar". */
export async function lerCobrancaDoLink(admin: SupabaseClient, token: string, agora: Date): Promise<CobrancaDoLink | null> {
  const segredo = await segredoDoWebhook("mercadopago");
  const lido = segredo === null ? null : lerTokenDaPagina(token, segredo);
  if (lido === null) return null;
  const { orgId, tipo: pagina } = lido;
  const [org, assinatura] = await Promise.all([
    admin.from("organizations").select("display_name, locale").eq("id", orgId).maybeSingle(),
    admin
      .from("cobranca_assinaturas")
      .select("provedor, provedor_assinatura_id, plano_id, plano_agendado_id, cancela_no_fim, plano_troca_pendente_id, troca_status, troca_valor_cents, troca_pagamento_ref")
      .eq("organization_id", orgId)
      .maybeSingle(),
  ]);
  if (org.error || assinatura.error) throw new Error("cobranca: link de pagamento ilegível");
  if (!org.data) return null;
  const quem = { orgId, empresa: org.data.display_name as string, idioma: org.data.locale as string | null };
  const linha = assinatura.data;
  const a = linha?.provedor === "mercadopago" ? lerAssinatura(linha.provedor_assinatura_id) : null;
  if (!linha || a === null || a.encerrada) return { tipo: "nada_a_pagar", ...quem, pagoAte: null };

  let cobranca: { referencia: string; planoId: string; valorCents: number | null };
  if (pagina === "ajuste") {
    if (linha.troca_status !== "aguardando_pagamento" || !linha.troca_pagamento_ref || !linha.troca_valor_cents) {
      return { tipo: "nada_a_pagar", ...quem, pagoAte: null };
    }
    cobranca = { referencia: linha.troca_pagamento_ref, planoId: linha.plano_troca_pendente_id, valorCents: Number(linha.troca_valor_cents) };
  } else {
    if (linha.cancela_no_fim || !horaDePagar(a, agora)) {
      return { tipo: "nada_a_pagar", ...quem, pagoAte: a.pagos > 0 ? vencimentoDe(a) : null };
    }
    // Trocou para a próxima renovação: a mensalidade que se paga agora já é a dela.
    cobranca = { referencia: referenciaDaCobranca(orgId, a, a.pagos), planoId: linha.plano_agendado_id ?? linha.plano_id, valorCents: null };
  }
  const { data: plano, error } = await admin.from("cobranca_planos").select("nome, preco_cents, intervalo").eq("id", cobranca.planoId).maybeSingle();
  if (error || !plano) throw new Error("cobranca: plano do link de pagamento ilegível");
  const pixCents = cobranca.valorCents ?? Number(plano.preco_cents);
  const percentual = await percentualDaTaxaDoCartao();
  return {
    tipo: "a_pagar", ...quem, pagina, referencia: cobranca.referencia, plano: plano.nome as string,
    intervalo: plano.intervalo === "ano" ? "ano" : "mes",
    pixCents, cartaoCents: valorNoCartao(pixCents, percentual), percentual,
  };
}

/** A cobrança desta referência já foi paga? Lê depois de `sincronizar`, que avança a assinatura. */
export async function referenciaFoiPaga(admin: SupabaseClient, orgId: string, pagina: TipoDaPagina, referencia: string): Promise<boolean> {
  if (pagina === "ajuste") return (await adaptadorDoMercadoPago().lerPagamentoProporcional(referencia)) === "pago";
  const { data, error } = await admin.from("cobranca_assinaturas").select("provedor_assinatura_id").eq("organization_id", orgId).maybeSingle();
  if (error) throw new Error("cobranca: assinatura ilegível");
  const a = lerAssinatura(data?.provedor_assinatura_id);
  const n = Number(/-(\d{1,4})$/.exec(referencia)?.[1] ?? NaN);
  return a !== null && n < a.pagos && referencia === referenciaDaCobranca(orgId, a, n);
}
