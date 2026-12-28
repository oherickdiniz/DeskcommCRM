import { describe, expect, it, vi } from "vitest";

import { traduzirSituacao } from "@/lib/cobranca/estado";
import { carimboDoAviso, lerTokenDaPagina, tokenDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { taxaDoCartaoValida, valorNoCartao } from "@/lib/cobranca/taxa-do-cartao";

import { ErroDoProvedor } from "./contrato";
import {
  avancar, cadastroEmAndamento, credencialDoMercadoPago, criarAdaptadorMercadoPago, erroDoMercadoPago, escreverAssinatura, lerAssinatura,
  referenciaDaCobranca, reservaDeCartao, verificarWebhookMercadoPago, type AssinaturaDoMercadoPago,
} from "./mercadopago";

const ORG = "0f8fad5b-d9cb-469f-a165-70867728950e";
const SEGREDO = "segredo-de-teste";
const TOKEN = "APP_USR-1234567890-abcdefghij";
const nova: AssinaturaDoMercadoPago = { id: "mabc1234", pagos: 0, intervalo: "mes", desde: "0", ate: "0", dia: 0, encerrada: false };
const CARTAO = "2c938084abcdef01";
const noCartao = (a: AssinaturaDoMercadoPago, contadas = 0, estado: "ativo" | "recusado" | "parado" = "parado"): AssinaturaDoMercadoPago => ({ ...a, cartao: { id: CARTAO, estado, contadas } });
const COPIA_E_COLA = "00020126580014br.gov.bcb.pix0136exemplo";
const paga: AssinaturaDoMercadoPago = { ...nova, pagos: 1, desde: "20270110", ate: "20270210", dia: 10 };

type Pagamento = { status: string; live_mode?: boolean; date_approved?: string };

function montar(o: {
  agora?: string; chave?: string; pagamentos?: Record<string, Pagamento[]>; rotas?: Record<string, [number, unknown]>; tolerancia?: number;
  cartao?: { status: string; date_created?: string; cobrancas?: Array<{ em: string; status: string }> }; recusaPut?: boolean;
  /** O que `/preapproval/search` devolve, página a página. */
  achadas?: Array<{ id: string; external_reference: string | null }>;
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
    if (url.pathname === "/preapproval") return Response.json({ id: "2c93808400000001", status: "authorized" });
    if (url.pathname === "/preapproval/search") {
      const todas = o.achadas ?? [];
      const de = Number(url.searchParams.get("offset"));
      return Response.json({ paging: { total: todas.length }, results: todas.slice(de, de + Number(url.searchParams.get("limit"))) });
    }
    if (url.pathname.startsWith("/preapproval/") && o.cartao) {
      if (init?.method === "PUT") {
        if (o.recusaPut) return new Response("{}", { status: 400 });
        const corpo = JSON.parse(String(init.body)) as { status?: string };
        if (corpo.status) o.cartao.status = corpo.status;
      }
      return Response.json({ id: CARTAO, status: o.cartao.status, date_created: o.cartao.date_created ?? "2027-01-01T12:00:00Z" });
    }
    if (url.pathname === "/authorized_payments/search") {
      const todas = o.cartao?.cobrancas ?? [];
      const de = Number(url.searchParams.get("offset"));
      return Response.json({
        paging: { total: todas.length },
        results: todas.slice(de, de + Number(url.searchParams.get("limit"))).map((c) => ({ debit_date: c.em, payment: { status: c.status } })),
      });
    }
    if (url.pathname === "/v1/payments") {
      const pix = (JSON.parse(String(init?.body)) as { payment_method_id: string }).payment_method_id === "pix";
      return Response.json(pix ? { id: 1, status: "pending", point_of_interaction: { transaction_data: { qr_code: COPIA_E_COLA, qr_code_base64: "iVBOR".padEnd(200, "A") } } } : { id: 2, status: "approved" });
    }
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
    percentual: async () => 5,
  });
  const ler = (a: AssinaturaDoMercadoPago | null, cancelaNoFim = false) =>
    ad.lerSituacao({ clienteRef: `org:${ORG}`, organizacao: ORG, assinaturaRef: a && escreverAssinatura(a), cancelaNoFim });
  return { ad, ler, pedidos, fetchFalso };
}
const puts = (pedidos: Array<{ url: URL; init: RequestInit }>) => pedidos.filter((x) => x.init.method === "PUT").map((x) => JSON.parse(String(x.init.body)) as unknown);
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
    for (const a of [nova, paga, { ...paga, encerrada: true }, noCartao(paga, 3, "ativo"), noCartao(nova), { ...noCartao(paga, 12, "recusado"), encerrada: true }]) expect(lerAssinatura(escreverAssinatura(a))).toEqual(a);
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

