import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EventRow } from "@/lib/event-log/dispatcher";

/**
 * Respondeu o cliente, o cartão sai de "Novo" — por QUALQUER pessoa ou pela IA,
 * pelo CRM ou pelo aparelho. O movimento roda o `sincronizaEstagioDoAgente` REAL
 * contra um banco em memória que APLICA os filtros: um `eq` esquecido no código
 * muda o resultado aqui, em vez de passar batido.
 */
type Linha = Record<string, unknown>;
const banco = vi.hoisted(() => ({
  tabelas: {} as Record<string, Record<string, unknown>[]>,
  rpcs: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  erroEm: null as string | null,
}));
const atividades = vi.hoisted(() => ({ lista: [] as Array<Record<string, unknown>> }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      banco.rpcs.push({ fn, args });
      return { data: null, error: null };
    },
    from(tabela: string) {
      const filtros: Array<(l: Linha) => boolean> = [];
      let mudanca: Linha | null = null;
      const resolver = () => {
        if (banco.erroEm === tabela) return { data: null, error: { message: "banco fora" } };
        const achadas = (banco.tabelas[tabela] ?? []).filter((l) => filtros.every((f) => f(l)));
        if (mudanca) for (const l of achadas) Object.assign(l, mudanca);
        // Cópia, como o banco de verdade: quem leu antes não vê a mudança de depois.
        return { data: structuredClone(achadas), error: null };
      };
      const b = {
        select: () => b,
        update: (m: Linha) => ((mudanca = m), b),
        eq: (c: string, v: unknown) => (filtros.push((l) => l[c] === v), b),
        neq: (c: string, v: unknown) => (filtros.push((l) => l[c] !== v), b),
        lte: (c: string, v: string) => (filtros.push((l) => String(l[c]) <= v), b),
        order: () => b,
        limit: () => b,
        setHeader: () => b,
        maybeSingle: async () => {
          const r = resolver();
          return { data: r.data?.[0] ?? null, error: r.error };
        },
        then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) =>
          Promise.resolve(resolver()).then(ok, erro),
      };
      return b;
    },
  }),
}));
vi.mock("@/lib/leads/activity-emitter", async (orig) => ({
  ...(await orig<typeof import("@/lib/leads/activity-emitter")>()),
  emitLeadActivity: vi.fn(async (_admin: unknown, a: Record<string, unknown>) => {
    atividades.lista.push(a);
    return { ok: true };
  }),
}));
vi.mock("@/lib/atendimento/origem", () => ({ observeServiceOrigin: vi.fn(async () => null) }));
vi.mock("@/lib/leads/posicao-de-entrada", () => ({ lerPosicaoDeEntrada: vi.fn(async () => null) }));

import { respostaAvancaOCartaoHandler } from "@/lib/leads/resposta-avanca-o-cartao.handler";

const ORG = "org-1";
const OUTRA_ORG = "org-2";

function montar(mensagem: Linha = {}, etapa = "novo") {
  banco.rpcs = [];
  banco.erroEm = null;
  atividades.lista = [];
  banco.tabelas = {
    messages: [
      { id: "in-1", organization_id: ORG, conversation_id: "conv", direction: "inbound", type: "text", created_at: "2026-12-29T10:00:00Z" },
      {
        id: "out-1", organization_id: ORG, conversation_id: "conv", contact_id: "cont", direction: "outbound",
        type: "text", status: "sent", sent_via: "external_device", sent_by_user_id: null,
        created_at: "2026-12-29T10:05:00Z", metadata: {}, ...mensagem,
      },
    ],
    conversations: [{ id: "conv", organization_id: ORG, is_group: false }],
    contacts: [{ id: "cont", organization_id: ORG, is_personal: false }],
    crm_pipelines: [{ id: "funil", organization_id: ORG, settings: {} }],
    crm_stages: [
      // Nomes trocados de propósito: quem manda é o passo, não o nome.
      { id: "novo", pipeline_id: "funil", name: "Chegou agora", agent_stage_hint: "new", is_archived: false },
      { id: "resp", pipeline_id: "funil", name: "Atendido", agent_stage_hint: "contacted", is_archived: false },
      { id: "orc", pipeline_id: "funil", name: "Orçamento", agent_stage_hint: "negotiating", is_archived: false },
    ],
    crm_leads: [
      {
        id: "lead", organization_id: ORG, contact_id: "cont", pipeline_id: "funil", stage_id: etapa, status: "open",
        created_at: "2026-12-29T10:00:00Z", last_activity_at: null, custom_fields: {}, won_reason: null,
      },
    ],
  };
}
const etapaDoCartao = () => banco.tabelas.crm_leads![0]!.stage_id;
const evento = (over: Partial<EventRow> = {}): EventRow => ({
  id: "ev", organization_id: ORG, event_type: "message.sent", entity_kind: "message", entity_id: null,
  payload: { message_id: "out-1" }, metadata: {}, consumed_by: [], attempts: 0, ...over,
});

