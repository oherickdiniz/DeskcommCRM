import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ percentual: 5, segredo: "segredo" as string | null }));
vi.mock("@/lib/cobranca/configuracao", () => ({ percentualDaTaxaDoCartao: async () => h.percentual, segredoDoWebhook: async () => h.segredo }));
vi.mock("@/lib/cobranca/provedores", () => ({ adaptadorDoMercadoPago: () => ({ lerPagamentoProporcional: async (r: string) => (r === "crm-aj-pago" ? "pago" : "pendente") }) }));

import { conferirReferencia, guardarCartao, lerCobrancaDoLink } from "./pagar-pelo-link";
import { tokenDaPagina } from "./pagina-de-pagamento";
import { lerAssinatura } from "./provedores/mercadopago";

const ORG = "0f8fad5b-d9cb-469f-a165-70867728950e";
const AGORA = new Date("2027-01-15T15:00:00Z");
const PLANOS: Record<string, unknown> = {
  pro: { nome: "Pro", preco_cents: 50_000, intervalo: "mes" },
  basico: { nome: "Básico", preco_cents: 20_000, intervalo: "mes" },
};
const LINHA = {
  provedor: "mercadopago", provedor_assinatura_id: "mp.mabc1234.0.mes.0.0.0", plano_id: "pro", plano_agendado_id: null, cancela_no_fim: false,
  plano_troca_pendente_id: null, troca_status: null, troca_valor_cents: null, troca_pagamento_ref: null,
};