describe("o cartão cobrado sozinho", () => {
  const cobrada = (em: string, status = "approved") => ({ em, status });

  it("⭐ cadastrou o cartão e ele cobrou: um período pago, sem link, e reler não avança de novo", async () => {
    const cartao = { status: "authorized", date_created: "2027-01-15T14:00:00Z", cobrancas: [cobrada("2027-01-15T14:30:00Z")] };
    const { ler } = montar({ cartao });
    const s = await ler(noCartao(nova));
    expect(traduzirSituacao(s, null, new Date("2027-01-15T15:00:00Z"))).toBe("ativa");
    const depois = lerAssinatura(s.assinaturaRef)!;
    expect(depois).toMatchObject({ pagos: 1, ate: "20270215", cartao: { estado: "ativo", contadas: 1 } });
    expect(s.linkDePagamento).toBeNull();
    expect((await ler(depois)).assinaturaRef).toBe(s.assinaturaRef);
  });

  it("⭐ cada mês cobrado paga um mês, inclusive os que passaram sem leitura, e além de uma página", async () => {
    const mes = (n: number) => new Date(Date.UTC(2025, n, 10, 12)).toISOString();
    const cobrancas = Array.from({ length: 20 }, (_, n) => cobrada(mes(n)));
    const { ler } = montar({ agora: "2026-08-12T12:00:00Z", cartao: { status: "authorized", date_created: "2025-01-10T11:00:00Z", cobrancas } });
    expect(lerAssinatura((await ler(noCartao(nova))).assinaturaRef)).toMatchObject({ pagos: 20, ate: "20260910", cartao: { contadas: 20 } });
  });

  it("⭐ no dia do vencimento, com a cobrança a caminho, a empresa não fica em atraso; dois dias depois, fica, com o link", async () => {
    const cartao = { status: "authorized", date_created: "2027-01-10T12:00:00Z", cobrancas: [cobrada("2027-01-10T12:00:00Z")] };
    const a = noCartao(paga, 1, "ativo");
    const cedo = await montar({ agora: "2027-02-11T15:00:00Z", cartao }).ler(a);
    expect(cedo).toMatchObject({ emAtraso: false, linkDePagamento: null });
    const tarde = await montar({ agora: "2027-02-14T15:00:00Z", cartao }).ler(a);
    expect(tarde).toMatchObject({ emAtraso: true, linkDePagamento: expect.stringContaining("/cobranca/pagar/") });
    expect(lerAssinatura(tarde.assinaturaRef)!.cartao!.estado).toBe("recusado");
  });

  it("⭐ recusado: em atraso na hora, com o link; a nova tentativa aprovada põe em dia", async () => {
    const cartao = { status: "authorized", date_created: "2027-01-10T12:00:00Z", cobrancas: [cobrada("2027-01-10T12:00:00Z"), cobrada("2027-02-10T12:00:00Z", "rejected")] };
    const { ler } = montar({ agora: "2027-02-11T15:00:00Z", cartao });
    const s = await ler(noCartao(paga, 1, "ativo"));
    expect(s).toMatchObject({ emAtraso: true, linkDePagamento: expect.any(String) });
    cartao.cobrancas[1] = cobrada("2027-02-10T12:00:00Z");
    const depois = await ler(lerAssinatura(s.assinaturaRef));
    expect(depois).toMatchObject({ emAtraso: false, linkDePagamento: null });
    expect(lerAssinatura(depois.assinaturaRef)).toMatchObject({ pagos: 2, ate: "20270310" });
  });

  it("⭐ quem já devia e só cadastrou o cartão continua devendo até a cobrança passar", async () => {
    const { ler } = montar({ agora: "2027-02-15T15:00:00Z", cartao: { status: "authorized", date_created: "2027-02-15T14:00:00Z" } });
    expect((await ler(noCartao(paga))).emAtraso).toBe(true);
    const semPagar = await montar({ cartao: { status: "authorized", date_created: "2027-01-15T14:00:00Z" } }).ler(noCartao(nova));
    expect(traduzirSituacao(semPagar, null, new Date("2027-01-15T15:00:00Z"))).toBe("em_atraso");
  });

  it("⭐ teste grátis com cartão: segue em teste até a cobrança, e a cobrança começa o período no fim dele", async () => {
    const cartao = { status: "authorized", date_created: "2027-01-05T12:00:00Z", cobrancas: [] as Array<{ em: string; status: string }> };
    const emTeste = noCartao({ ...nova, ate: "20270115" });
    const fimDoTeste = new Date("2027-01-15T12:00:00Z");
    const s = await montar({ agora: "2027-01-16T15:00:00Z", cartao }).ler(emTeste);
    expect(traduzirSituacao(s, fimDoTeste, new Date("2027-01-16T15:00:00Z"))).toBe("trial");
    cartao.cobrancas.push(cobrada("2027-01-15T06:00:00Z"));
    expect(lerAssinatura((await montar({ agora: "2027-01-16T15:00:00Z", cartao }).ler(emTeste)).assinaturaRef)).toMatchObject({ pagos: 1, desde: "20270115", ate: "20270215" });
  });

  it("⭐ cadastro aberto, pausado ou encerrado: vale o link, como sem cartão", async () => {
    for (const status of ["pending", "paused", "cancelled"]) {
      const s = await montar({ agora: "2027-02-05T15:00:00Z", cartao: { status } }).ler(noCartao(paga));
      expect(s.linkDePagamento).toContain("/cobranca/pagar/");
    }
  });

  it("⭐ estorno no cartão devolve o período", async () => {
    const cartao = { status: "cancelled", cobrancas: [cobrada("2027-01-10T12:00:00Z", "refunded")] };
    const s = await montar({ cartao }).ler(noCartao(paga, 1, "ativo"));
    expect(lerAssinatura(s.assinaturaRef)).toMatchObject({ pagos: 0, cartao: { contadas: 0 } });
  });

  it("⭐ cartão que o provedor não acha LANÇA: nunca vira 'não pagou'", async () => {
    await expect(montar().ler(noCartao(paga, 1, "ativo"))).rejects.toMatchObject({ status: 404 });
  });

  const cadastrar = (m: ReturnType<typeof montar>, assinatura: AssinaturaDoMercadoPago) =>
    m.ad.criarCobrancaNoCartao({ orgId: ORG, assinatura, titulo: "Marca — Pro", valorCents: 52_500, email: "quem@example.com", cartao: "c".repeat(32), urlDeVolta: "https://crm.example.com/v" });

  it("⭐ o cadastro: já autorizado com o código do cartão, valor com a taxa, começando quando acaba o que já está pago", async () => {
    const m = montar();
    expect(await cadastrar(m, paga)).toBe("2c93808400000001");
    const corpo = JSON.parse(String(m.pedidos.at(-1)!.init.body)) as Record<string, unknown>;
    expect(corpo).toMatchObject({
      status: "authorized", card_token_id: "c".repeat(32), payer_email: "quem@example.com", back_url: "https://crm.example.com/v",
      auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: 525, currency_id: "BRL", start_date: "2027-02-10T03:04:59.000Z" },
    });
    await cadastrar(m, { ...nova, intervalo: "ano" });
    const anual = JSON.parse(String(m.pedidos.at(-1)!.init.body)) as { auto_recurring: Record<string, unknown> };
    expect(anual.auto_recurring).toMatchObject({ frequency: 12 });
    expect(anual.auto_recurring).not.toHaveProperty("start_date");
  });

  it("⭐ cadastro que cai no meio não é repetido: cada repetição criaria OUTRA cobrança mensal", async () => {
    const m = montar({ rotas: { "/preapproval": [500, {}] } });
    await expect(cadastrar(m, nova)).rejects.toMatchObject({ transitorio: true });
    expect(m.pedidos).toHaveLength(1);
  });

  const reservada = { ...nova, cartao: reservaDeCartao(new Date("2027-01-15T14:59:00Z")) };
  const nossa = `crm-${ORG.replaceAll("-", "")}-mabc1234-cartao`;

  it("⭐ a reserva cabe na referência, tranca por dois minutos e depois solta", () => {
    expect(lerAssinatura(escreverAssinatura(reservada))).toEqual(reservada);
    expect(cadastroEmAndamento(reservada, new Date("2027-01-15T15:00:00Z"))).toBe(true);
    expect(cadastroEmAndamento(reservada, new Date("2027-01-15T15:01:01Z"))).toBe(false);
    expect(cadastroEmAndamento(noCartao(nova), new Date("2027-01-15T15:00:00Z"))).toBe(false);
  });

  it("⭐ a resposta do cadastro se perdeu: a leitura acha a cobrança no provedor, mesmo na segunda página", async () => {
    const outras = Array.from({ length: 60 }, (_, i) => ({ id: `outra${String(i).padStart(6, "0")}`, external_reference: i % 2 ? null : "crm-outra-cartao" }));
    const m = montar({ achadas: [...outras, { id: CARTAO, external_reference: nossa }], cartao: { status: "authorized", date_created: "2027-01-15T14:59:00Z", cobrancas: [{ em: "2027-01-15T14:59:30Z", status: "approved" }] } });
    expect(lerAssinatura((await m.ler(reservada)).assinaturaRef)).toMatchObject({ pagos: 1, cartao: { id: CARTAO, estado: "ativo", contadas: 1 } });
    expect(m.pedidos.filter((x) => x.url.pathname === "/preapproval/search").every((x) => x.url.searchParams.get("status") === "authorized")).toBe(true);
  });

  it("⭐ a reserva que não virou cobrança: nada muda, e cancelar não encerra a de outra pessoa", async () => {
    const m = montar({ achadas: [{ id: CARTAO, external_reference: "crm-x-outra123-cartao" }], cartao: { status: "authorized" } });
    expect((await m.ler(reservada)).assinaturaRef).toBe(escreverAssinatura(reservada));
    await m.ad.cancelarNoFim(escreverAssinatura(reservada));
    expect(puts(m.pedidos)).toEqual([]);
  });

  it("⭐ cancelar com a resposta perdida encerra a cobrança que ficou viva", async () => {
    const m = montar({ achadas: [{ id: CARTAO, external_reference: nossa }], cartao: { status: "authorized" } });
    await m.ad.cancelarNoFim(escreverAssinatura(reservada));
    expect(puts(m.pedidos)).toEqual([{ status: "cancelled" }]);
  });

  it("⭐ trocar o cartão mexe na cobrança que já existe, com o preço de agora", async () => {
    const m = montar({ cartao: { status: "authorized" } });
    await m.ad.trocarCartao({ id: CARTAO, cartao: "d".repeat(32), valorCents: 52_500 });
    expect(puts(m.pedidos)).toEqual([{ card_token_id: "d".repeat(32), auto_recurring: { transaction_amount: 525, currency_id: "BRL" } }]);
  });

  it("⭐ cancelar a assinatura encerra o cartão; já encerrado, não repete; sem cartão, nem chama", async () => {
    const { ad, pedidos } = montar({ cartao: { status: "authorized" } });
    await ad.cancelarNoFim(escreverAssinatura(noCartao(paga, 1, "ativo")));
    await ad.cancelarNoFim(escreverAssinatura(noCartao(paga, 1, "ativo")));
    expect(puts(pedidos)).toEqual([{ status: "cancelled" }]);
    const semCartao = montar();
    await semCartao.ad.cancelarNoFim(escreverAssinatura(paga));
    expect(semCartao.pedidos).toHaveLength(0);
  });

  it("⭐ provedor que não encerra LANÇA: ninguém recebe 'cancelado' com o cartão ainda cobrando", async () => {
    const { ad } = montar({ cartao: { status: "authorized" }, recusaPut: true });
    await expect(ad.cancelarNoFim(escreverAssinatura(noCartao(paga, 1, "ativo")))).rejects.toMatchObject({ status: 400 });
  });

  it("⭐ trocar de plano muda o valor do cartão, com a taxa; cadastro aberto no preço velho morre", async () => {
    const plano = { id: "p", nome: "Outro", precoCents: 20_000, moeda: "BRL" as const, intervalo: "mes" as const };
    const ativo = montar({ cartao: { status: "authorized" } });
    await ativo.ad.trocarPlano({ assinaturaRef: escreverAssinatura(noCartao(paga, 1, "ativo")), plano });
    expect(puts(ativo.pedidos)).toEqual([{ auto_recurring: { transaction_amount: 210, currency_id: "BRL" } }]);
    const aberto = montar({ cartao: { status: "pending" } });
    await aberto.ad.trocarPlano({ assinaturaRef: escreverAssinatura(noCartao(paga)), plano });
    expect(puts(aberto.pedidos)).toEqual([{ status: "cancelled" }]);
  });

  it("⭐ chave de outra conta: o cartão automático não existe nela", async () => {
    const quem = escreverAssinatura(noCartao(paga, 1, "ativo"));
    expect(await montar({ cartao: { status: "authorized" } }).ad.clienteExiste(quem)).toBe(true);
    expect(await montar().ad.clienteExiste(quem)).toBe(false);
  });
});

