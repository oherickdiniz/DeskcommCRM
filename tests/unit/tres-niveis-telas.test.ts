import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { exigirTela } from "@/lib/auth/exigir-tela";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import type { Role } from "@/lib/auth/types";

vi.mock("next/navigation", () => ({
  redirect: (para: string) => {
    throw new Error(`redirect:${para}`);
  },
}));
vi.mock("@/lib/auth/server", () => ({ requireAuth: vi.fn(), resolveActiveOrg: vi.fn() }));

function entrar(role: Role, plataforma = false) {
  vi.mocked(requireAuth).mockResolvedValue({
    is_platform_admin: plataforma,
    platform_admin_scope: plataforma ? "full" : null,
    support: null,
  } as never);
  vi.mocked(resolveActiveOrg).mockResolvedValue({ orgId: "o", name: "Org", role });
}

beforeEach(() => vi.stubEnv("NIVEIS_DE_ACESSO", ""));
afterEach(() => vi.unstubAllEnvs());

it("endereço técnico digitado à mão não abre para o dono", async () => {
  entrar("admin");
  await expect(exigirTela("/app/ai/credentials")).rejects.toThrow("redirect:/403");
  entrar("admin", true);
  await expect(exigirTela("/app/ai/credentials")).resolves.toBeUndefined();
});

it("faturamento abre para o dono e não para a secretária", async () => {
  entrar("admin");
  await expect(exigirTela("/app/faturamento")).resolves.toBeUndefined();
  entrar("agent");
  await expect(exigirTela("/app/faturamento")).rejects.toThrow("redirect:/403");
});
