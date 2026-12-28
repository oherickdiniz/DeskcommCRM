import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ post: vi.fn(), refresh: vi.fn(), copiar: vi.fn(), abrir: vi.fn(), token: vi.fn(), meios: vi.fn(), bin: (_: { bin: string | null }) => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: h.post } }));
vi.mock("@/lib/clipboard", () => ({ copyToClipboard: h.copiar }));
vi.mock("@/lib/cobranca/mercadopago-js", () => ({ abrirMercadoPago: h.abrir }));

import { ApiError } from "@/lib/api/types";

import { EscolherPagamento } from "./EscolherPagamento";

const ROTA = "/api/v1/cobranca/pagar";
const BASE = { token: "tok", pix: "R$ 500,00", cartao: "R$ 525,00", chavePublica: "TEST-publica", automatico: null };
const MENSAL = { ...BASE, automatico: { cobrando: false, intervalo: "mes" as const, inicio: null } };
const PIX = { data: { referencia: "crm-x-0", pix: { copia_e_cola: "00020126", imagem: "iVBOR", expira_em: "2099-01-01T00:00:00Z" } } };

beforeEach(() => {
  vi.clearAllMocks();
  h.copiar.mockResolvedValue(true);
  h.token.mockResolvedValue({ id: "codigo-unico" });
  h.meios.mockResolvedValue({ results: [{ id: "debvisa", payment_type_id: "debit_card" }, { id: "visa", payment_type_id: "credit_card" }] });
  h.abrir.mockImplementation(async () => ({
    getPaymentMethods: h.meios,
    fields: {
      createCardToken: h.token,
      create: () => {
        const campo = { mount: () => campo, unmount: () => {}, on: (_e: string, ouvir: typeof h.bin) => { h.bin = ouvir; } };
        return campo;
      },
    },
  }));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

async function preencher(quem: ReturnType<typeof userEvent.setup>, documento = "529.982.247-25") {
  await quem.type(screen.getByLabelText("CPF ou CNPJ de quem paga"), documento);
  await quem.type(screen.getByLabelText("E-mail de quem paga"), "quem@example.com");
}
async function abrirPix(quem: ReturnType<typeof userEvent.setup>) {
  await quem.click(screen.getByRole("button", { name: /Pagar com Pix.*R\$ 500,00/ }));
  await preencher(quem);
  await quem.click(screen.getByRole("button", { name: "Gerar QR Code" }));
}
async function abrirCartao(quem: ReturnType<typeof userEvent.setup>, nome: RegExp) {
  await quem.click(screen.getByRole("button", { name: nome }));
  await quem.type(screen.getByLabelText("Nome impresso no cartão"), "QUEM PAGA");
  await preencher(quem);
  act(() => h.bin({ bin: "41111111" }));
}

describe("Pix na página", () => {
  it("⭐ pede documento e e-mail, mostra o QR Code e copia o código", async () => {
    h.post.mockResolvedValue(PIX);
    const quem = userEvent.setup();
    render(<EscolherPagamento {...BASE} />);
    await abrirPix(quem);
    expect(h.post).toHaveBeenCalledWith(ROTA, { acao: "pix", token: "tok", email: "quem@example.com", documento: "52998224725" }, expect.anything());
    expect((await screen.findByRole("img", { name: "QR Code do Pix" })).getAttribute("src")).toBe("data:image/png;base64,iVBOR");
    await quem.click(screen.getByRole("button", { name: "Copiar código Pix" }));
    expect(h.copiar).toHaveBeenCalledWith("00020126");
    expect(screen.getByText(/Código copiado/)).toBeTruthy();
  });

  it("⭐ CPF errado: diz qual é o problema, sem chamar o servidor", async () => {
    const quem = userEvent.setup();
    render(<EscolherPagamento {...BASE} />);
    await quem.click(screen.getByRole("button", { name: /Pagar com Pix/ }));
    await preencher(quem, "111.111.111-11");
    await quem.click(screen.getByRole("button", { name: "Gerar QR Code" }));
    expect((await screen.findByRole("alert")).textContent).toContain("CPF ou CNPJ inválido");
    expect(h.post).not.toHaveBeenCalled();
  });

  it("⭐ pagou no aplicativo do banco: a página confirma sozinha", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    h.post.mockImplementation(async (_r: string, corpo: { acao: string }) => (corpo.acao === "pix" ? PIX : { data: { pago: true, cartao_ativo: false } }));
    const quem = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<EscolherPagamento {...BASE} />);
    await abrirPix(quem);
    await screen.findByRole("img", { name: "QR Code do Pix" });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByText("Pagamento confirmado. Obrigado!")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "QR Code do Pix" })).toBeNull();
    expect(screen.getByRole("link", { name: "Ir para o sistema" }).getAttribute("href")).toBe("/app");
  });

  it("⭐ já foi pago por outra pessoa: diz, e a página se atualiza", async () => {
    h.post.mockRejectedValue(new ApiError(409, "state_conflict", undefined, "req", "Não há nada a pagar neste link agora."));
    const quem = userEvent.setup();
    render(<EscolherPagamento {...BASE} />);
    await abrirPix(quem);
    expect((await screen.findByRole("alert")).textContent).toContain("nada a pagar");
    expect(h.refresh).toHaveBeenCalled();
  });
});

