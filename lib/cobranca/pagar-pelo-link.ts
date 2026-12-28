import type { SupabaseClient } from "@supabase/supabase-js";

import { percentualDaTaxaDoCartao, segredoDoWebhook } from "@/lib/cobranca/configuracao";
import { lerTokenDaPagina, type TipoDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { adaptadorDoMercadoPago } from "@/lib/cobranca/provedores";
import {
  escreverAssinatura, horaDePagar, lerAssinatura, primeiraCobrancaDoCartao, referenciaDaCobranca, vencimentoDe,
  type AssinaturaDoMercadoPago, type CartaoAutomatico,
} from "@/lib/cobranca/provedores/mercadopago";
import { valorNoCartao } from "@/lib/cobranca/taxa-do-cartao";

interface Quem {
  orgId: string;
  empresa: string;
  idioma: string | null;
}

interface Precos {
  referencia: string;
  plano: string;
  intervalo: "mes" | "ano";
  pixCents: number;
  cartaoCents: number;
}

/**
 * O que o link de pagamento do Mercado Pago cobra AGORA, lido do banco. A página
 * mostra e a rota cobra pela mesma leitura: um link antigo nunca cobra um preço que
 * mudou, um ajuste desistido nem uma assinatura encerrada.
 */
export type CobrancaDoLink =
  /** O ajuste do upgrade: um pagamento só, por Pix ou cartão em 1x. */
  | ({ tipo: "ajuste" } & Quem & Precos)
  | ({
      tipo: "mensalidade";
      assinatura: AssinaturaDoMercadoPago;
      /** Dá para pagar por Pix agora: vencida, perto de vencer ou nunca paga, e sem o cartão cuidando dela. */
      aPagar: boolean;
      /** Até quando está pago; `null` = nada pago ainda. */
      pagoAte: Date | null;
      /** Quando sai a 1ª cobrança do cartão cadastrado agora; `null` = logo depois do cadastro. */
      inicioNoCartao: Date | null;
    } & Quem & Precos)
  /** Não há assinatura em curso (cancelada, encerrada) nem ajuste em aberto. */
  | ({ tipo: "nada_a_pagar" } & Quem);

/** `null` = link que não é nosso. Leitura de banco que falha LANÇA: nunca vira "nada a pagar". */
export async function lerCobrancaDoLink(admin: SupabaseClient, token: string, agora: Date): Promise<CobrancaDoLink | null> {
  const segredo = await segredoDoWebhook("mercadopago");
  const lido = segredo === null ? null : lerTokenDaPagina(token, segredo);
  if (lido === null) return null;
  const { orgId, tipo: pagina } = lido;
  const [org, lida] = await Promise.all([
    admin.from("organizations").select("display_name, locale").eq("id", orgId).maybeSingle(),
    admin
      .from("cobranca_assinaturas")
      .select("provedor, provedor_assinatura_id, plano_id, plano_agendado_id, cancela_no_fim, plano_troca_pendente_id, troca_status, troca_valor_cents, troca_pagamento_ref")
      .eq("organization_id", orgId)
      .maybeSingle(),
  ]);
  if (org.error || lida.error) throw new Error("cobranca: link de pagamento ilegível");
  if (!org.data) return null;
  const quem: Quem = { orgId, empresa: org.data.display_name as string, idioma: org.data.locale as string | null };
  const linha = lida.data;
  const a = linha?.provedor === "mercadopago" ? lerAssinatura(linha.provedor_assinatura_id) : null;
  if (!linha || a === null || a.encerrada) return { tipo: "nada_a_pagar", ...quem };

  async function precos(referencia: string, planoId: string, valorCents: number | null): Promise<Precos> {
    const { data: plano, error } = await admin.from("cobranca_planos").select("nome, preco_cents, intervalo").eq("id", planoId).maybeSingle();
    if (error || !plano) throw new Error("cobranca: plano do link de pagamento ilegível");
    const pixCents = valorCents ?? Number(plano.preco_cents);
    return {
      referencia, plano: plano.nome as string, intervalo: plano.intervalo === "ano" ? "ano" : "mes",
      pixCents, cartaoCents: valorNoCartao(pixCents, await percentualDaTaxaDoCartao()),
    };
  }

  if (pagina === "ajuste") {
    if (linha.troca_status !== "aguardando_pagamento" || !linha.troca_pagamento_ref || !linha.troca_valor_cents) {
      return { tipo: "nada_a_pagar", ...quem };
    }
    return { tipo: "ajuste", ...quem, ...(await precos(linha.troca_pagamento_ref, linha.plano_troca_pendente_id, Number(linha.troca_valor_cents))) };
  }
  if (linha.cancela_no_fim) return { tipo: "nada_a_pagar", ...quem };
  return {
    tipo: "mensalidade", ...quem,
    // Trocou para a próxima renovação: a mensalidade que se paga agora já é a dela.
    ...(await precos(referenciaDaCobranca(orgId, a, a.pagos), linha.plano_agendado_id ?? linha.plano_id, null)),
    assinatura: a,
    aPagar: a.cartao?.estado !== "ativo" && horaDePagar(a, agora),
    pagoAte: a.pagos > 0 ? vencimentoDe(a) : null,
    inicioNoCartao: primeiraCobrancaDoCartao(a, agora),
  };
}

/**
 * Grava o cartão da assinatura (a reserva, o cadastrado, ou nenhum), só se ela ainda
 * for a que se leu. Devolve como ficou; `null` = outra leitura ou outra pessoa a mudou
 * no meio, e quem chamou não pode seguir.
 */
export async function guardarCartao(
  admin: SupabaseClient, orgId: string, a: AssinaturaDoMercadoPago, cartao: CartaoAutomatico | null,
): Promise<AssinaturaDoMercadoPago | null> {
  const { cartao: _anterior, ...semCartao } = a;
  const nova: AssinaturaDoMercadoPago = cartao === null ? semCartao : { ...semCartao, cartao };
  const { data, error } = await admin
    .from("cobranca_assinaturas")
    .update({
      provedor_assinatura_id: escreverAssinatura(nova),
      updated_at: new Date().toISOString(),
    })
    .eq("organization_id", orgId)
    .eq("provedor", "mercadopago")
    .eq("provedor_assinatura_id", escreverAssinatura(a))
    .eq("cancela_no_fim", false)
    .select("organization_id")
    .maybeSingle();
  if (error) throw new Error("cobranca: cartão automático não gravado");
  return data === null ? null : nova;
}

/**
 * Como ficou a cobrança desta referência: já paga, ou com o cartão cadastrado e a
 * cobrança a caminho. Lê depois de `sincronizar`, que avança a assinatura.
 */
export async function conferirReferencia(
  admin: SupabaseClient, orgId: string, pagina: TipoDaPagina, referencia: string,
): Promise<{ pago: boolean; cartao_ativo: boolean }> {
  if (pagina === "ajuste") {
    return { pago: (await adaptadorDoMercadoPago().lerPagamentoProporcional(referencia)) === "pago", cartao_ativo: false };
  }
  const { data, error } = await admin.from("cobranca_assinaturas").select("provedor_assinatura_id").eq("organization_id", orgId).maybeSingle();
  if (error) throw new Error("cobranca: assinatura ilegível");
  const a = lerAssinatura(data?.provedor_assinatura_id);
  const n = Number(/-(\d{1,4})$/.exec(referencia)?.[1] ?? NaN);
  const desta = a !== null && referencia === referenciaDaCobranca(orgId, a, n);
  return { pago: desta && n < a.pagos, cartao_ativo: desta && a.cartao?.estado === "ativo" };
}
