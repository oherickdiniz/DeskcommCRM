/**
 * Etapa da chave de IA no onboarding, com os três níveis ligados: a chave é da
 * plataforma. O dono é recusado antes de qualquer gravação; quem administra a
 * plataforma passa.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ guardar: vi.fn(), padrao: vi.fn(), usuario: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn(async () => null) }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("@/lib/auth/server", () => ({ loadAuthUser: m.usuario }));
vi.mock("@/app/actions/onboarding/_shared", () => ({
  requireOnboardingCtx: vi.fn(async () => ({ orgId: "org", userId: "u1", role: "admin" })),
  OnboardingError: class extends Error {},
}));
vi.mock("@/lib/ai/credenciais/guardar", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  guardarCredencial: m.guardar,
}));
vi.mock("@/lib/ai/pontos/padrao-da-organizacao", () => ({ definirPadraoDeIaDaOrganizacao: m.padrao }));

import { salvarChaveDaIa } from "@/app/actions/onboarding/chaveDaIa";

function formulario() {
  const fd = new FormData();
  fd.set("provider", "openai");
  fd.set("api_key", "valor-de-teste-com-mais-de-8");
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NIVEIS_DE_ACESSO", "");
  m.guardar.mockResolvedValue({ ok: true, last4: "de-8" });
  m.padrao.mockResolvedValue({ ok: true, provider: "openai", modelo: "gpt-5.5" });
});
afterEach(() => vi.unstubAllEnvs());

describe("chave de IA no onboarding, três níveis ligados", () => {
  it("o dono é recusado e nada é gravado", async () => {
    m.usuario.mockResolvedValue({ id: "u1", is_platform_admin: false });
    const r = await salvarChaveDaIa(formulario());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/administrador da plataforma/);
    expect(m.guardar).not.toHaveBeenCalled();
  });

  it("sem usuário, recusa", async () => {
    m.usuario.mockResolvedValue(null);
    expect((await salvarChaveDaIa(formulario())).ok).toBe(false);
    expect(m.guardar).not.toHaveBeenCalled();
  });

  it("o administrador da plataforma grava", async () => {
    m.usuario.mockResolvedValue({ id: "u1", is_platform_admin: true, platform_admin_scope: "full" });
    await salvarChaveDaIa(formulario());
    expect(m.guardar).toHaveBeenCalledTimes(1);
  });
});
