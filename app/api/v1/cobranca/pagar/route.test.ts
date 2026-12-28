import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  ligada: true, porIp: true, porOrg: true, sincronizar: vi.fn(), ler: vi.fn(), paga: vi.fn(), criar: vi.fn(), audit: vi.fn(),
}));
vi.mock("@/lib/instalacao/modulos", () => ({ moduloLigado: async () => h.ligada }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: h.porIp }) }));
vi.mock("@/lib/cobranca/falhas", async (orig) => ({ ...(await orig<typeof import("@/lib/cobranca/falhas")>()), limiteDoProvedorPorOrg: async () => h.porOrg }));
vi.mock("@/lib/cobranca/configuracao", () => ({ segredoDoWebhook: async () => "segredo" }));
vi.mock("@/lib/cobranca/sincronizar", () => ({ sincronizar: h.sincronizar }));
vi.mock("@/lib/cobranca/pagar-pelo-link", () => ({ lerCobrancaDoLink: h.ler, referenciaFoiPaga: h.paga }));
vi.mock("@/lib/cobranca/provedores", () => ({ adaptadorDoMercadoPago: () => ({ criarPreferencia: h.criar }) }));
vi.mock("@/lib/branding/saida", () => ({ marcaDaSaida: async () => ({ nome: "Marca" }) }));
vi.mock("@/lib/audit", () => ({ audit: h.audit }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

import { tokenDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { ErroDoProvedor } from "@/lib/cobranca/provedores/contrato";

import { POST } from "./route";

const ORG = "0f8fad5b-d9cb-469f-a165-70867728950e";
const token = tokenDaPagina(ORG, "mensalidade", "segredo");
const REF = "crm-0f8fad5bd9cb469fa16570867728950e-mabc1234-0";
const COBRANCA = { tipo: "a_pagar", orgId: ORG, empresa: "Clínica", idioma: null, pagina: "mensalidade", referencia: REF, plano: "Pro", intervalo: "mes", pixCents: 50_000, cartaoCents: 52_500, percentual: 5 };
const enviar = (corpo: unknown) => POST(new NextRequest("http://localhost/api/v1/cobranca/pagar", { method: "POST", body: JSON.stringify(corpo) }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h, { ligada: true, porIp: true, porOrg: true });
  h.sincronizar.mockResolvedValue({ tipo: "aplicada" });
  h.ler.mockResolvedValue(COBRANCA);
  h.criar.mockResolvedValue("https://www.mercadopago.com.br/x");
});

describe("pagar pelo link", () => {
  it.each([["pix", 50_000], ["cartao", 52_500]] as const)("⭐ %s cobra o preço do banco (%i), depois de reler o provedor", async (forma, valorCents) => {
    const res = await enviar({ acao: "pagar", token, forma });
    expect((await res.json()).data).toEqual({ url: "https://www.mercadopago.com.br/x" });
    expect(h.criar).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, forma, valorCents, referencia: REF, titulo: "Marca — Pro", urlDeVolta: expect.stringContaining(`/cobranca/pagar/${token}?voltou=${REF}`) }));
    expect(h.sincronizar.mock.invocationCallOrder[0]!).toBeLessThan(h.ler.mock.invocationCallOrder[0]!);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "cobranca.checkout_iniciado", organizationId: ORG, metadata: expect.objectContaining({ forma, valor_cents: valorCents }) }));
  });

  it("⭐ valor no corpo é recusado: quem paga não escolhe o preço", async () => {
    expect((await enviar({ acao: "pagar", token, forma: "pix", valor_cents: 1 })).status).toBe(422);
    expect(h.criar).not.toHaveBeenCalled();
  });

  it("⭐ já pago nesse meio tempo: 409, e nenhum checkout novo", async () => {
    h.ler.mockResolvedValue({ tipo: "nada_a_pagar", pagoAte: null });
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
    h.paga.mockResolvedValue(true);
    const res = await enviar({ acao: "conferir", token, referencia: REF });
    expect((await res.json()).data).toEqual({ pago: true });
    expect(h.paga).toHaveBeenCalledWith(expect.anything(), ORG, "mensalidade", REF);
    expect(h.criar).not.toHaveBeenCalled();
  });
});
