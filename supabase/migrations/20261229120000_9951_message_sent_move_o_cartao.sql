-- manifest: **`message.sent` ganha consumidor: responder o cliente tira o cartão de "Novo".** O evento já era emitido em todo envio (pelo CRM e pelo gatilho de `messages`, que cobre a resposta dada no aparelho), mas estava na lista de REGISTRO da `fn_event_log_e_registro`: a linha nascia `done` e o dreno nunca a lia. Sai da lista; quem o consome é `lib/leads/resposta-avanca-o-cartao.handler.ts`. Sem tabela, coluna nem dado novo. Idempotente.
--
-- ─── O DEFEITO ─────────────────────────────────────────────────────────────
--
-- Só o assistente avançava o cartão (`agent-stage-sync.ts`). Quando uma PESSOA
-- respondia, pelo CRM ou pelo WhatsApp do celular, a mensagem era gravada e o
-- negócio ficava em "Novo", como se ninguém tivesse atendido.
--
-- ─── O CONSERTO (o mesmo da 0417, da 0534 e da 9383) ───────────────────────
--
-- `create or replace` da lista SEM `message.sent`. Corpo idêntico à última
-- definição (9659), com este tipo a menos.
--
-- BACKFILL? NENHUM, de propósito: as linhas antigas ficam `done`. Reabri-las
-- moveria de uma vez cartões de conversas respondidas há semanas.
--
-- No `baseline.sql` a edição é no lugar do bloco único, como nas anteriores.
create or replace function public.fn_event_log_e_registro(p_event_type text)
returns boolean
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select p_event_type = any (array[
    -- IA e agente
    'ai.responded',
    'ai_agent.created',
    'ai_agent.published',
    'ai_agent.run_completed',
    'ai_agent.run_failed',
    'ai_agent.run_started',
    -- agente (harness) — o motor registra quando não há negócio para pendurar
    'agent.activity_unrouted',
    -- canal e conversa
    'channel_session.status_changed',
    'conversation.archived',
    'conversation.claimed',
    'conversation.closed',
    'conversation.transferred',
    'whatsapp.chat_id_not_recognized',
    'whatsapp.conversation_mark_failed',
    -- contato, lead, organização e plataforma
    -- ('lead.reopened' saiu na 0534 e 'lead.updated' na 9383: ganharam consumidor)
    'contact.anonymized',
    'contact.created',
    'contact.deleted',
    'contact.updated',
    'crm.activity_write_failed',
    'incident.resolved',
    'lead.bulk_assigned',
    'lead.bulk_deleted',
    'lead.bulk_tagged',
    'lead.risk_backlog_seeded',
    'org.updated',
    'tenant.onboarded',
    'tenant.reactivated',
    'tenant.suspended',
    'user.profile_updated',
    -- mensagem ('message.failed' saiu na 0417 e 'message.sent' na 9951: ganharam consumidor)
    'message.outbound',
    'message.sending',
    -- LGPD
    'lgpd.export_delivered',
    'lgpd.export_generated',
    'lgpd.redact_applied',
    'lgpd.redact_failed'
  ]::text[]);
$$;

-- Mesma ACL da 0239 (create or replace preserva os grants; repetir deixa o
-- arquivo autocontido para quem lê só esta migration).
revoke all on function public.fn_event_log_e_registro(text) from public, anon;
grant execute on function public.fn_event_log_e_registro(text) to authenticated, service_role;
