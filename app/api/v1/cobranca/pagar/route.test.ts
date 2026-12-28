import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  ligada: true, porIp: true, porOrg: true, sincronizar: vi.fn(), ler: vi.fn(), conferir: vi.fn(), guardar: vi.fn(), pix: vi.fn(), cobrar: vi.fn(), cadastrar: vi.fn(), trocar: vi.fn(), encerrar: vi.fn(), audit: vi.fn(),
  cartoes: true,
}));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: async () => h.ligada }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: async (balde: string) => ({ allowed: balde.startsWith("cobranca-cartao:") ? h.cartoes : h.porIp }) }));
vi.mock("@/lib/cobranca/falhas", async (orig) => ({ ...(await orig<typeof import("@/lib/cobranca/falhas")>()), limiteDoProvedorPorOrg: async () => h.porOrg }));
vi.mock("@/lib/cobranca/configuracao", () => ({ segredoDoWebhook: async () => "segredo" }));
vi.mock("@/lib/cobranca/sincronizar", () => ({ sincronizar: h.sincronizar }));
vi.mock("@/lib/cobranca/pagar-pelo-link", () => ({ lerCobrancaDoLink: h.ler, conferirReferencia: h.conferir, guardarCartao: h.guardar }));
vi.mock("@/lib/cobranca/provedores", () => ({ adaptadorDoMercadoPago: () => ({ criarPix: h.pix, cobrarNoCartao: h.cobrar, criarCobrancaNoCartao: h.cadastrar, trocarCartao: h.trocar, encerrarCartao: h.encerrar }) }));
vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: async () => ({ nome: "Marca" }) }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { tokenDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { ErroDoProvedor } from "@/lib/cobranca/provedores/contrato";
import { reservaDeCartao } from "@/lib/cobranca/provedores/mercadopago";

import { POST } from "./route";

const ORG = "0f8fad5b-d9cb-469f-a165-70867728950e";
const token = tokenDaPagina(ORG, "mensalidade", "segredo");
const REF = "crm-0f8fad5bd9cb469fa16570867728950e-mabc1234-0";
const ASSINATURA = { id: "mabc1234", pagos: 0, intervalo: "mes", desde: "0", ate: "0", dia: 0, encerrada: false };
const comCartao = (estado: string) => ({ ...ASSINATURA, cartao: { id: "2c938084abcd", estado, contadas: 0 } });
const EMAIL = "quem@example.com";
const CPF = "52998224725";
const TOKEN_DO_CARTAO = "c".repeat(32);
const NOVO = "2c93808400000001";
const quem = { email: EMAIL, documento: "529.982.247-25" };
const pedirPix = () => enviar({ acao: "pix", token, ...quem });
const pagarNoCartao = () => enviar({ acao: "cartao", token, ...quem, cartao: TOKEN_DO_CARTAO, metodo: "visa" });
const COBRANCA = { tipo: "mensalidade", assinatura: ASSINATURA, aPagar: true, pagoAte: null, inicioNoCartao: null, orgId: ORG, empresa: "Clínica", idioma: null, referencia: REF, plano: "Pro", intervalo: "mes", pixCents: 50_000, cartaoCents: 52_500 };
const enviar = (corpo: unknown) => POST(new NextRequest("http://localhost/api/v1/cobranca/pagar", { method: "POST", body: JSON.stringify(corpo) }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h, { ligada: true, porIp: true, porOrg: true, cartoes: true });
  h.sincronizar.mockResolvedValue({ tipo: "aplicada" });
  h.ler.mockResolvedValue(COBRANCA);
  h.pix.mockResolvedValue({ copiaECola: "00020126", imagem: "iVBOR", expiraEm: new Date("2027-01-15T16:30:00Z") });
  h.cobrar.mockResolvedValue(true);
  h.cadastrar.mockResolvedValue(NOVO);
  h.trocar.mockResolvedValue(undefined);
  h.guardar.mockImplementation(async (_a: unknown, _o: string, a: object, cartao: unknown) => ({ ...a, cartao }));
  h.encerrar.mockResolvedValue(undefined);
});

