// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { guardarSemResposta } from "@/lib/ajuda/chat/perguntas";
import { responderDuvida } from "@/lib/ajuda/chat/responder";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";

import { POST } from "./route";

vi.mock("@/lib/auth/require-role", () => ({ requireRole: vi.fn() }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: vi.fn() }));
vi.mock("@/lib/ai/dispatcher/rate-limit", () => ({ checkRateLimit: vi.fn() }));
vi.mock("@/lib/ajuda/chat/responder", () => ({ responderDuvida: vi.fn() }));
vi.mock("@/lib/ajuda/chat/perguntas", () => ({ guardarSemResposta: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/instalacao/modulos", async (original) => ({
  ...(await original<object>()),
  modulosLigados: async () => [],
}));
vi.mock("@/lib/organizacao/capacidades", () => ({ capacidadesDaOrganizacao: async () => [] }));

const resposta = { resposta: "Assim.", telas: [], aula: null, sem_resposta: false };
const pedir = (corpo: unknown = { mensagens: [{ role: "user", content: "Como faço?" }] }) =>
  POST(
    new Request("http://localhost/api/v1/ajuda/conversa", {
      method: "POST",
      body: JSON.stringify(corpo),
    }),
  );

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireSupportWrite).mockResolvedValue(null);
  vi.mocked(requireRole).mockResolvedValue({
    ok: true,
    org: { orgId: "org-1", name: "Empresa", role: "agent" },
    user: { id: "u-1", is_platform_admin: false },
  } as never);
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true } as never);
  vi.mocked(responderDuvida).mockResolvedValue(resposta);
});

describe("POST /api/v1/ajuda/conversa", () => {
  it("todo nível pergunta, e a empresa e o nível vêm da sessão", async () => {
    const res = await pedir();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(resposta);
    expect(vi.mocked(requireRole).mock.calls[0]![0]).toBe("viewer");
    const enviado = vi.mocked(responderDuvida).mock.calls[0]![0];
    expect(enviado.organizationId).toBe("org-1");
    expect(enviado.alcance.nivel).toBe("atendente");
    expect(guardarSemResposta).not.toHaveBeenCalled();
  });

  it("guarda a pergunta sem resposta, sem quem perguntou", async () => {
    vi.mocked(responderDuvida).mockResolvedValue({ ...resposta, sem_resposta: true });
    await pedir();
    expect(guardarSemResposta).toHaveBeenCalledWith(expect.anything(), {
      organizationId: "org-1",
      nivel: "atendente",
      pergunta: "Como faço?",
    });
  });

  it.each([
    [
      "empresa vinda do corpo",
      { organization_id: "org-2", mensagens: [{ role: "user", content: "x" }] },
    ],
    ["conversa que não termina na pessoa", { mensagens: [{ role: "assistant", content: "x" }] }],
    ["sem mensagem", { mensagens: [] }],
  ])("recusa %s sem gastar IA", async (_nome, corpo) => {
    expect((await pedir(corpo)).status).toBe(422);
    expect(responderDuvida).not.toHaveBeenCalled();
  });

  it("no limite do dia responde 429 sem gastar IA", async () => {
    vi.mocked(checkRateLimit).mockImplementation(
      async (balde) => ({ allowed: !balde.startsWith("ajuda:dia:") }) as never,
    );
    expect((await pedir()).status).toBe(429);
    expect(responderDuvida).not.toHaveBeenCalled();
  });

  it("falha da IA vira aviso, não erro cru", async () => {
    vi.mocked(responderDuvida).mockRejectedValue(new Error("segredo do provedor"));
    const res = await pedir();
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("segredo");
  });
});
