-- manifest: **As perguntas que o chat da Ajuda não soube responder ficam guardadas por 90 dias.** Tabela nova `ajuda_perguntas_sem_resposta` (empresa, nível de quem perguntou, texto da pergunta e data), sem o usuário. O administrador do sistema lê na tela Ajuda e sabe que guia falta. Só `service_role`: RLS ligada SEM policy e `revoke` de `public`/`anon`/`authenticated`. O cron `data-retention` apaga as vencidas. Nenhum dado existente muda.

create table if not exists public.ajuda_perguntas_sem_resposta (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  nivel text not null check (nivel in ('administrador', 'dono', 'atendente')),
  pergunta text not null check (char_length(pergunta) between 1 and 500),
  created_at timestamptz not null default now()
);

create index if not exists ajuda_perguntas_sem_resposta_por_data
  on public.ajuda_perguntas_sem_resposta (created_at desc);

comment on table public.ajuda_perguntas_sem_resposta is
  'O que perguntaram no chat da Ajuda e os guias do CRM não respondiam. Não guarda quem perguntou. Expira em 90 dias (cron data-retention). Só o service_role lê e grava: RLS ligada sem policy, sem privilégio para anon/authenticated.';

alter table public.ajuda_perguntas_sem_resposta enable row level security;
revoke all on public.ajuda_perguntas_sem_resposta from public, anon, authenticated;
grant all on public.ajuda_perguntas_sem_resposta to service_role;
