// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthUser, Role } from "@/lib/auth/types";

const chamada = vi.hoisted(() => vi.fn());
vi.mock("@/lib/agent-engine/edge/llm/run-model-call", () => ({
  runModelCall: chamada,
  llmEdgeConfigFromEnv: () => ({}),
}));
vi.mock("@/lib/ai/skills/db", () => ({ getSkillsPool: () => ({}) }));

// O padrão da instalação; o ambiente de teste do projeto de origem o desliga.
vi.stubEnv("NIVEIS_DE_ACESSO", "");

import { alcanceDe, guiasAoAlcance } from "./alcance";
import { guiasDaAjuda, type Guia } from "./base";
import { COMPLEMENTOS } from "./complementos";
import { lerEscolha, lerResposta, pedidoDeEscolha, pedidoDeResposta } from "./conversa";
import { responderDuvida } from "./responder";

const pessoa = (plataforma = false) =>
  ({
    id: "u",
    is_platform_admin: plataforma,
    platform_admin_scope: plataforma ? "full" : null,
  }) as unknown as AuthUser;
const alcance = (papel: Role, plataforma = false) =>
  alcanceDe({
    user: pessoa(plataforma),
    papel,
    interfaceDaOrganizacao: null,
    modulos: [],
    capacidades: [],
  });
const telasDe = async (papel: Role, plataforma = false) =>
  new Set(guiasAoAlcance(await guiasDaAjuda(), alcance(papel, plataforma)).map((g) => g.tela));

const G = (titulo: string, tela: string, aula?: string): Guia => ({
  titulo,
  tela,
  nomeDaTela: titulo + " tela",
  texto: "texto de " + titulo,
  ...(aula ? { aula: { id: aula, trilha: "atendente" as const, paraTodos: false } } : {}),
});

describe("a base de respostas", () => {
  it("traz os passo a passo do curso, as aulas e os complementos", async () => {
    const guias = await guiasDaAjuda();
    expect(guias.filter((g) => g.aula).length).toBeGreaterThan(30);
    expect(guias.filter((g) => !g.aula).length).toBeGreaterThan(300);
  });

  it("todo guia leva a uma tela que existe", async () => {
    const semTela = [...new Set((await guiasDaAjuda()).map((g) => g.tela))].filter(
      (href) =>
        ![`app${href}`, `app/admin/(protected)${href.replace(/^\/admin/, "")}`].some((p) =>
          existsSync(path.join(process.cwd(), p, "page.tsx")),
        ),
    );
    expect(semTela).toEqual([]);
  });

  it("os guias vão na imagem: são lidos do disco, e o build não os acharia sozinho", () => {
    expect(readFileSync("next.config.ts", "utf8")).toContain('"./curso/licoes/*.json"');
  });

  it("os botões que os complementos citam existem no código da tela", () => {
    const fonte = [
      "components/inbox/PainelIniciarConversa.tsx",
      "components/inbox/MessageBubble.tsx",
      "app/(public)/login/page.tsx",
    ]
      .map((f) => readFileSync(f, "utf8"))
      .join("\n");
    const citados = COMPLEMENTOS.flatMap((c) =>
      [...c.texto.matchAll(/"([^"]+)"/g)].map((m) => m[1]!),
    );
    expect(citados.length).toBeGreaterThan(4);
    expect(citados.filter((c) => !fonte.includes(`t("${c}")`))).toEqual([]);
  });
});

describe("cada nível só aprende o que pode fazer", () => {
  it("atendente: atendimento sim; agentes, conexões e Admin não", async () => {
    const telas = await telasDe("agent");
    expect(telas).toContain("/app/inbox");
    for (const fechada of [
      "/app/ai/agents",
      "/app/connections",
      "/app/metrics",
      "/admin/tenants",
      "/app/settings/atualizacao",
    ])
      expect(telas).not.toContain(fechada);
  });

  it("dono: conexões sim; chaves de IA e Admin não", async () => {
    const telas = await telasDe("admin");
    expect(telas).toContain("/app/connections");
    for (const fechada of ["/app/ai/credentials", "/admin/tenants", "/app/settings/atualizacao"])
      expect(telas).not.toContain(fechada);
  });

  it("administrador do sistema: tudo, inclusive o Admin", async () => {
    const telas = await telasDe("admin", true);
    for (const aberta of ["/app/ai/credentials", "/admin/tenants", "/app/settings/atualizacao"])
      expect(telas).toContain(aberta);
  });

  it("aula de dono não aparece para o atendente, mesmo numa tela que ele abre", async () => {
    const aulas = guiasAoAlcance(await guiasDaAjuda(), alcance("agent")).filter((g) => g.aula);
    expect(aulas.length).toBeGreaterThan(0);
    expect(aulas.every((g) => g.aula!.paraTodos || g.aula!.trilha === "atendente")).toBe(true);
  });

  it("o que está fora do alcance vai com o nome de quem resolve", () => {
    const { fora } = alcance("agent");
    expect(fora).toContainEqual({ nome: "Conexões", quem: "dono da empresa" });
    expect(fora).toContainEqual({ nome: "Credenciais", quem: "administrador do sistema" });
  });
});