function banco(linha: object | null, erro = false): SupabaseClient {
  return {
    from: (tabela: string) => ({
      select: () => ({
        eq: (_c: string, id: string) => ({
          maybeSingle: async () =>
            erro ? { data: null, error: { code: "x" } }
            : tabela === "organizations" ? { data: { display_name: "Clínica", locale: "pt-BR" }, error: null }
            : tabela === "cobranca_planos" ? { data: PLANOS[id] ?? null, error: null }
            : { data: linha, error: null },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}
const ler = (linha: object | null, tipo: "mensalidade" | "ajuste" = "mensalidade") => lerCobrancaDoLink(banco(linha), tokenDaPagina(ORG, tipo, "segredo"), AGORA);

beforeEach(() => {
  h.percentual = 5;
  h.segredo = "segredo";
});

describe("o que o link cobra", () => {
  it("⭐ R$ 500 no Pix, R$ 525 no cartão, da mensalidade que se deve", async () => {
    expect(await ler(LINHA)).toMatchObject({ tipo: "mensalidade", aPagar: true, pagoAte: null, inicioNoCartao: null, empresa: "Clínica", plano: "Pro", pixCents: 50_000, cartaoCents: 52_500, referencia: "crm-0f8fad5bd9cb469fa16570867728950e-mabc1234-0" });
  });

  it("⭐ com troca agendada, cobra o plano que vale na renovação", async () => {
    expect(await ler({ ...LINHA, plano_agendado_id: "basico" })).toMatchObject({ plano: "Básico", pixCents: 20_000 });
  });

  it("⭐ pago e longe do vencimento: nada por Pix, e o cartão cadastrado agora começa no vencimento", async () => {
    expect(await ler({ ...LINHA, provedor_assinatura_id: "mp.mabc1234.1.mes.20270115.20270215.15" })).toMatchObject({
      tipo: "mensalidade", aPagar: false, pagoAte: expect.any(Date), inicioNoCartao: new Date("2027-02-15T03:04:59Z"),
    });
  });

  it("⭐ com o cartão cobrando sozinho não há Pix a pagar; recusado, há", async () => {
    expect(await ler({ ...LINHA, provedor_assinatura_id: "mp.mabc1234.1.mes.20270110.20270116.16.c2c938084abcd-1" })).toMatchObject({ aPagar: false });
    expect(await ler({ ...LINHA, provedor_assinatura_id: "mp.mabc1234.1.mes.20270110.20270116.16.r2c938084abcd-1" })).toMatchObject({ aPagar: true });
  });

  it("⭐ cancelada, encerrada ou de outro provedor: nada a pagar", async () => {
    for (const outra of [{ ...LINHA, cancela_no_fim: true }, { ...LINHA, provedor_assinatura_id: "mp.mabc1234.0.mes.0.0.0.x" }, { ...LINHA, provedor: "stripe" }, null]) {
      expect(await ler(outra)).toMatchObject({ tipo: "nada_a_pagar" });
    }
  });

  it("⭐ ajuste do upgrade: o valor é o da troca; desistido, nada a pagar", async () => {
    const troca = { ...LINHA, plano_troca_pendente_id: "pro", troca_status: "aguardando_pagamento", troca_valor_cents: 10_000, troca_pagamento_ref: "crm-aj-x" };
    expect(await ler(troca, "ajuste")).toMatchObject({ tipo: "ajuste", pixCents: 10_000, cartaoCents: 10_500, referencia: "crm-aj-x" });
    expect(await ler(LINHA, "ajuste")).toMatchObject({ tipo: "nada_a_pagar" });
  });

  it("⭐ link adulterado ou provedor nunca conectado: null; banco fora do ar LANÇA", async () => {
    expect(await lerCobrancaDoLink(banco(LINHA), `${"0".repeat(32)}.m.${"x".repeat(32)}`, AGORA)).toBeNull();
    await expect(lerCobrancaDoLink(banco(LINHA, true), tokenDaPagina(ORG, "mensalidade", "segredo"), AGORA)).rejects.toThrow();
    h.segredo = null;
    expect(await ler(LINHA)).toBeNull();
  });
});

describe("foi pago?", () => {
  const paga = { ...LINHA, provedor_assinatura_id: "mp.mabc1234.1.mes.20270115.20270215.15" };
  const REF = "crm-0f8fad5bd9cb469fa16570867728950e-mabc1234-";
  it.each([
    ["⭐ a cobrança que a assinatura já contou", paga, `${REF}0`, true],
    ["a seguinte, ainda não", paga, `${REF}1`, false],
    ["a de outra assinatura", paga, `${REF.replace("mabc1234", "moutra12")}0`, false],
    ["sem número", paga, "crm-x", false],
  ])("%s", async (_n, linha, referencia, esperado) => {
    expect(await conferirReferencia(banco(linha), ORG, "mensalidade", referencia)).toEqual({ pago: esperado, cartao_ativo: false });
  });
  it("⭐ cartão cadastrado e ainda não cobrado: diz que está ativo, não que foi pago", async () => {
    const linha = { ...LINHA, provedor_assinatura_id: "mp.mabc1234.0.mes.0.20270120.0.c2c938084abcd-0" };
    expect(await conferirReferencia(banco(linha), ORG, "mensalidade", `${REF}0`)).toEqual({ pago: false, cartao_ativo: true });
  });
  it("ajuste: pergunta ao provedor", async () => {
    expect(await conferirReferencia(banco(paga), ORG, "ajuste", "crm-aj-pago")).toMatchObject({ pago: true });
    expect(await conferirReferencia(banco(paga), ORG, "ajuste", "crm-aj-x")).toMatchObject({ pago: false });
  });
});

describe("guardarCartao", () => {
  const a = lerAssinatura(LINHA.provedor_assinatura_id)!;
  function gravador(achou: boolean) {
    const filtros: unknown[][] = [];
    let gravado: Record<string, unknown> = {};
    const q = {
      update: (v: Record<string, unknown>) => { gravado = v; return q; },
      eq: (...f: unknown[]) => { filtros.push(f); return q; },
      select: () => q,
      maybeSingle: async () => ({ data: achou ? { organization_id: ORG } : null, error: null }),
    };
    return { admin: { from: () => q } as unknown as SupabaseClient, filtros, gravado: () => gravado };
  }
  it("⭐ grava só na empresa do link e só se a assinatura ainda é a que se leu", async () => {
    const g = gravador(true);
    const cartao = { id: "2c938084abcd", estado: "parado" as const, contadas: 0 };
    expect(await guardarCartao(g.admin, ORG, a, cartao)).toEqual({ ...a, cartao });
    expect(g.gravado().provedor_assinatura_id).toBe("mp.mabc1234.0.mes.0.0.0.p2c938084abcd-0");
    expect(g.filtros).toEqual(expect.arrayContaining([["organization_id", ORG], ["provedor_assinatura_id", LINHA.provedor_assinatura_id], ["cancela_no_fim", false]]));
    expect(await guardarCartao(gravador(false).admin, ORG, a, cartao)).toBeNull();
  });
  it("⭐ cartão recusado: a reserva sai, e a assinatura volta a ser a de antes", async () => {
    const g = gravador(true);
    const reservada = { ...a, cartao: { id: "novom0abcde1", estado: "parado" as const, contadas: 0 } };
    expect(await guardarCartao(g.admin, ORG, reservada, null)).toEqual(a);
    expect(g.gravado().provedor_assinatura_id).toBe(LINHA.provedor_assinatura_id);
  });
});