beforeEach(() => montar());

describe("quem responde e por onde não importa", () => {
  it.each([
    ["pelo WhatsApp do celular", { sent_via: "external_device" }],
    ["pelo CRM", { sent_via: "user", sent_by_user_id: "secretaria" }],
    ["a IA", { sent_via: "ai" }],
    ["mensagem já lida quando o evento é processado", { sent_via: "user", status: "read" }],
  ])("%s: o cartão sai de Novo", async (_nome, mensagem) => {
    montar(mensagem);
    const r = await respostaAvancaOCartaoHandler.handle(evento());
    expect(r).toMatchObject({ status: "ok", detail: "movido" });
    expect(etapaDoCartao()).toBe("resp");
  });

  it("o envio pelo CRM traz a mensagem em entity_id", async () => {
    montar({ sent_via: "user", sent_by_user_id: "secretaria" });
    await respostaAvancaOCartaoHandler.handle(evento({ entity_id: "out-1", payload: { status: "sent" } }));
    expect(etapaDoCartao()).toBe("resp");
  });

  it("a linha do tempo diz por que moveu e quem respondeu, e as automações são avisadas", async () => {
    montar({ sent_via: "user", sent_by_user_id: "secretaria" });
    await respostaAvancaOCartaoHandler.handle(evento());
    expect(atividades.lista).toHaveLength(1);
    expect(atividades.lista[0]).toMatchObject({
      reason: "Movido de Chegou agora para Atendido (o cliente foi respondido)",
      actor: { type: "user", id: "secretaria" },
    });
    expect(banco.rpcs).toHaveLength(1);
    expect(banco.rpcs[0]!.args).toMatchObject({
      p_event_type: "lead.stage_changed",
      p_metadata: { actor_kind: "user", source: "resposta-avanca-o-cartao" },
      p_payload: { from_stage_id: "novo", to_stage_id: "resp" },
    });
  });
});

describe("o cartão não anda", () => {
  it.each([
    ["disparo, follow-up fixo ou texto ignorado do aparelho", { sent_via: "automation" }, "envio_automatico"],
    ["integração ou aviso institucional", { sent_via: "system" }, "envio_automatico"],
    ["aviso automático de que um humano vem aí", { sent_via: "ai", metadata: { aviso_de_escalacao: true } }, "envio_automatico"],
    ["mensagem que falhou", { sent_via: "user", status: "failed" }, "nao_saiu"],
    ["mensagem ainda na fila", { sent_via: "user", status: "queued" }, "nao_saiu"],
    ["reação", { type: "reaction" }, "reacao"],
    ["conversa que a empresa começou", { created_at: "2026-12-29T09:00:00Z" }, "cliente_ainda_nao_falou"],
  ])("%s", async (_nome, mensagem, motivo) => {
    montar(mensagem);
    const r = await respostaAvancaOCartaoHandler.handle(evento());
    expect(r).toMatchObject({ status: "skipped", detail: motivo });
    expect(etapaDoCartao()).toBe("novo");
  });

  it("toque de follow-up da IA", async () => {
    montar({ sent_via: "ai" });
    const r = await respostaAvancaOCartaoHandler.handle(evento({ payload: { message_id: "out-1", proativa: true } }));
    expect(r.detail).toBe("follow_up");
    expect(etapaDoCartao()).toBe("novo");
  });

  it("grupo e contato pessoal", async () => {
    banco.tabelas.conversations![0]!.is_group = true;
    expect((await respostaAvancaOCartaoHandler.handle(evento())).detail).toBe("grupo");
    montar();
    banco.tabelas.contacts![0]!.is_personal = true;
    expect((await respostaAvancaOCartaoHandler.handle(evento())).detail).toBe("contato_pessoal");
    expect(etapaDoCartao()).toBe("novo");
  });

  it("cartão que já avançou nunca volta", async () => {
    montar({}, "orc");
    const r = await respostaAvancaOCartaoHandler.handle(evento());
    expect(r).toMatchObject({ status: "skipped", detail: "fora_do_ponto_de_partida" });
    expect(etapaDoCartao()).toBe("orc");
  });

  it("funil sem a etapa de respondido fica como está", async () => {
    banco.tabelas.crm_stages![1]!.agent_stage_hint = null;
    expect((await respostaAvancaOCartaoHandler.handle(evento())).detail).toBe("sem_mapeamento");
    expect(etapaDoCartao()).toBe("novo");
  });

  it("evento de uma organização não alcança a mensagem de outra", async () => {
    const r = await respostaAvancaOCartaoHandler.handle(evento({ organization_id: OUTRA_ORG }));
    expect(r.detail).toBe("mensagem_nao_existe");
    expect(etapaDoCartao()).toBe("novo");
  });
});

it.each(["messages", "contacts", "crm_leads"])("banco fora em %s pede nova tentativa", async (tabela) => {
  banco.erroEm = tabela;
  expect((await respostaAvancaOCartaoHandler.handle(evento())).status).toBe("error");
});
