import "server-only";
import {
  llmEdgeConfigFromEnv,
  runModelCall,
  type ModelMessage,
} from "@/lib/agent-engine/edge/llm/run-model-call";
import { getSkillsPool } from "@/lib/ai/skills/db";
import { env } from "@/lib/env";

import { guiasAoAlcance, type Alcance } from "./alcance";
import { guiasDaAjuda } from "./base";
import {
  lerEscolha,
  lerResposta,
  pedidoDeEscolha,
  pedidoDeResposta,
  type Fala,
  type RespostaDaAjuda,
} from "./conversa";

/** Mesma chave e mesmo teto de gasto da IA que atende a empresa. */
async function perguntar(
  organizationId: string,
  pedido: { system: string; messages: ModelMessage[] },
  maxOutputTokens: number,
): Promise<string> {
  const { result } = await runModelCall(getSkillsPool(), llmEdgeConfigFromEnv(env), {
    tenantId: organizationId,
    purpose: "ajuda_chat",
    system: pedido.system,
    messages: pedido.messages,
    maxOutputTokens,
  });
  return result.text?.trim() ?? "";
}

export async function responderDuvida(p: {
  organizationId: string;
  alcance: Alcance;
  falas: readonly Fala[];
  idioma?: string | null;
}): Promise<RespostaDaAjuda> {
  const guias = guiasAoAlcance(await guiasDaAjuda(), p.alcance);
  // Folga para o modelo que gasta parte do limite raciocinando antes de escrever.
  const escolha = await perguntar(p.organizationId, pedidoDeEscolha(guias, p.falas), 1000);
  const escolhidos = lerEscolha(escolha, guias);
  const texto = await perguntar(
    p.organizationId,
    pedidoDeResposta(escolhidos, p.alcance, p.falas, p.idioma),
    1500,
  );
  return lerResposta(texto, escolhidos);
}
