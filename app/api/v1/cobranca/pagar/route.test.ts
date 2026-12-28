import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  ligada: true, porIp: true, porOrg: true, sincronizar: vi.fn(), ler: vi.fn(), conferir: vi.fn(), guardar: vi.fn(), criar: vi.fn(), cadastrar: vi.fn(), encerrar: vi.fn(), audit: vi.fn(),
}));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: async () => h.ligada }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: h.porIp }) }));
vi.mock("@/lib/cobranca/falhas", async (orig) => ({ ...(await orig<typeof import("@/lib/cobranca/falhas")>()), limiteDoProvedorPorOrg: async () => h.porOrg }));
vi.mock("@/lib/cobranca/configuracao", () => ({ segredoDoWebhook: async () => "segredo" }));
vi.mock("@/lib/cobranca/sincronizar", () => ({ sincronizar: h.sincronizar }));
vi.mock("@/lib/cobranca/pagar-pelo-link", () => ({ lerCobrancaDoLink: h.ler, conferirReferencia: h.conferir, guardarCartao: h.guardar }));
vi.mock("@/lib/cobranca/provedores", () => ({ adaptadorDoMercadoPago: () => ({ criarPreferencia: h.criar, criarCobrancaNoCartao: h.cadastrar, encerrarCartao: h.encerrar }) }));
vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: async () => ({ nome: "Marca" }) }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { tokenDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { ErroDoProvedor } from "@/lib/cobranca/provedores/contrato";

import { POST } from "./route";

const ORG = "0f8fad5b-d9cb-469f-a165-70867728950e";
const token = tokenDaPagina(ORG, "mensalidade", "segredo");
const REF = "crm-0f8fad5bd9cb469fa16570867728950e-mabc1234-0";
const ASSINATURA = { id: "mabc1234", pagos: 0, intervalo: "mes", desde: "0", ate: "0", dia: 0, encerrada: false };
const comCartao = (estado: string) => ({ ...ASSINATURA, cartao: { id: "2c938084abcd", estado, contadas: 0 } });
const EMAIL = "quem@example.com";
const COBRANCA = { tipo: "mensalidade", assinatura: ASSINATURA, aPagar: true, pagoAte: null, inicioNoCartao: null, orgId: ORG, empresa: "Clínica", idioma: null, referencia: REF, plano: "Pro", intervalo: "mes", pixCents: 50_000, cartaoCents: 52_500 };
const enviar = (corpo: unknown) => POST(new NextRequest("http://localhost/api/v1/cobranca/pagar", { method: "POST", body: JSON.stringify(corpo) }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h, { ligada: true, porIp: true, porOrg: true });
  h.sincronizar.mockResolvedValue({ tipo: "aplicada" });
  h.ler.mockResolvedValue(COBRANCA);
  h.criar.mockResolvedValue("https://www.mercadopago.com.br/x");
  h.cadastrar.mockResolvedValue({ id: "novocartao01", url: "https://www.mercadopago.com.br/cartao" });
  h.guardar.mockResolvedValue(true);
  h.encerrar.mockResolvedValue(undefined);
});