describe("a conversa com a IA", () => {
  const guias = [G("A", "/app/inbox"), G("B", "/app/contacts"), G("C", "/app/inbox", "aula-c")];

  it("a escolha vê só títulos, e lê números soltos, repetidos ou fora da lista", () => {
    const { system } = pedidoDeEscolha(guias, [{ role: "user", content: "oi" }]);
    expect(system).toContain("2 B");
    expect(system).not.toContain("texto de B");
    expect(lerEscolha("3, 1, 3 e 99", guias).map((g) => g.titulo)).toEqual(["C", "A"]);
    expect(lerEscolha("0", guias)).toEqual([]);
    expect(lerEscolha("", guias)).toEqual([]);
  });

  it("a resposta recebe os guias escolhidos e as regras do nível", () => {
    const { system } = pedidoDeResposta([guias[1]!], alcance("agent"), [
      { role: "user", content: "oi" },
    ]);
    expect(system).toContain("texto de B");
    expect(system).not.toContain("texto de A");
    expect(system).toContain("Atendente não exclui contato nem negócio");
    expect(system).toContain("Conexões (dono da empresa)");
    expect(pedidoDeResposta([], alcance("admin"), []).system).not.toContain("Atendente não exclui");
  });

  it("tira a linha de fontes do texto e vira botões", () => {
    expect(lerResposta("1. Abra a Inbox.\n\nFONTES: 1, 3", guias)).toEqual({
      resposta: "1. Abra a Inbox.",
      telas: [{ href: "/app/inbox", nome: "C tela" }],
      aula: { id: "aula-c", titulo: "C" },
      sem_resposta: false,
    });
    expect(lerResposta("Faça assim.\n**FONTES:** 2", guias).telas[0]!.href).toBe("/app/contacts");
  });

  it("só é 'sem resposta' quando os guias não tinham; nível de acesso não conta", () => {
    expect(lerResposta("Não há essa explicação.\nFONTES: nenhuma", guias).sem_resposta).toBe(true);
    expect(lerResposta("Fale com o dono.\nFONTES: nivel", []).sem_resposta).toBe(false);
    expect(lerResposta("Resposta sem a linha.", guias)).toMatchObject({
      telas: [],
      sem_resposta: false,
    });
  });
});

describe("responderDuvida", () => {
  beforeEach(() => chamada.mockReset());

  it("escolhe, lê os escolhidos e responde, sempre pela empresa e pelo ponto da Ajuda", async () => {
    const meus = guiasAoAlcance(await guiasDaAjuda(), alcance("agent"));
    const n =
      meus.findIndex((g) => g.titulo === "Começar uma conversa com quem ainda não é contato") + 1;
    chamada
      .mockResolvedValueOnce({ result: { text: String(n) } })
      .mockResolvedValueOnce({ result: { text: "1. Abra a Inbox.\nFONTES: 1" } });
    const r = await responderDuvida({
      organizationId: "org",
      alcance: alcance("agent"),
      falas: [{ role: "user", content: "Como inicio uma conversa com quem não é contato?" }],
    });
    expect(r).toMatchObject({
      resposta: "1. Abra a Inbox.",
      telas: [{ href: "/app/inbox", nome: "Inbox" }],
    });
    expect(chamada).toHaveBeenCalledTimes(2);
    for (const [, , pedido] of chamada.mock.calls)
      expect(pedido).toMatchObject({ tenantId: "org", purpose: "ajuda_chat" });
    expect(chamada.mock.calls[1]![2].system).toContain("digite o telefone com DDD");
  });

  it("o índice inteiro de títulos do administrador cabe numa pergunta barata", async () => {
    const todos = guiasAoAlcance(await guiasDaAjuda(), alcance("admin", true));
    expect(pedidoDeEscolha(todos, []).system.length).toBeLessThan(25_000);
  });
});