describe("pagar pelo link", () => {
  it("⭐ Pix: cobra o preço do banco depois de reler o provedor, e devolve o QR Code", async () => {
    const res = await pedirPix();
    expect((await res.json()).data).toEqual({ referencia: REF, pix: { copia_e_cola: "00020126", imagem: "iVBOR", expira_em: "2027-01-15T16:30:00.000Z" } });
    expect(h.pix).toHaveBeenCalledWith({ orgId: ORG, referencia: REF, titulo: "Marca — Pro", valorCents: 50_000, email: EMAIL, documento: CPF });
    expect(h.sincronizar.mock.invocationCallOrder[0]!).toBeLessThan(h.ler.mock.invocationCallOrder[0]!);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "cobranca.checkout_iniciado", organizationId: ORG, metadata: expect.objectContaining({ forma: "pix", valor_cents: 50_000 }) }));
  });

  it("⭐ ajuste do upgrade no cartão: um pagamento só, com a taxa; recusado é 422 e dá para tentar de novo", async () => {
    h.ler.mockResolvedValue({ ...COBRANCA, tipo: "ajuste" });
    expect((await (await pagarNoCartao()).json()).data).toEqual({ referencia: REF });
    expect(h.cobrar).toHaveBeenCalledWith(expect.objectContaining({ valorCents: 52_500, cartao: TOKEN_DO_CARTAO, metodo: "visa", titulo: "Marca — Ajuste do upgrade: Pro" }));
    expect(h.cadastrar).not.toHaveBeenCalled();
    h.cobrar.mockResolvedValue(false);
    const recusado = await pagarNoCartao();
    expect(recusado.status).toBe(422);
    expect((await recusado.json()).error.code).toBe("cartao_recusado");
  });

  it.each([
    ["valor no corpo (quem paga não escolhe o preço)", { acao: "pix", ...quem, valor_cents: 1 }],
    ["CPF que não confere", { acao: "pix", email: EMAIL, documento: "11111111111" }],
    ["sem e-mail", { acao: "pix", documento: CPF }],
    ["número de cartão no lugar do código", { acao: "cartao", ...quem, cartao: "4111 1111 1111 1111", metodo: "visa" }],
  ])("⭐ %s: 422, sem tocar o provedor", async (_n, corpo) => {
    expect((await enviar({ token, ...corpo })).status).toBe(422);
    expect(h.sincronizar).not.toHaveBeenCalled();
  });

  it("⭐ já pago nesse meio tempo: 409, e nada é cobrado", async () => {
    h.ler.mockResolvedValue({ tipo: "nada_a_pagar" });
    expect((await pedirPix()).status).toBe(409);
    expect((await pagarNoCartao()).status).toBe(409);
    expect(h.pix).not.toHaveBeenCalled();
    expect(h.cadastrar).not.toHaveBeenCalled();
  });

  it("⭐ link adulterado ou cobrança desligada: 404, sem tocar banco nem provedor", async () => {
    expect((await enviar({ acao: "pix", token: token.replace(".m.", ".a."), ...quem })).status).toBe(404);
    h.ligada = false;
    expect((await pedirPix()).status).toBe(404);
    expect(h.sincronizar).not.toHaveBeenCalled();
  });

  it("limites: por IP e por empresa, 429 com Retry-After", async () => {
    h.porOrg = false;
    expect((await pedirPix()).status).toBe(429);
    h.porIp = false;
    expect((await pedirPix()).headers.get("Retry-After")).toBe("60");
    expect(h.sincronizar).not.toHaveBeenCalled();
  });

  it("⭐ muitos cartões na mesma hora: 429 só no cartão, o Pix segue", async () => {
    h.cartoes = false;
    expect((await pagarNoCartao()).status).toBe(429);
    expect(h.cadastrar).not.toHaveBeenCalled();
    expect((await pedirPix()).status).toBe(200);
  });

  it("⭐ provedor fora do ar: 503, nunca uma cobrança às cegas", async () => {
    h.sincronizar.mockResolvedValue({ tipo: "falhou", erro: "provedor_fora", transitorio: true });
    expect((await pedirPix()).status).toBe(503);
    expect(h.pix).not.toHaveBeenCalled();
  });

  it("conta sem Pix: diz para usar a outra forma; defeito nosso: 500 sem detalhe", async () => {
    h.pix.mockRejectedValueOnce(new ErroDoProvedor(400, "forma_indisponivel", false));
    const res = await pedirPix();
    expect(res.status).toBe(502);
    expect((await res.json()).error.message).toContain("Use a outra");
    h.pix.mockRejectedValueOnce(new Error("segredo interno"));
    const quebrou = await pedirPix();
    expect(quebrou.status).toBe(500);
    expect(await quebrou.text()).not.toContain("segredo interno");
  });

  it("⭐ conferir relê o provedor e responde só se foi pago", async () => {
    h.conferir.mockResolvedValue({ pago: true, cartao_ativo: false });
    const res = await enviar({ acao: "conferir", token, referencia: REF });
    expect((await res.json()).data).toEqual({ pago: true, cartao_ativo: false });
    expect(h.conferir).toHaveBeenCalledWith(expect.anything(), ORG, "mensalidade", REF);
    expect(h.pix).not.toHaveBeenCalled();
  });
});