describe("Pix e cartão avulso", () => {
  const avulsa = { orgId: ORG, referencia: ref(nova, 0), titulo: "Plano", valorCents: 50_000, email: "quem@example.com", documento: "52998224725" };
  const corpo = (m: ReturnType<typeof montar>) => JSON.parse(String(m.pedidos.at(-1)!.init.body));
  const chave = (m: ReturnType<typeof montar>) => new Headers(m.pedidos.at(-1)!.init.headers).get("x-idempotency-key");

  it("⭐ Pix: R$ 500,00 na referência da cobrança, com quem paga, e devolve o QR Code", async () => {
    const m = montar();
    expect(await m.ad.criarPix(avulsa)).toEqual({ copiaECola: COPIA_E_COLA, imagem: expect.stringMatching(/^iVBOR/), expiraEm: new Date("2027-01-15T16:30:00Z") });
    expect(corpo(m)).toMatchObject({
      payment_method_id: "pix", transaction_amount: 500, external_reference: ref(nova, 0), date_of_expiration: "2027-01-15T16:30:00.000+00:00",
      payer: { email: "quem@example.com", identification: { type: "CPF", number: "52998224725" } },
    });
  });

  it("⭐ o mesmo Pix pedido de novo é o MESMO: mesma chave na mesma meia hora, outra se mudar o valor", async () => {
    const chaveDe = async (agora: string, p = avulsa) => {
      const m = montar({ agora });
      await m.ad.criarPix(p);
      return chave(m);
    };
    const primeira = await chaveDe("2027-01-15T15:00:00Z");
    expect(await chaveDe("2027-01-15T15:29:59Z")).toBe(primeira);
    expect(await chaveDe("2027-01-15T15:30:00Z")).not.toBe(primeira);
    expect(await chaveDe("2027-01-15T15:00:00Z", { ...avulsa, valorCents: 60_000 })).not.toBe(primeira);
  });

  it("⭐ cartão avulso: em 1x, com resposta na hora; recusado devolve false", async () => {
    const m = montar();
    const pedir = (x: ReturnType<typeof montar>) => x.ad.cobrarNoCartao({ ...avulsa, valorCents: 52_500, documento: "11222333000181", cartao: "c".repeat(32), metodo: "visa" });
    expect(await pedir(m)).toBe(true);
    expect(corpo(m)).toMatchObject({ token: "c".repeat(32), payment_method_id: "visa", installments: 1, binary_mode: true, transaction_amount: 525, payer: { identification: { type: "CNPJ" } } });
    expect(chave(m)).toMatch(/^[0-9a-f]{64}$/);
    expect(await pedir(montar({ rotas: { "/v1/payments": [201, { status: "rejected" }] } }))).toBe(false);
  });

  it("⭐ o aviso leva o carimbo da empresa, nunca o segredo nem o Access Token, e cabe em 248", async () => {
    const m = montar();
    await m.ad.criarPix(avulsa);
    const url: string = corpo(m).notification_url;
    expect(url.length).toBeLessThanOrEqual(248);
    expect(url).not.toContain(SEGREDO);
    expect(JSON.stringify(corpo(m))).not.toContain(TOKEN);
    expect(verificarWebhookMercadoPago("{}", new Headers(), SEGREDO, new Date(), new URL(`${url}&data.id=99&type=payment`))).toMatchObject({ clienteRef: `org:${ORG}`, tipo: "payment" });
  });

  it("⭐ caiu no meio: repete com a MESMA chave, e o provedor não cobra duas vezes", async () => {
    const m = montar({ rotas: { "/v1/payments": [500, {}] } });
    await expect(m.ad.criarPix(avulsa)).rejects.toMatchObject({ transitorio: true });
    expect(m.pedidos).toHaveLength(3);
    expect(new Set(m.pedidos.map((x) => new Headers(x.init.headers).get("x-idempotency-key"))).size).toBe(1);
  });

  it("conta sem chave Pix: forma indisponível; QR Code estranho não chega à página", async () => {
    const semChave = montar({ rotas: { "/v1/payments": [400, { message: "Collector user without key enabled for QR render", error: "bad_request", cause: [{ code: 13253 }] }] } });
    await expect(semChave.ad.criarPix(avulsa)).rejects.toMatchObject({ codigo: "forma_indisponivel" });
    const torto = montar({ rotas: { "/v1/payments": [201, { point_of_interaction: { transaction_data: { qr_code: COPIA_E_COLA, qr_code_base64: "\"><script>" } } }] } });
    await expect(torto.ad.criarPix(avulsa)).rejects.toMatchObject({ codigo: "resposta_invalida" });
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
    const dep = { lerChave: async () => `producao:${TOKEN}`, marca: "t", urlPublica: null, lerSegredo: async () => null, tolerancia: async () => 7, percentual: async () => 5 };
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
