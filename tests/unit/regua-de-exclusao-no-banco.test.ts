import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const chamadas: unknown[][] = [];
let resposta: { error: { message: string } | null } = { error: null };
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabela: string) => ({
      delete: () => ({
        eq: async (coluna: string, valor: string) => (chamadas.push(["delete", tabela, coluna, valor]), resposta),
      }),
      upsert: async (linha: { chave: string; valor: string }) => (
        chamadas.push(["upsert", tabela, linha.chave, linha.valor]), resposta
      ),
    }),
  }),
}));
const { warn } = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn } }));

import { espelharReguaDeExclusao } from "@/lib/auth/regua-de-exclusao";

beforeEach(() => {
  chamadas.length = 0;
  resposta = { error: null };
  warn.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe("NIVEIS_DE_ACESSO chega ao banco na partida do servidor", () => {
  it("`original` grava a linha que abre a régua", async () => {
    vi.stubEnv("NIVEIS_DE_ACESSO", "original");
    await espelharReguaDeExclusao();
    expect(chamadas).toEqual([["upsert", "platform_config", "NIVEIS_DE_ACESSO", "original"]]);
  });

  it.each(["", "outro"])("%j apaga a linha: sem ela, o banco fecha", async (valor) => {
    vi.stubEnv("NIVEIS_DE_ACESSO", valor);
    await espelharReguaDeExclusao();
    expect(chamadas).toEqual([["delete", "platform_config", "chave", "NIVEIS_DE_ACESSO"]]);
  });

  it("banco que recusa vira aviso, nunca exceção", async () => {
    vi.stubEnv("NIVEIS_DE_ACESSO", "");
    resposta = { error: { message: "fora do ar" } };
    await expect(espelharReguaDeExclusao()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });
});