describe("cartão na página", () => {
  it("⭐ mensalidade: diz quanto e quando cobra, e envia só o código de uso único", async () => {
    h.post.mockImplementation(async (_r: string, corpo: { acao: string }) => ({ data: corpo.acao === "cartao" ? { referencia: "crm-x-0" } : { pago: false, cartao_ativo: true } }));
    const quem = userEvent.setup();
    render(<EscolherPagamento {...MENSAL} />);
    await abrirCartao(quem, /cobrado sozinho.*R\$ 525,00\/mês/);
    expect(screen.getByText(/R\$ 525,00 por mês.*logo depois do cadastro/)).toBeTruthy();
    await quem.click(screen.getByRole("button", { name: "Cadastrar cartão" }));
    expect(await screen.findByText(/Seu cartão está cadastrado/)).toBeTruthy();
    expect(h.token).toHaveBeenCalledWith({ cardholderName: "QUEM PAGA", identificationType: "CPF", identificationNumber: "52998224725" });
    expect(h.post).toHaveBeenNthCalledWith(1, ROTA, { acao: "cartao", token: "tok", email: "quem@example.com", documento: "52998224725", cartao: "codigo-unico", metodo: "visa" }, expect.anything());
    expect(screen.queryByText(/Pagamento confirmado/)).toBeNull();
  });

  it("⭐ recusado: diz, e o formulário continua ali para tentar outro cartão", async () => {
    h.post.mockRejectedValue(new ApiError(422, "cartao_recusado", undefined, "req", "O cartão não foi aprovado."));
    const quem = userEvent.setup();
    render(<EscolherPagamento {...BASE} />);
    await abrirCartao(quem, /Cartão de crédito em 1x.*R\$ 525,00/);
    await quem.click(screen.getByRole("button", { name: "Pagar R$ 525,00" }));
    expect((await screen.findByRole("alert")).textContent).toContain("não foi aprovado");
    expect(screen.getByRole("button", { name: "Pagar R$ 525,00" })).toBeTruthy();
  });

  it.each([
    ["dados errados", () => h.token.mockRejectedValue([{ message: "invalid" }]), /Confira o número/],
    ["cartão de débito", () => h.meios.mockResolvedValue({ results: [{ id: "debvisa", payment_type_id: "debit_card" }] }), /não é de crédito/],
  ])("⭐ %s: a página explica e nada é enviado", async (_n, preparar, texto) => {
    preparar();
    const quem = userEvent.setup();
    render(<EscolherPagamento {...BASE} />);
    await abrirCartao(quem, /Cartão de crédito em 1x/);
    await quem.click(screen.getByRole("button", { name: "Pagar R$ 525,00" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(texto);
    expect(h.post).not.toHaveBeenCalled();
  });

  it("⭐ o Mercado Pago não abriu os campos: diz, e não deixa enviar", async () => {
    h.abrir.mockRejectedValue(new Error("mercadopago_js_indisponivel"));
    const quem = userEvent.setup();
    render(<EscolherPagamento {...BASE} />);
    await quem.click(screen.getByRole("button", { name: /Cartão de crédito em 1x/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("pague com Pix");
    expect((screen.getByRole("button", { name: "Pagar R$ 525,00" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("sem Public Key: só Pix", () => {
    render(<EscolherPagamento {...BASE} chavePublica={null} />);
    expect(screen.queryByRole("button", { name: /Cartão/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Pagar com Pix/ })).toBeTruthy();
  });

  it("⭐ cartão cobrando: dá para trocar e parar, e parar pede confirmação", async () => {
    h.post.mockResolvedValue({ data: { parado: true } });
    const quem = userEvent.setup();
    render(<EscolherPagamento {...MENSAL} pix={null} automatico={{ ...MENSAL.automatico, cobrando: true }} />);
    expect(screen.queryByRole("button", { name: /Pagar com Pix/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Trocar o cartão/ })).toBeTruthy();
    await quem.click(screen.getByRole("button", { name: "Parar a cobrança automática" }));
    expect(h.post).not.toHaveBeenCalled();
    await quem.click(screen.getByRole("button", { name: "Parar de cobrar o cartão" }));
    expect(h.post).toHaveBeenCalledWith(ROTA, { acao: "parar_cartao", token: "tok" }, expect.anything());
    await waitFor(() => expect(screen.getByText(/não será mais cobrado/)).toBeTruthy());
  });
});
