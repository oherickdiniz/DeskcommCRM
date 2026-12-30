import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AulaNarrada } from "@/components/tutoriais/AulaNarrada";
import type { Aula } from "@/lib/tutoriais/catalogo";

const caixa = { x: 10, y: 10, w: 100, h: 40 };
const aula: Aula = {
  id: "teste",
  trilha: "atendente",
  titulo: "Aula",
  resumo: "Resumo da aula.",
  fim: "Fim da aula.",
  telas: ["/app/inbox"],
  abrir: { href: "/app/inbox", rotulo: "Abrir o Inbox" },
  foto: { w: 1440, h: 900 },
  minutos: 1,
  passos: [
    {
      id: "p1",
      foto: "/tutoriais/teste/p1.jpg",
      falas: [
        { texto: "Primeira fala.", foco: null },
        { texto: "Segunda fala.", foco: caixa },
      ],
      clique: { caixa, pedido: "Clique no botão." },
    },
    { id: "p2", foto: "/tutoriais/teste/p2.jpg", falas: [{ texto: "Última fala.", foco: caixa }], clique: null },
  ],
};
const legenda = () => screen.getByTestId("legenda-da-aula").textContent;
const passar = (ms = 3_000) => act(() => void vi.advanceTimersByTime(ms));
const botao = (nome: string) => screen.getByRole("button", { name: nome });

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(720);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(450);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("narra, espera o clique certo, explica o errado e termina com a saída", () => {
  render(<AulaNarrada aula={aula} />);
  passar(20_000);
  expect(legenda()).toBe("Resumo da aula."); // não começa sozinha

  fireEvent.click(botao("Começar a aula"));
  expect(legenda()).toBe("Primeira fala.");
  passar();
  expect(legenda()).toBe("Segunda fala.");
  passar();
  expect(legenda()).toBe("Clique no botão.");
  passar(60_000);
  expect(legenda()).toBe("Clique no botão."); // espera a pessoa

  fireEvent.click(screen.getByTestId("palco-da-aula"));
  expect(legenda()).toMatch(/^Quase!/);
  expect(document.activeElement).toBe(botao("Clique no botão.")); // dá para seguir pelo teclado
  fireEvent.click(botao("Clique no botão."));
  expect(legenda()).toBe("Última fala.");
  passar();
  expect(legenda()).toBe("Fim da aula.");
  expect(screen.getByRole("link", { name: "Abrir o Inbox" }).getAttribute("href")).toBe("/app/inbox");
  expect(window.localStorage.getItem("tutoriais.assistidas")).toBe("teste");
});

it("pausa segura a fala, continuar retoma e avançar pula o clique", () => {
  render(<AulaNarrada aula={aula} />);
  fireEvent.click(botao("Começar a aula"));
  fireEvent.click(botao("Pausar"));
  passar(60_000);
  expect(legenda()).toBe("Primeira fala.");
  fireEvent.click(botao("Continuar"));
  passar();
  expect(legenda()).toBe("Segunda fala.");
  fireEvent.click(botao("Avançar"));
  expect(legenda()).toBe("Última fala.");
  fireEvent.click(botao("Voltar"));
  expect(legenda()).toBe("Primeira fala.");
});

it("sem voz em português, avisa que segue pelas legendas", () => {
  render(<AulaNarrada aula={aula} />);
  fireEvent.click(botao("Começar a aula"));
  expect(screen.getByText(/não tem voz em português/)).toBeTruthy();
  fireEvent.click(botao("Com voz"));
  expect(screen.queryByText(/não tem voz em português/)).toBeNull();
});

it("com a narração gravada, toca o áudio de cada fala e só ele; desligar a voz cala", () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
  const gravada = structuredClone(aula);
  gravada.passos[0]!.falas.forEach((f, i) => (f.audio = `/voz/${i}.mp3`));
  render(<AulaNarrada aula={gravada} />);
  fireEvent.click(botao("Começar a aula"));
  const som = play.mock.contexts[0] as HTMLAudioElement;
  expect(som.src).toMatch(/\/voz\/0\.mp3$/);
  expect(screen.queryByText(/não tem voz em português/)).toBeNull();
  act(() => som.onended!(new Event("ended")));
  expect(legenda()).toBe("Segunda fala.");
  expect(som.src).toMatch(/\/voz\/1\.mp3$/);
  pause.mockClear();
  fireEvent.click(botao("Com voz"));
  expect(pause).toHaveBeenCalled();
  expect(play).toHaveBeenCalledTimes(2);
  passar();
  expect(legenda()).toBe("Clique no botão.");
});

it("tela cheia abre a aula na tela toda e o Esc volta, sem perder o ponto da aula", () => {
  render(<AulaNarrada aula={aula} />);
  const caixaDaAula = screen.getByTestId("aula");
  fireEvent.click(botao("Começar em tela cheia"));
  expect(caixaDaAula.className).toContain("fixed inset-0");
  passar();
  expect(legenda()).toBe("Segunda fala.");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(caixaDaAula.className).not.toContain("fixed");
  expect(legenda()).toBe("Segunda fala.");
  fireEvent.click(botao("Tela cheia"));
  fireEvent.click(botao("Sair da tela cheia"));
  expect(caixaDaAula.className).not.toContain("fixed");
});
