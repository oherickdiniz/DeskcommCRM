/**
 * Os três níveis: administrador da plataforma > dono (`admin`) > secretária (`agent`).
 * Chama o `requireRole` e o menu de VERDADE; só sessão, banco e auditoria são falsos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { minimoParaExcluir, menuDePlataforma, papeisOferecidos, podeMexerNoTecnico } from "@/lib/auth/niveis";
import { requireRole } from "@/lib/auth/require-role";
import { loadAuthUser, orgAtivaSemPortao } from "@/lib/auth/server";
import type { AuthUser, Role } from "@/lib/auth/types";
import { permitidos } from "@/lib/navigation/interface";
import { createClient } from "@/lib/supabase/server";

vi.mock("@/lib/auth/server", () => ({
  mfaEmDivida: vi.fn(async () => false),
  mfaEmDividaEstrita: vi.fn(async () => false),
  loadAuthUser: vi.fn(),
  orgAtivaSemPortao: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));

const ORG = "22222222-2222-4222-8222-222222222222";
type Pessoa = "plataforma" | "acompanhando" | "acompanhando_leitura" | "dono" | "secretaria";
const PAPEL: Record<Pessoa, Role> = {
  plataforma: "admin",
  acompanhando: "admin",
  acompanhando_leitura: "viewer",
  dono: "admin",
  secretaria: "agent",
};

function usuario(p: Pessoa): AuthUser {
  const daPlataforma = p !== "dono" && p !== "secretaria";
  return {
    id: "11111111-1111-4111-8111-111111111111",
    email: "pessoa@example.com",
    full_name: null,
    avatar_url: null,
    is_platform_admin: daPlataforma,
    platform_admin_scope: daPlataforma ? "full" : null,
    idioma: "pt-BR",
    organizations: [{ organization_id: ORG, organization_name: "Org", role: PAPEL[p], org_status: "active" }],
    support: p.startsWith("acompanhando")
      ? {
          organization_id: ORG,
          name: "Org",
          status: "active",
          access_mode: p === "acompanhando" ? "full" : "support_readonly",
        }
      : null,
  } as unknown as AuthUser;
}

function entrar(p: Pessoa) {
  vi.mocked(loadAuthUser).mockResolvedValue(usuario(p));
  vi.mocked(orgAtivaSemPortao).mockResolvedValue({ orgId: ORG, name: "Org", role: PAPEL[p], org_status: "active" });
  vi.mocked(createClient).mockResolvedValue({
    rpc: vi.fn(async () => ({ data: PAPEL[p], error: null })),
  } as never);
}

async function passa(p: Pessoa, min: Role, resource: string) {
  entrar(p);
  return (await requireRole(min, { resource })).ok;
}

beforeEach(() => vi.stubEnv("NIVEIS_DE_ACESSO", ""));
afterEach(() => vi.unstubAllEnvs());

describe("servidor: configuração técnica é só da plataforma", () => {
  const TECNICOS: Array<[string, Role]> = [
    ["ai_credentials", "admin"],
    ["ai_providers", "admin"],
    ["ai_budget", "admin"],
    ["external_db_connections", "admin"],
    ["organization_extensions", "admin"],
    ["amigo_config", "admin"],
    ["feegow_config", "admin"],
    ["api_tokens", "admin"],
    ["mcp_oauth", "admin"],
    ["webhook_sources", "manager"],
    ["voip_trunk_settings", "manager"],
  ];
  it.each(TECNICOS)("%s (%s)", async (recurso, min) => {
    expect(await passa("plataforma", min, recurso)).toBe(true);
    expect(await passa("acompanhando", min, recurso)).toBe(true);
    expect(await passa("acompanhando_leitura", min, recurso)).toBe(false);
    expect(await passa("dono", min, recurso)).toBe(false);
    expect(await passa("secretaria", min, recurso)).toBe(false);
  });

  it("o dono ainda LÊ provedores e chaves mascaradas, para ajustar o agente", async () => {
    expect(await passa("dono", "manager", "ai_providers")).toBe(true);
    expect(await passa("dono", "manager", "ai_credentials")).toBe(true);
  });

  it("server action técnica segue a mesma regra", () => {
    expect(podeMexerNoTecnico(usuario("plataforma"))).toBe(true);
    expect(podeMexerNoTecnico(usuario("acompanhando"))).toBe(true);
    expect(podeMexerNoTecnico(usuario("dono"))).toBe(false);
  });
});

describe("servidor: dono e secretária", () => {
  it.each(["financeiro", "reports", "metrics", "honorarios_contratos", "honorarios_parcelas"])(
    "%s: dono sim, secretária não, nem para ler",
    async (recurso) => {
      expect(await passa("dono", "viewer", recurso)).toBe(true);
      expect(await passa("secretaria", "viewer", recurso)).toBe(false);
      expect(await passa("secretaria", "agent", recurso)).toBe(false);
    },
  );
  it.each(["team", "channel_sessions", "channel_sessions_qr"])("%s: dono sim, secretária não", async (recurso) => {
    expect(await passa("dono", "admin", recurso)).toBe(true);
    expect(await passa("secretaria", "admin", recurso)).toBe(false);
  });
  it.each(["conversations", "messages", "agenda", "contacts", "crm_tasks", "vendas"])(
    "%s: o dia a dia continua da secretária",
    async (recurso) => expect(await passa("secretaria", "agent", recurso)).toBe(true),
  );
});

describe("excluir contato ou negócio", () => {
  it.each(["contacts", "crm_leads"])("%s: dono e plataforma sim, secretária não", async (recurso) => {
    expect(await passa("dono", minimoParaExcluir(), recurso)).toBe(true);
    expect(await passa("plataforma", minimoParaExcluir(), recurso)).toBe(true);
    expect(await passa("secretaria", minimoParaExcluir(), recurso)).toBe(false);
  });
});

describe("menu", () => {
  const telas = (p: Pessoa) => permitidos(menuDePlataforma(usuario(p)), PAPEL[p]).map((d) => d.href);

  it("o técnico só aparece para a plataforma, inclusive acompanhando um cliente", () => {
    for (const tela of ["/app/ai/credentials", "/app/ai/providers", "/app/settings/api-tokens", "/app/integrations/yampi"]) {
      expect(telas("plataforma")).toContain(tela);
      expect(telas("acompanhando")).toContain(tela);
      expect(telas("dono")).not.toContain(tela);
      expect(telas("secretaria")).not.toContain(tela);
    }
  });
  it("o dono vê equipe, WhatsApp, funil, agentes e financeiro", () => {
    expect(telas("dono")).toEqual(
      expect.arrayContaining([
        "/app/team",
        "/app/connections",
        "/app/settings/tenant/pipelines",
        "/app/ai/agents",
        "/app/faturamento",
        "/app/metrics",
        "/app/webhooks",
      ]),
    );
  });
  it("a secretária vê o dia a dia e não vê dinheiro nem relatório", () => {
    const dela = telas("secretaria");
    expect(dela).toEqual(expect.arrayContaining(["/app/inbox", "/app/agenda", "/app/contacts", "/app/tasks"]));
    for (const tela of ["/app/faturamento", "/app/comandas", "/app/vendas", "/app/honorarios", "/app/metrics", "/app/activities", "/app/connections"]) {
      expect(dela).not.toContain(tela);
    }
  });
});

describe("cadastro e chave geral", () => {
  const TODOS = ["viewer", "agent", "manager", "admin"] as const;
  it("oferece só secretária e dono, e mantém o papel que a pessoa já tem", () => {
    expect(papeisOferecidos(TODOS)).toEqual(["agent", "admin"]);
    expect(papeisOferecidos(TODOS, "manager")).toEqual(["agent", "manager", "admin"]);
  });
  it("valor desconhecido mantém a trava; só `original` devolve a régua antiga", async () => {
    vi.stubEnv("NIVEIS_DE_ACESSO", "qualquer");
    expect(await passa("dono", "admin", "ai_credentials")).toBe(false);
    vi.stubEnv("NIVEIS_DE_ACESSO", "original");
    expect(await passa("dono", "admin", "ai_credentials")).toBe(true);
  });
});
