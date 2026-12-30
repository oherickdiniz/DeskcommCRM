// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { apiClient } from "@/lib/api/client";

import { ChatDaAjuda } from "./_chat";

vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (valor: string) => valor }));
vi.mock("@/lib/api/client", () => ({ apiClient: { post: vi.fn() } }));

const post = vi.mocked(apiClient.post);
const responde = (campos = {}) =>
  post.mockResolvedValueOnce({
    data: { resposta: "1. Abra a Inbox.", telas: [], aula: null, sem_resposta: false, ...campos },
  });

beforeEach(() => post.mockReset());
afterEach(cleanup);

const escrever = (texto: string) => {
  fireEvent.change(screen.getByLabelText("Sua dúvida"), { target: { value: texto } });
  fireEvent.click(screen.getByRole("button", { name: "Perguntar" }));
};

it("pergunta, mostra a resposta e os botões da tela e da aula", async () => {
  responde({
    telas: [{ href: "/app/inbox", nome: "Inbox" }],
    aula: { id: "achar-uma-conversa", titulo: "Achar uma conversa" },
  });
  render(<ChatDaAjuda nivel="atendente" />);
  escrever("Como começo?");
  expect(await screen.findByText("1. Abra a Inbox.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Abrir Inbox" })).toHaveAttribute("href", "/app/inbox");
  expect(screen.getByRole("link", { name: "Assistir: Achar uma conversa" })).toHaveAttribute(
    "href",
    "/app/tutoriais/achar-uma-conversa",
  );
});

it("a sugestão já pergunta, e a conversa seguinte leva o que foi dito", async () => {
  responde();
  responde({ resposta: "Sim." });
  render(<ChatDaAjuda nivel="dono" />);
  fireEvent.click(screen.getByRole("button", { name: "Como cadastro uma atendente?" }));
  await screen.findByText("1. Abra a Inbox.");
  escrever("E depois?");
  await screen.findByText("Sim.");
  expect(post.mock.calls[1]![1]).toEqual({
    mensagens: [
      { role: "user", content: "Como cadastro uma atendente?" },
      { role: "assistant", content: "1. Abra a Inbox." },
      { role: "user", content: "E depois?" },
    ],
  });
});

it("quando falha, avisa e devolve a pergunta ao campo", async () => {
  post.mockRejectedValueOnce(new Error("Limite de hoje."));
  render(<ChatDaAjuda nivel="atendente" />);
  escrever("Como faço?");
  expect(await screen.findByRole("alert")).toHaveTextContent("Limite de hoje.");
  await waitFor(() => expect(screen.getByLabelText("Sua dúvida")).toHaveValue("Como faço?"));
});
