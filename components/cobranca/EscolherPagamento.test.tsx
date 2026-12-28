import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ post: vi.fn(), refresh: vi.fn(), abrir: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: h.post } }));
vi.mock("@/lib/cobranca/navegar", () => ({ abrirNoNavegador: h.abrir }));

import { ApiError } from "@/lib/api/types";

import { EscolherPagamento } from "./EscolherPagamento";

const BASE = { token: "tok", voltouDe: null, pix: "R$ 500,00", cartao: "R$ 525,00", taxa: "5" };

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("EscolherPagamento", () => {
  it("⭐ mostra os dois preços e abre a forma escolhida", async () => {
    h.post.mockResolvedValue({ data: { url: "https://www.mercadopago.com.br/x" } });
    render(<EscolherPagamento {...BASE} />);
    expect(screen.getByRole("button", { name: /Pagar com Pix.*R\$ 500,00/ })).toBeTruthy();
    expect(screen.getByText(/acréscimo de 5%/)).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: /Cartão de crédito em 1x.*R\$ 525,00/ }));
    expect(h.post).toHaveBeenCalledWith("/api/v1/cobranca/pagar", { acao: "pagar", token: "tok", forma: "cartao" }, expect.anything());
    await waitFor(() => expect(h.abrir).toHaveBeenCalledWith("https://www.mercadopago.com.br/x"));
  });

  it("⭐ endereço que não é https não abre", async () => {
    h.post.mockResolvedValue({ data: { url: "javascript:alert(1)" } });
    render(<EscolherPagamento {...BASE} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /Pagar com Pix/ }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(h.abrir).not.toHaveBeenCalled();
  });

  it("⭐ a volta confere sozinha; pago, some a escolha e aparece a porta do sistema", async () => {
    h.post.mockResolvedValue({ data: { pago: true } });
    render(<EscolherPagamento {...BASE} voltouDe="crm-x-0" />);
    expect(await screen.findByText("Pagamento confirmado. Obrigado!")).toBeTruthy();
    expect(h.post).toHaveBeenCalledWith("/api/v1/cobranca/pagar", { acao: "conferir", token: "tok", referencia: "crm-x-0" });
    expect(screen.queryByRole("button", { name: /Pagar com Pix/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Ir para o sistema" }).getAttribute("href")).toBe("/app");
  });

  it("⭐ já foi pago por outra pessoa: diz, e a página se atualiza", async () => {
    h.post.mockRejectedValue(new ApiError(409, "state_conflict", undefined, "req", "Não há nada a pagar neste link agora."));
    render(<EscolherPagamento {...BASE} />);
    await userEvent.setup().click(screen.getByRole("button", { name: /Pagar com Pix/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("nada a pagar");
    expect(h.refresh).toHaveBeenCalled();
  });

  it("sem acréscimo configurado, não fala em acréscimo", () => {
    render(<EscolherPagamento {...BASE} taxa={null} />);
    expect(screen.queryByText(/acréscimo/)).toBeNull();
  });
});