describe("o cartão cobrado sozinho", () => {
  const guardados = () => h.guardar.mock.calls.map((c) => (c[3] as { id: string } | null)?.id.replace(/^novo.*/, "reserva") ?? null);

  it("⭐ reserva ANTES de cobrar, guarda depois, e nada de quem paga vai para a auditoria", async () => {
    expect((await (await pagarNoCartao()).json()).data).toEqual({ referencia: REF });
    expect(h.cadastrar).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, valorCents: 52_500, email: EMAIL, cartao: TOKEN_DO_CARTAO, assinatura: ASSINATURA }));
    expect(guardados()).toEqual(["reserva", NOVO]);
    expect(h.guardar.mock.invocationCallOrder[0]!).toBeLessThan(h.cadastrar.mock.invocationCallOrder[0]!);
    for (const segredo of [EMAIL, CPF, TOKEN_DO_CARTAO]) expect(JSON.stringify(h.audit.mock.calls)).not.toContain(segredo);
  });

  it("⭐ clique duplo ou outra aba: o segundo não cobra outro cartão", async () => {
    h.guardar.mockResolvedValue(null);
    expect((await pagarNoCartao()).status).toBe(409);
    h.ler.mockResolvedValue({ ...COBRANCA, assinatura: { ...ASSINATURA, cartao: reservaDeCartao(new Date()) } });
    expect((await pagarNoCartao()).status).toBe(409);
    expect((await pedirPix()).status).toBe(409);
    expect(h.cadastrar).not.toHaveBeenCalled();
    expect(h.pix).not.toHaveBeenCalled();
  });

  it("⭐ cartão recusado: 422, e a reserva sai para a pessoa tentar outro", async () => {
    h.cadastrar.mockRejectedValue(new ErroDoProvedor(400, "recusado", false));
    const res = await pagarNoCartao();
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("cartao_recusado");
    expect(guardados()).toEqual(["reserva", null]);
  });

  it("⭐ a resposta se perdeu: a reserva FICA; achada na releitura é sucesso, senão manda esperar", async () => {
    h.cadastrar.mockRejectedValue(new ErroDoProvedor(null, "sem_resposta", true));
    expect((await pagarNoCartao()).status).toBe(503);
    expect(guardados()).toEqual(["reserva"]);
    h.ler.mockResolvedValueOnce(COBRANCA).mockResolvedValueOnce({ ...COBRANCA, assinatura: comCartao("ativo") });
    expect((await pagarNoCartao()).status).toBe(200);
  });

  it("⭐ não conseguiu guardar: encerra a cobrança nova, salvo se outra leitura já a guardou", async () => {
    const soReserva = () => h.guardar.mockImplementationOnce(async (_a: unknown, _o: string, a: object, cartao: unknown) => ({ ...a, cartao })).mockResolvedValueOnce(null);
    soReserva();
    expect((await pagarNoCartao()).status).toBe(409);
    expect(h.encerrar).toHaveBeenCalledWith(expect.objectContaining({ cartao: expect.objectContaining({ id: NOVO }) }));
    h.encerrar.mockClear();
    soReserva();
    h.ler.mockResolvedValueOnce(COBRANCA).mockResolvedValueOnce({ ...COBRANCA, assinatura: { ...ASSINATURA, cartao: { id: NOVO, estado: "ativo", contadas: 0 } } });
    expect((await pagarNoCartao()).status).toBe(200);
    expect(h.encerrar).not.toHaveBeenCalled();
  });

  it("⭐ trocar o cartão em dia: no lugar, sem encerrar; o novo recusado não derruba o antigo", async () => {
    h.ler.mockResolvedValue({ ...COBRANCA, aPagar: false, assinatura: comCartao("ativo") });
    expect((await (await pagarNoCartao()).json()).data).toEqual({ referencia: REF, trocado: true });
    expect(h.trocar).toHaveBeenCalledWith({ id: "2c938084abcd", cartao: TOKEN_DO_CARTAO, valorCents: 52_500 });
    h.trocar.mockRejectedValue(new ErroDoProvedor(400, "recusado", false));
    expect((await pagarNoCartao()).status).toBe(422);
    expect(h.encerrar).not.toHaveBeenCalled();
    expect(h.cadastrar).not.toHaveBeenCalled();
  });

  it("⭐ cartão que não passou: o antigo é encerrado ANTES do novo; se não encerra, não cadastra", async () => {
    h.ler.mockResolvedValueOnce({ ...COBRANCA, assinatura: comCartao("recusado") });
    expect((await pagarNoCartao()).status).toBe(200);
    expect(h.encerrar.mock.invocationCallOrder[0]!).toBeLessThan(h.cadastrar.mock.invocationCallOrder[0]!);
    h.cadastrar.mockClear();
    h.ler.mockResolvedValue({ ...COBRANCA, assinatura: comCartao("recusado") });
    h.encerrar.mockRejectedValue(new ErroDoProvedor(503, "provedor_fora", true));
    expect((await pagarNoCartao()).status).toBe(503);
    expect(h.cadastrar).not.toHaveBeenCalled();
  });

  it("⭐ Pix com o cartão recusado: encerra o cartão, e se ele cobrou no último instante não cobra de novo", async () => {
    h.ler.mockResolvedValueOnce({ ...COBRANCA, assinatura: comCartao("recusado") }).mockResolvedValueOnce({ ...COBRANCA, aPagar: false });
    expect((await pedirPix()).status).toBe(409);
    expect(h.encerrar).toHaveBeenCalledWith(comCartao("recusado"));
    expect(h.pix).not.toHaveBeenCalled();
  });

  it("⭐ cartão parado não atrapalha o Pix", async () => {
    h.ler.mockResolvedValue({ ...COBRANCA, assinatura: comCartao("parado") });
    expect((await pedirPix()).status).toBe(200);
    expect(h.encerrar).not.toHaveBeenCalled();
  });

  it("⭐ parar: encerra, audita e não cobra nada; sem confirmação do provedor, não diz que parou", async () => {
    h.ler.mockResolvedValue({ ...COBRANCA, aPagar: false, assinatura: comCartao("ativo") });
    expect((await (await enviar({ acao: "parar_cartao", token })).json()).data).toEqual({ parado: true });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "cobranca.cartao_automatico_parado", organizationId: ORG }));
    h.encerrar.mockRejectedValue(new ErroDoProvedor(null, "sem_resposta", true));
    expect((await enviar({ acao: "parar_cartao", token })).status).toBe(503);
  });
});
