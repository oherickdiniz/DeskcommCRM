/** O que a revisão geral de 31/12/2026 achou quebrado: um caso por conserto. */
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const funil = vi.hoisted(() => ({ atual: {} as Record<string, unknown> }));
vi.mock("@/hooks/pipelines/useDefaultPipeline", () => ({ useDefaultPipeline: () => funil.atual }));
vi.mock("@/lib/api/client", () => ({ apiClient: { get: () => new Promise(() => {}) } }));

import { usePrevisaoFunil } from "@/hooks/metrics/usePrevisaoFunil";
import { listarSemResposta } from "@/lib/ajuda/chat/perguntas";
import { minimoDaTela } from "@/lib/auth/niveis";
import { fraseDoMotivo } from "@/lib/escalacao/passagem";

afterEach(() => vi.unstubAllEnvs());

const comCliente = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe("previsão do funil", () => {
  it("funil ainda a caminho é carregando, nunca erro", () => {
    funil.atual = { data: undefined, isPending: true, isError: false };
    const { result } = renderHook(() => usePrevisaoFunil(), { wrapper: comCliente });
    expect(result.current).toMatchObject({ isLoading: true, isError: false });
  });
  it("funil que não veio é erro, e não carregando para sempre", () => {
    funil.atual = { data: undefined, isPending: false, isError: true };
    const { result } = renderHook(() => usePrevisaoFunil(), { wrapper: comCliente });
    expect(result.current).toMatchObject({ isLoading: false, isError: true });
  });
});

describe("perguntas que a Ajuda não soube", () => {
  it("lê o nome da empresa da coluna que existe", async () => {
    let colunas = "";
    const linha = {
      id: "1",
      nivel: "dono",
      pergunta: "Como?",
      created_at: "2026-12-31",
      organizations: { display_name: "Clínica Sol" },
    };
    const admin = {
      from: () => ({
        select: (c: string) => {
          colunas = c;
          return { order: () => ({ limit: async () => ({ data: [linha], error: null }) }) };
        },
      }),
    };
    const [primeira] = await listarSemResposta(admin as never);
    expect(primeira?.empresa).toBe("Clínica Sol");
    expect(colunas).toContain("organizations(display_name)");
  });
});

describe("campanhas e motivo da passagem", () => {
  it("a tela de campanhas pede o mesmo papel que a API", () => {
    vi.stubEnv("NIVEIS_DE_ACESSO", "");
    expect(minimoDaTela("/app/campaigns")).toBe("manager");
  });
  it("o motivo sai em palavras, e o desconhecido não some", () => {
    expect(fraseDoMotivo("requested_human")).toBe("O cliente pediu para falar com uma pessoa");
    expect(fraseDoMotivo("motivo_novo")).toBe("motivo_novo");
  });
});
