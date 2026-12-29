// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/app/inbox",
}));
vi.mock("@/hooks/i18n/useT", () => ({ useT: () => (texto: string) => texto }));

import { BotaoTutorial, TutoriaisPorTelaProvider } from "./BotaoTutorial";

const tutoriais = {
  "/app/inbox": [
    { id: "assumir", titulo: "Assumir" },
    { id: "achar", titulo: "Achar" },
  ],
  "/app/tasks": [{ id: "tarefas", titulo: "Tarefas" }],
};
const abrir = (el: React.ReactNode) =>
  render(<TutoriaisPorTelaProvider tutoriais={tutoriais}>{el}</TutoriaisPorTelaProvider>);

afterEach(() => {
  cleanup();
  push.mockReset();
});

it("tela sem aula não mostra botão", () => {
  abrir(<BotaoTutorial tela="/app/audit" />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("com uma aula abre direto; o cartão diz de que tela é", async () => {
  window.history.replaceState(null, "", "/app/crm?a=1");
  abrir(<BotaoTutorial tela="/app/tasks" nomeDaTela="Tarefas" soIcone />);
  await userEvent.click(screen.getByRole("button", { name: "Tutorial: Tarefas" }));
  expect(push).toHaveBeenCalledWith("/app/tutoriais/tarefas?de=%2Fapp%2Fcrm%3Fa%3D1");
});

it("com várias, a pessoa escolhe", async () => {
  abrir(<BotaoTutorial />);
  await userEvent.click(screen.getByRole("button", { name: "Tutorial" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Achar" }));
  expect(push).toHaveBeenCalledTimes(1);
  expect(push.mock.calls[0]![0]).toMatch(/^\/app\/tutoriais\/achar\?de=/);
});
