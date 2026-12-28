import { describe, expect, it, vi } from "vitest";

import { traduzirSituacao } from "@/lib/cobranca/estado";
import { carimboDoAviso, lerTokenDaPagina, tokenDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { taxaDoCartaoValida, valorNoCartao } from "@/lib/cobranca/taxa-do-cartao";

import { ErroDoProvedor } from "./contrato";
import {
  avancar, credencialDoMercadoPago, criarAdaptadorMercadoPago, erroDoMercadoPago, escreverAssinatura, lerAssinatura,
  referenciaDaCobranca, verificarWebhookMercadoPago, type AssinaturaDoMercadoPago,
} from "./mercadopago";

const ORG = "0f8fad5b-d9cb-469f-a165-70867728950e";
const SEGREDO = "segredo-de-teste";
const TOKEN = "APP_USR-1234567890-abcdefghij";
const nova: AssinaturaDoMercadoPago = { id: "mabc1234", pagos: 0, intervalo: "mes", desde: "0", ate: "0", dia: 0, encerrada: false };
const paga: AssinaturaDoMercadoPago = { ...nova, pagos: 1, desde: "20270110", ate: "20270210", dia: 10 };

type Pagamento = { status: string; live_mode?: boolean; date_approved?: string };

function montar(o: {
  agora?: string; chave?: string; pagamentos?: Record<string, Pagamento[]>; rotas?: Record<string, [number, unknown]>; tolerancia?: number;
} = {}) {
  const pedidos: Array<{ url: URL; init: RequestInit }> = [];
  const fetchFalso = vi.fn(async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(entrada));
    pedidos.push({ url, init: init ?? {} });
    const fixa = o.rotas?.[url.pathname];
    if (fixa) return new Response(JSON.stringify(fixa[1]), { status: fixa[0] });
    if (url.pathname === "/v1/payments/search") {
      return Response.json({ results: o.pagamentos?.[url.searchParams.get("external_reference") ?? ""] ?? [] });
    }
    if (url.pathname === "/v1/payment_methods") {
      return Response.json([
        { id: "pix", payment_type_id: "bank_transfer" }, { id: "visa", payment_type_id: "credit_card" },
        { id: "debelo", payment_type_id: "debit_card" }, { id: "bolbradesco", payment_type_id: "ticket" },
        { id: "account_money", payment_type_id: "account_money" },
      ]);
    }
    if (url.pathname === "/checkout/preferences") return Response.json({ id: "p1", init_point: "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=p1" });
    return new Response("{}", { status: 404 });
  });
  const ad = criarAdaptadorMercadoPago({
    lerChave: async () => o.chave ?? `producao:${TOKEN}`,
    fetch: fetchFalso as unknown as typeof fetch,
    esperar: async () => {},
    agora: () => new Date(o.agora ?? "2027-01-15T15:00:00Z"),
    marca: "teste",
    urlPublica: "https://crm.example.com",
    lerSegredo: async () => SEGREDO,
    tolerancia: async () => o.tolerancia ?? 7,
  });
  const ler = (a: AssinaturaDoMercadoPago | null, cancelaNoFim = false) =>
    ad.lerSituacao({ clienteRef: `org:${ORG}`, organizacao: ORG, assinaturaRef: a && escreverAssinatura(a), cancelaNoFim });
  return { ad, ler, pedidos, fetchFalso };
}
const ref = (a: AssinaturaDoMercadoPago, n: number) => referenciaDaCobranca(ORG, a, n);
const aprovado = (quando: string, extra: Partial<Pagamento> = {}): Pagamento => ({ status: "approved", live_mode: true, date_approved: quando, ...extra });

