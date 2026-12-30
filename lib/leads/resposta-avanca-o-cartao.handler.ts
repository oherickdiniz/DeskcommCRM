/**
 * Respondeu o cliente, o cartão sai de "Novo".
 *
 * Até aqui só o assistente avançava o cartão (`agent-stage-sync.ts`): quando uma
 * PESSOA respondia, pelo CRM ou pelo WhatsApp do celular, a mensagem era gravada
 * e o negócio seguia em "Novo", como se ninguém tivesse atendido.
 *
 * Consome `message.sent`, que cobre os dois lados: o envio pelo CRM (pessoa ou
 * IA) emite no fim de `messages/_handler.ts`, e a resposta dada no aparelho sai
 * do gatilho de `messages`, em qualquer canal.
 *
 * ─── O que conta como resposta ──────────────────────────────────────────────
 *
 *   - saiu de gente (`ENVIOS_DA_EQUIPE`) ou da IA. `automation` (campanha,
 *     follow-up de texto fixo, texto do aparelho que o canal manda ignorar) e
 *     `system` (integração, aviso institucional) não são alguém respondendo;
 *   - não é toque de follow-up da IA (`proativa`) nem o aviso automático de que
 *     um humano vem aí (`aviso_de_escalacao`);
 *   - saiu de verdade: `failed` e `queued` não são resposta;
 *   - o cliente já tinha falado. Conversa que a empresa começou não é resposta.
 *
 * ─── Para onde vai ──────────────────────────────────────────────────────────
 *
 * Da etapa de passo `new` para a de passo `contacted` (`agent_stage_hint`),
 * nunca pelo nome: renomear a coluna não quebra a regra, e funil sem essas
 * marcas não muda. Card que já passou dali fica onde está.
 */
import type { Actor } from "@/lib/api/handlers/types";
import { eFalaDaEquipe } from "@/lib/escalacao/fala-da-equipe";
import type { EventHandler, EventRow, HandlerResult } from "@/lib/event-log/dispatcher";
import { sincronizaEstagioDoAgente } from "@/lib/leads/agent-stage-sync";
import { createAdminClient } from "@/lib/supabase/admin";

const CONSUMER_KEY = "leads.resposta-avanca-o-cartao";

const FONTE = "resposta-avanca-o-cartao";
const PASSO_NOVO = "new";
const PASSO_RESPONDIDO = "contacted";
const STATUS_QUE_SAIU: ReadonlySet<string> = new Set(["sent", "delivered", "read"]);

const resultado = (status: HandlerResult["status"], detail?: string): HandlerResult => ({
  consumer_key: CONSUMER_KEY,
  status,
  detail,
});

interface MensagemEnviada {
  conversation_id: string;
  contact_id: string;
  direction: string;
  type: string;
  status: string;
  sent_via: string | null;
  sent_by_user_id: string | null;
  created_at: string;
  metadata: Record<string, unknown> | null;
}

/** Quem aparece na linha do tempo. Do aparelho não se sabe qual pessoa foi. */
function atorDaResposta(m: MensagemEnviada): Actor {
  if (eFalaDaEquipe(m) && m.sent_by_user_id) return { type: "user", id: m.sent_by_user_id };
  return { type: "webhook_source", id: FONTE };
}

async function handle(row: EventRow): Promise<HandlerResult> {
  // O gatilho do banco manda o id no payload; o envio pelo CRM, em `entity_id`.
  const doPayload = row.payload?.message_id;
  const mensagemId = typeof doPayload === "string" && doPayload ? doPayload : row.entity_id;
  if (!mensagemId) return resultado("skipped", "sem_mensagem");
  if (row.payload?.proativa === true) return resultado("skipped", "follow_up");

  const admin = createAdminClient();
  const org = row.organization_id;

  const { data: linha, error: erroDaMensagem } = await admin
    .from("messages")
    .select(
      "conversation_id, contact_id, direction, type, status, sent_via, sent_by_user_id, created_at, metadata",
    )
    .eq("organization_id", org)
    .eq("id", mensagemId)
    .maybeSingle();
  if (erroDaMensagem) return resultado("error", "falha_ao_ler_a_mensagem");
  // O eco do próprio envio é apagado depois de gravado: a linha pode não existir.
  if (!linha) return resultado("skipped", "mensagem_nao_existe");
  const m = linha as MensagemEnviada;

  const daIA = m.direction === "outbound" && m.sent_via === "ai";
  if (!eFalaDaEquipe(m) && !daIA) return resultado("skipped", "envio_automatico");
  if (m.metadata?.aviso_de_escalacao === true) return resultado("skipped", "envio_automatico");
  if (m.type === "reaction") return resultado("skipped", "reacao");
  if (!STATUS_QUE_SAIU.has(m.status)) return resultado("skipped", "nao_saiu");

  const [conversa, contato, falaDoCliente] = await Promise.all([
    admin
      .from("conversations")
      .select("is_group")
      .eq("organization_id", org)
      .eq("id", m.conversation_id)
      .maybeSingle(),
    admin
      .from("contacts")
      .select("is_personal")
      .eq("organization_id", org)
      .eq("id", m.contact_id)
      .maybeSingle(),
    admin
      .from("messages")
      .select("id")
      .eq("organization_id", org)
      .eq("conversation_id", m.conversation_id)
      .eq("direction", "inbound")
      .neq("type", "reaction")
      .lte("created_at", m.created_at)
      .limit(1),
  ]);
  if (conversa.error || contato.error || falaDoCliente.error) {
    return resultado("error", "falha_ao_ler_a_conversa");
  }
  if ((conversa.data as { is_group: boolean | null } | null)?.is_group) return resultado("skipped", "grupo");
  if ((contato.data as { is_personal: boolean | null } | null)?.is_personal) {
    return resultado("skipped", "contato_pessoal");
  }
  if (!falaDoCliente.data?.length) return resultado("skipped", "cliente_ainda_nao_falou");

  const r = await sincronizaEstagioDoAgente(admin, {
    organizationId: org,
    contactId: m.contact_id,
    passo: PASSO_RESPONDIDO,
    somenteDe: PASSO_NOVO,
    origem: { fonte: FONTE, actor: atorDaResposta(m), explicacao: "(o cliente foi respondido)" },
  });
  if (r.moveu) return resultado("ok", "movido");
  // Só falha de banco pede nova tentativa; o resto é o estado normal do funil.
  if (r.motivo === "indisponivel" || r.motivo === "falha_de_escrita") return resultado("error", r.motivo);
  return resultado("skipped", r.motivo);
}

export const respostaAvancaOCartaoHandler: EventHandler = {
  key: CONSUMER_KEY,
  naOrgParada: "roda",
  events: ["message.sent"],
  handle,
};