describe("pagar pelo link", () => {
  it.each([["pix", 50_000, "mensalidade"], ["cartao", 52_500, "ajuste"]] as const)("⭐ %s cobra o preço do banco (%i, %s), depois de reler o provedor", async (forma, valorCents, tipo) => {
    h.ler.mockResolvedValue({ ...COBRANCA, tipo });
    const res = await enviar({ acao: "pagar", token, forma });
    expect((await res.json()).data).toEqual({ url: "https://www.mercadopago.com.br/x" });
    expect(h.criar).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, forma, valorCents, referencia: REF, titulo: tipo === "ajuste" ? "Marca — Ajuste do upgrade: Pro" : "Marca — Pro", urlDeVolta: expect.stringContaining(`/cobranca/pagar/${token}?voltou=${REF}`) }));
    expect(h.sincronizar.mock.invocationCallOrder[0]!).toBeLessThan(h.ler.mock.invocationCallOrder[0]!);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "cobranca.checkout_iniciado", organizationId: ORG, metadata: expect.objectContaining({ forma, valor_cents: valorCents }) }));
  });

  it("⭐ valor no corpo é recusado: quem paga não escolhe o preço", async () => {
    expect((await enviar({ acao: "pagar", token, forma: "pix", valor_cents: 1 })).status).toBe(422);
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("⭐ já pago nesse meio tempo: 409, e nenhum checkout novo", async () => {
    h.ler.mockResolvedValue({ tipo: "nada_a_pagar" });
    expect((await enviar({ acao: "pagar", token, forma: "pix" })).status).toBe(409);
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("⭐ link adulterado ou cobrança desligada: 404, sem tocar banco nem provedor", async () => {
    expect((await enviar({ acao: "pagar", token: token.replace(".m.", ".a."), forma: "pix" })).status).toBe(404);
    h.ligada = false;
    expect((await enviar({ acao: "pagar", token, forma: "pix" })).status).toBe(404);
    expect(h.sincronizar).not.toHaveBeenCalled();
  });

  it("limites: por IP e por empresa, 429 com Retry-After", async () => {
    h.porOrg = false;
    expect((await enviar({ acao: "pagar", token, forma: "pix" })).status).toBe(429);
    h.porIp = false;
    expect((await enviar({ acao: "pagar", token, forma: "pix" })).headers.get("Retry-After")).toBe("60");
    expect(h.sincronizar).not.toHaveBeenCalled();
  });

  it("⭐ provedor fora do ar: 503, nunca um checkout às cegas", async () => {
    h.sincronizar.mockResolvedValue({ tipo: "falhou", erro: "provedor_fora", transitorio: true });
    expect((await enviar({ acao: "pagar", token, forma: "pix" })).status).toBe(503);
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("conta sem Pix: diz para usar a outra forma; defeito nosso: 500 sem detalhe", async () => {
    h.criar.mockRejectedValueOnce(new ErroDoProvedor(422, "forma_indisponivel", false));
    const res = await enviar({ acao: "pagar", token, forma: "pix" });
    expect(res.status).toBe(502);
    expect((await res.json()).error.message).toContain("Use a outra");
    h.criar.mockRejectedValueOnce(new Error("segredo interno"));
    const quebrou = await enviar({ acao: "pagar", token, forma: "pix" });
    expect(quebrou.status).toBe(500);
    expect(await quebrou.text()).not.toContain("segredo interno");
  });

  it("⭐ conferir relê o provedor e responde só se foi pago", async () => {
    h.conferir.mockResolvedValue({ pago: true, cartao_ativo: false });
    const res = await enviar({ acao: "conferir", token, referencia: REF });
    expect((await res.json()).data).toEqual({ pago: true, cartao_ativo: false });
    expect(h.conferir).toHaveBeenCalledWith(expect.anything(), ORG, "mensalidade", REF);
    expect(h.criar).not.toHaveBeenCalled();
  });
});

describe("o cartão cobrado sozinho", () => {
  const pagarNoCartao = () => enviar({ acao: "pagar", token, forma: "cartao", email: EMAIL });

  it("⭐ cadastra com o preço do banco, guarda ANTES de entregar o endereço, e o e-mail não vai para a auditoria", async () => {
    const res = await pagarNoCartao();
    expect((await res.json()).data).toEqual({ url: "https://www.mercadopago.com.br/cartao" });
    expect(h.cadastrar).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, valorCents: 52_500, email: EMAIL, assinatura: ASSINATURA }));
    expect(h.guardar).toHaveBeenCalledWith(expect.anything(), ORG, ASSINATURA, "novocartao01");
    expect(h.criar).not.toHaveBeenCalled();
    expect(JSON.stringify(h.audit.mock.calls)).not.toContain(EMAIL);
  });

  it("⭐ sem e-mail: 422, sem encostar no cartão que já funciona", async () => {
    h.ler.mockResolvedValue({ ...COBRANCA, assinatura: comCartao("ativo") });
    expect((await enviar({ acao: "pagar", token, forma: "cartao" })).status).toBe(422);
    expect(h.encerrar).not.toHaveBeenCalled();
  });

  it("⭐ não conseguiu guardar: encerra o cadastro novo e não entrega o endereço", async () => {
    h.guardar.mockResolvedValue(false);
    expect((await pagarNoCartao()).status).toBe(409);
    expect(h.encerrar).toHaveBeenCalledWith("novocartao01");
  });

  it("⭐ trocar de cartão encerra o antigo ANTES de abrir o novo; se não encerra, não abre", async () => {
    h.ler.mockResolvedValue({ ...COBRANCA, assinatura: comCartao("ativo") });
    expect((await pagarNoCartao()).status).toBe(200);
    expect(h.encerrar.mock.invocationCallOrder[0]!).toBeLessThan(h.cadastrar.mock.invocationCallOrder[0]!);
    h.cadastrar.mockClear();
    h.encerrar.mockRejectedValue(new ErroDoProvedor(503, "provedor_fora", true));
    expect((await pagarNoCartao()).status).toBe(503);
    expect(h.cadastrar).not.toHaveBeenCalled();
  });

  it("⭐ Pix com o cartão recusado: encerra o cartão, e se ele cobrou no último instante não cobra de novo", async () => {
    h.ler.mockResolvedValueOnce({ ...COBRANCA, assinatura: comCartao("recusado") }).mockResolvedValueOnce({ ...COBRANCA, aPagar: false });
    expect((await enviar({ acao: "pagar", token, forma: "pix" })).status).toBe(409);
    expect(h.encerrar).toHaveBeenCalledWith("2c938084abcd");
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("⭐ cadastro aberto e não concluído não atrapalha o Pix", async () => {
    h.ler.mockResolvedValue({ ...COBRANCA, assinatura: comCartao("parado") });
    expect((await enviar({ acao: "pagar", token, forma: "pix" })).status).toBe(200);
    expect(h.encerrar).not.toHaveBeenCalled();
  });

  it("⭐ parar: encerra, audita e não cobra nada; sem confirmação do provedor, não diz que parou", async () => {
    h.ler.mockResolvedValue({ ...COBRANCA, aPagar: false, assinatura: comCartao("ativo") });
    expect((await (await enviar({ acao: "parar_cartao", token })).json()).data).toEqual({ parado: true });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "cobranca.cartao_automatico_parado", organizationId: ORG }));
    expect(h.criar).not.toHaveBeenCalled();
    h.encerrar.mockRejectedValue(new ErroDoProvedor(null, "sem_resposta", true));
    expect((await enviar({ acao: "parar_cartao", token })).status).toBe(503);
  });

  it("e-mail que o Mercado Pago não aceita: 422 com o caminho", async () => {
    h.cadastrar.mockRejectedValue(new ErroDoProvedor(400, "recusado", false));
    const res = await pagarNoCartao();
    expect(res.status).toBe(422);
    expect((await res.json()).error.message).toContain("Confira o e-mail");
  });
});