describe("a taxa do cartão", () => {
  it("⭐ R$ 500 no Pix com 5% é R$ 525 no cartão", () => {
    expect(valorNoCartao(50_000, 5)).toBe(52_500);
    expect(valorNoCartao(9_990, 4.98)).toBe(10_488);
    expect(valorNoCartao(50_000, 0)).toBe(50_000);
  });
  it.each([[5, 5], [4.98, 4.98], [0, 0], [30, 30], [30.01, null], [-1, null], [4.987, null], [Number.NaN, null]])("%j → %j", (n, esperado) => {
    expect(taxaDoCartaoValida(n)).toBe(esperado);
  });
});

describe("o link da página", () => {
  it("⭐ vai e volta, e não aceita outra empresa, outro tipo nem outro segredo", () => {
    const token = tokenDaPagina(ORG, "mensalidade", SEGREDO);
    expect(lerTokenDaPagina(token, SEGREDO)).toEqual({ orgId: ORG, tipo: "mensalidade" });
    expect(lerTokenDaPagina(token, "outro")).toBeNull();
    expect(lerTokenDaPagina(token.replace(".m.", ".a."), SEGREDO)).toBeNull();
    expect(lerTokenDaPagina(token.replace(/^0/, "1"), SEGREDO)).toBeNull();
    expect(lerTokenDaPagina("lixo", SEGREDO)).toBeNull();
  });
});

describe("a assinatura na referência", () => {
  it("vai e volta, inclusive encerrada; lixo é null", () => {
    for (const a of [nova, paga, { ...paga, encerrada: true }]) expect(lerAssinatura(escreverAssinatura(a))).toEqual(a);
    expect(lerAssinatura("sub_123")).toBeNull();
    expect(lerAssinatura(null)).toBeNull();
  });

  it("a referência da cobrança cabe no provedor: até 64, só letras, números, - e _", () => {
    expect(ref({ ...nova, id: "abcdefghijkl" }, 9999)).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });

  it("⭐ o primeiro pagamento começa no dia dele, ou no fim do teste grátis que ainda corre", () => {
    expect(avancar(nova, new Date("2027-01-15T15:00:00Z"), 7)).toMatchObject({ pagos: 1, desde: "20270115", ate: "20270215", dia: 15 });
    expect(avancar({ ...nova, ate: "20270120" }, new Date("2027-01-15T15:00:00Z"), 7)).toMatchObject({ desde: "20270120", ate: "20270220", dia: 20 });
    expect(avancar({ ...nova, ate: "20270110" }, new Date("2027-01-15T15:00:00Z"), 7)).toMatchObject({ desde: "20270115" });
  });

  it("⭐ adiantado ou atrasado na tolerância mantém o dia; depois dela, começa quando pagou", () => {
    expect(avancar(paga, new Date("2027-02-05T15:00:00Z"), 7)).toMatchObject({ desde: "20270210", ate: "20270310" });
    expect(avancar(paga, new Date("2027-02-16T15:00:00Z"), 7)).toMatchObject({ desde: "20270210", ate: "20270310" });
    expect(avancar(paga, new Date("2027-02-25T15:00:00Z"), 7)).toMatchObject({ desde: "20270225", ate: "20270325", dia: 25 });
  });

  it("⭐ dia 31 vira 28 em fevereiro e volta a 31 em março", () => {
    const jan = avancar(nova, new Date("2027-01-31T15:00:00Z"), 7);
    expect(jan.ate).toBe("20270228");
    expect(avancar(jan, new Date("2027-02-28T15:00:00Z"), 7).ate).toBe("20270331");
  });

  it("anual anda um ano; o dia civil é o de São Paulo", () => {
    expect(avancar({ ...nova, intervalo: "ano" }, new Date("2028-02-29T15:00:00Z"), 7).ate).toBe("20290228");
    expect(avancar(nova, new Date("2027-01-16T02:00:00Z"), 7).desde).toBe("20270115");
  });
});

describe("lerSituacao", () => {
  it("nada pago: viva, sem existir como paga, com o link da página", async () => {
    const s = await montar().ler(nova);
    expect(s).toMatchObject({ existe: false, jaPagou: false, assinaturasVivas: 1, cancelada: false, precoCents: null, proximoVencimento: null });
    expect(s.linkDePagamento).toBe(`https://crm.example.com/cobranca/pagar/${tokenDaPagina(ORG, "mensalidade", SEGREDO)}`);
    const agora = new Date("2027-01-15T15:00:00Z");
    expect(traduzirSituacao(s, new Date("2027-01-20T00:00:00Z"), agora)).toBe("trial");
    expect(traduzirSituacao(s, null, agora)).toBe("em_atraso");
  });

  it("⭐ pagou: em dia por um mês, sem link até perto do vencimento", async () => {
    const { ler } = montar({ pagamentos: { [ref(nova, 0)]: [aprovado("2027-01-15T14:00:00Z")] } });
    const s = await ler(nova);
    expect(lerAssinatura(s.assinaturaRef)).toMatchObject({ pagos: 1, desde: "20270115", ate: "20270215" });
    expect(s).toMatchObject({ existe: true, jaPagou: true, emAtraso: false, linkDePagamento: null, assinaturasVivas: 1 });
    expect(traduzirSituacao(s, null, new Date("2027-01-15T15:00:00Z"))).toBe("ativa");
  });

  it("⭐ reler não avança de novo; a 10 dias o link volta; vencida, em atraso desde o vencimento", async () => {
    expect((await montar().ler(paga)).assinaturaRef).toBe(escreverAssinatura(paga));
    expect((await montar({ agora: "2027-02-05T15:00:00Z" }).ler(paga))).toMatchObject({ emAtraso: false, linkDePagamento: expect.stringContaining("/cobranca/pagar/") });
    const vencida = await montar({ agora: "2027-02-12T15:00:00Z" }).ler(paga);
    expect(vencida.emAtraso).toBe(true);
    expect(vencida.vencidaDesde).toEqual(vencida.proximoVencimento);
  });

  it("pendente, recusado e em análise não contam", async () => {
    const { ler } = montar({ pagamentos: { [ref(nova, 0)]: [{ status: "pending" }, { status: "rejected" }, { status: "in_process" }] } });
    expect((await ler(nova)).jaPagou).toBe(false);
  });

  it("⭐ em produção, pagamento de teste não libera ninguém; em teste, libera", async () => {
    const pagamentos = { [ref(nova, 0)]: [aprovado("2027-01-15T14:00:00Z", { live_mode: false })] };
    expect((await montar({ pagamentos }).ler(nova)).jaPagou).toBe(false);
    expect((await montar({ pagamentos, chave: `teste:${TOKEN}` }).ler(nova)).jaPagou).toBe(true);
  });

  it("⭐ pagou duas vezes o mesmo mês: anda UM período e acusa a cobrança em dobro, agora e na releitura", async () => {
    const dois = [aprovado("2027-01-15T14:30:00Z"), aprovado("2027-01-15T14:00:00Z")];
    const s = await montar({ pagamentos: { [ref(nova, 0)]: dois } }).ler(nova);
    expect(s.assinaturasVivas).toBe(2);
    const depois = lerAssinatura(s.assinaturaRef)!;
    expect(depois.pagos).toBe(1);
    expect((await montar({ pagamentos: { [ref(nova, 0)]: dois } }).ler(depois)).assinaturasVivas).toBe(2);
  });

  it("⭐ estorno do último pagamento devolve o período; contestação em aberto, não", async () => {
    const estornada = await montar({ pagamentos: { [ref(paga, 0)]: [{ status: "refunded", live_mode: true }] } }).ler(paga);
    expect(estornada).toMatchObject({ jaPagou: false, existe: false });
    expect(lerAssinatura(estornada.assinaturaRef)?.pagos).toBe(0);
    const contestada = await montar({ pagamentos: { [ref(paga, 0)]: [{ status: "in_mediation", live_mode: true }] } }).ler(paga);
    expect(contestada.jaPagou).toBe(true);
    // Um dos dois foi devolvido: era o que se pedia ao dono, e o período continua pago.
    const resolvida = await montar({ pagamentos: { [ref(paga, 0)]: [{ status: "refunded" }, aprovado("2027-01-10T14:00:00Z")] } }).ler(paga);
    expect(resolvida).toMatchObject({ jaPagou: true, assinaturasVivas: 1 });
  });

  it("⭐ cancelar mantém o acesso até o fim do período, e aí encerra", async () => {
    const antes = await montar().ler(paga, true);
    expect(antes).toMatchObject({ cancelada: false, cancelaNoFim: true, existe: true, linkDePagamento: null });
    const fim = await montar({ agora: "2027-02-12T15:00:00Z" }).ler(paga, true);
    expect(fim).toMatchObject({ cancelada: true, cancelaNoFim: false, assinaturasVivas: 0 });
    expect(lerAssinatura(fim.assinaturaRef)?.encerrada).toBe(true);
    expect(traduzirSituacao(fim, null, new Date("2027-02-12T15:00:00Z"))).toBe("cancelada");
    // Sem nada pago não há período a esperar.
    expect((await montar().ler(nova, true)).cancelada).toBe(true);
  });

  it("⭐ pagamento depois de encerrada é avisado, e não reabre", async () => {
    const a = { ...paga, encerrada: true };
    const s = await montar({ pagamentos: { [ref(a, 1)]: [aprovado("2027-01-15T14:00:00Z")] } }).ler(a);
    expect(s).toMatchObject({ cancelada: true, pagamentoSemAssinaturaViva: true, assinaturasVivas: 0 });
  });

  it("sem assinatura na linha: nada vivo, e o provedor nem é chamado", async () => {
    const { ler, fetchFalso } = montar();
    expect(await ler(null)).toMatchObject({ assinaturasVivas: 0, existe: false, linkDePagamento: null });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("provedor fora do ar LANÇA transitório (nunca vira 'não pagou')", async () => {
    const { ler } = montar({ rotas: { "/v1/payments/search": [503, {}] } });
    await expect(ler(nova)).rejects.toMatchObject({ transitorio: true });
  });
});

describe("criarPreferencia", () => {
  const pedir = (m: ReturnType<typeof montar>, forma: "pix" | "cartao") =>
    m.ad.criarPreferencia({ orgId: ORG, referencia: ref(nova, 0), titulo: "Plano", valorCents: 52_500, forma, urlDeVolta: "https://crm.example.com/cobranca/pagar/x?voltou=1" });
  const corpo = (m: ReturnType<typeof montar>) => JSON.parse(String(m.pedidos.at(-1)!.init.body));

  it("⭐ cartão: 1x, R$ 525,00, e nenhuma outra forma", async () => {
    const m = montar();
    expect(await pedir(m, "cartao")).toMatch(/^https:\/\/www\.mercadopago\.com\.br\//);
    const c = corpo(m);
    expect(c.items).toEqual([expect.objectContaining({ unit_price: 525, quantity: 1, currency_id: "BRL" })]);
    expect(c.payment_methods).toEqual({ excluded_payment_types: [{ id: "bank_transfer" }, { id: "debit_card" }, { id: "ticket" }], installments: 1 });
    expect(c.external_reference).toBe(ref(nova, 0));
  });

  it("⭐ Pix: exclui os cartões e o boleto", async () => {
    const m = montar();
    await pedir(m, "pix");
    expect(corpo(m).payment_methods.excluded_payment_types).toEqual([{ id: "credit_card" }, { id: "debit_card" }, { id: "ticket" }]);
  });

  it("⭐ o aviso leva o carimbo da empresa, nunca o segredo nem o Access Token, e cabe em 248", async () => {
    const m = montar();
    await pedir(m, "pix");
    const url: string = corpo(m).notification_url;
    expect(url.length).toBeLessThanOrEqual(248);
    expect(url).not.toContain(SEGREDO);
    expect(JSON.stringify(corpo(m))).not.toContain(TOKEN);
    expect(verificarWebhookMercadoPago("{}", new Headers(), SEGREDO, new Date(), new URL(`${url}&data.id=99&type=payment`))).toMatchObject({ clienteRef: `org:${ORG}`, tipo: "payment" });
  });

  it("conta sem Pix: forma indisponível, sem criar checkout", async () => {
    const m = montar({ rotas: { "/v1/payment_methods": [200, [{ id: "visa", payment_type_id: "credit_card" }]] } });
    await expect(pedir(m, "pix")).rejects.toMatchObject({ codigo: "forma_indisponivel" });
    expect(m.pedidos.some((p) => p.url.pathname === "/checkout/preferences")).toBe(false);
  });

  it("link que não é https não sai daqui; POST não repete em 500 (cobraria duas vezes)", async () => {
    await expect(pedir(montar({ rotas: { "/checkout/preferences": [200, { id: "p", init_point: "javascript:alert(1)" }] } }), "pix")).rejects.toMatchObject({ codigo: "resposta_invalida" });
    const m = montar({ rotas: { "/checkout/preferences": [500, {}] } });
    await expect(pedir(m, "pix")).rejects.toMatchObject({ transitorio: true });
    expect(m.pedidos.filter((p) => p.url.pathname === "/checkout/preferences")).toHaveLength(1);
  });
});

describe("a credencial", () => {
  it("o ambiente vem antes do token", () => {
    expect(credencialDoMercadoPago(`teste:${TOKEN}`)).toEqual({ modo: "teste", token: TOKEN });
    for (const ruim of [TOKEN, `prod:${TOKEN}`, "producao:APP_USR-1", "producao:outra-coisa-qualquer"]) expect(credencialDoMercadoPago(ruim)).toBeNull();
  });

  it.each([
    ["conta de verdade", `producao:${TOKEN}`, [200, { site_id: "MLB", tags: ["normal"] }], { ok: true, modo: "producao" }],
    ["token de teste dito de produção", "producao:TEST-1234567890-abcdef", [200, { site_id: "MLB" }], { ok: false, motivo: "modo_divergente", modo: "producao" }],
    ["conta de teste dita de produção", `producao:${TOKEN}`, [200, { site_id: "MLB", tags: ["test_user"] }], { ok: false, motivo: "modo_divergente", modo: "teste" }],
    ["conta de outro país", `teste:${TOKEN}`, [200, { site_id: "MLA" }], { ok: false, motivo: "chave_invalida" }],
    ["token recusado", `teste:${TOKEN}`, [401, { message: "invalid access token" }], { ok: false, motivo: "chave_invalida" }],
    ["fora do ar", `teste:${TOKEN}`, [500, {}], { ok: false, motivo: "provedor_fora" }],
  ] as const)("testarChave: %s", async (_nome, chave, resposta, esperado) => {
    expect(await montar({ chave, rotas: { "/users/me": resposta as unknown as [number, unknown] } }).ad.testarChave()).toEqual(esperado);
  });

  it("⭐ o erro nunca leva o token nem o texto livre do provedor", () => {
    const e = erroDoMercadoPago(400, { message: `token ${TOKEN} de fulano@example.com`, error: "bad_request" });
    expect(e).toBeInstanceOf(ErroDoProvedor);
    expect(e.codigo).toBe("bad_request");
    expect(JSON.stringify({ ...e, m: e.message })).not.toContain(TOKEN);
  });

  it("base que não é loopback é recusada; com o dublê, produção também", async () => {
    const dep = { lerChave: async () => `producao:${TOKEN}`, marca: "t", urlPublica: null, lerSegredo: async () => null, tolerancia: async () => 7 };
    expect(() => criarAdaptadorMercadoPago({ ...dep, baseUrl: "https://evil.example.com" })).toThrow();
    expect(await criarAdaptadorMercadoPago({ ...dep, baseUrl: "http://127.0.0.1:9" }).testarChave()).toMatchObject({ motivo: "modo_divergente" });
  });
});

describe("o aviso", () => {
  const url = (org: string, carimbo: string, resto = "&data.id=123&type=payment") =>
    new URL(`https://crm.example.com/api/v1/webhooks/cobranca/mercadopago?org=org:${org}&carimbo=${carimbo}${resto}`);
  const agora = new Date("2027-01-15T15:00:10Z");
  const verificar = (u: URL, corpo = "{}", segredo = SEGREDO) => verificarWebhookMercadoPago(corpo, new Headers(), segredo, agora, u);

  it("⭐ só passa com o carimbo da própria empresa", () => {
    const bom = carimboDoAviso(ORG, SEGREDO);
    expect(verificar(url(ORG, bom))).toMatchObject({ clienteRef: `org:${ORG}`, tipo: "payment", eventoId: expect.stringMatching(/^mp:123:\d+$/) });
    expect(verificar(url("11111111-1111-4111-8111-111111111111", bom))).toBeNull();
    expect(verificar(url(ORG, "x"))).toBeNull();
    expect(verificar(url(ORG, bom), "{}", "outro")).toBeNull();
  });

  it("id só no corpo, corpo ilegível: ainda acorda a leitura, sem lançar", () => {
    const bom = carimboDoAviso(ORG, SEGREDO);
    expect(verificar(url(ORG, bom, ""), '{"type":"payment","data":{"id":"77"}}')?.eventoId).toMatch(/^mp:77:/);
    expect(verificar(url(ORG, bom, ""), "nao é json")?.eventoId).toMatch(/^mp:[0-9a-f]{32}:/);
  });
});

describe("assinar, ajustar e conectar", () => {
  const plano = { id: "p", nome: "Pro", precoCents: 50_000, moeda: "BRL" as const, intervalo: "mes" as const };

  it("⭐ assinar devolve a nossa página e a assinatura, com o fim do teste guardado", async () => {
    const r = await montar().ad.iniciarAssinatura({ clienteRef: `org:${ORG}`, orgId: ORG, plano, trialAte: new Date("2027-01-20T15:00:00Z"), urlDeVolta: "", chaveIdempotencia: "k" });
    expect(r.url).toContain("/cobranca/pagar/");
    expect(lerAssinatura(r.assinaturaRef ?? null)).toMatchObject({ pagos: 0, intervalo: "mes", ate: "20270120" });
  });

  it("só real", async () => {
    await expect(montar().ad.iniciarAssinatura({ clienteRef: "x", orgId: ORG, plano: { ...plano, moeda: "USD" }, trialAte: null, urlDeVolta: "", chaveIdempotencia: "k" })).rejects.toMatchObject({ codigo: "moeda_nao_suportada" });
  });

  it("⭐ ajuste do upgrade: referência própria, pago só quando aprovado", async () => {
    const troca = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
    const m = montar({ pagamentos: { "crm-aj-7c9e6679742540de944be07fc1f90ae7": [aprovado("2027-01-15T14:00:00Z")] } });
    const r = await m.ad.iniciarAjusteProporcional({ clienteRef: "x", orgId: ORG, plano, valorCents: 1_000, chaveIdempotencia: troca, urlDeVolta: "" });
    expect(lerTokenDaPagina(r.url.split("/").at(-1)!, SEGREDO)).toEqual({ orgId: ORG, tipo: "ajuste" });
    expect(await m.ad.lerPagamentoProporcional(r.pagamentoRef)).toBe("pago");
    expect(await montar().ad.lerPagamentoProporcional(r.pagamentoRef)).toBe("pendente");
    await expect(m.ad.lerPagamentoProporcional("pay_1")).rejects.toMatchObject({ codigo: "ajuste_de_outro_provedor" });
  });

  it("⭐ reconectar mantém o segredo: os links já enviados continuam abrindo", async () => {
    expect(await montar().ad.prepararWebhook("https://crm.example.com/x", "")).toMatchObject({ segredo: SEGREDO });
  });
});
