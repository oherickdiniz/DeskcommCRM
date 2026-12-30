-- manifest: **A campanha pode pausar em lotes.** `campaigns` ganha `pausa_cada_envios`, `pausa_min_minutos` e `pausa_max_minutos`: a cada N mensagens enviadas, a campanha para por um tempo entre o mínimo e o máximo antes de seguir. Vazio = sem pausa, como hoje. Só acrescenta três colunas opcionais e uma restrição de sanidade; nenhum dado existente muda.
--
-- Os três campos são um valor só: sem a quantidade ou sem o mínimo não há pausa. A duração de cada
-- pausa é calculada no código (`pausaDestaVez`, `lib/campanhas/ritmo.ts`), fixa por lote.
alter table public.campaigns add column if not exists pausa_cada_envios integer;
alter table public.campaigns add column if not exists pausa_min_minutos integer;
alter table public.campaigns add column if not exists pausa_max_minutos integer;
alter table public.campaigns drop constraint if exists campaigns_pausa_em_lotes_check;
alter table public.campaigns add constraint campaigns_pausa_em_lotes_check check (
  (pausa_cada_envios is null and pausa_min_minutos is null and pausa_max_minutos is null)
  or (pausa_cada_envios is not null and pausa_min_minutos is not null
      and pausa_cada_envios between 1 and 10000
      and pausa_min_minutos between 1 and 1440
      and (pausa_max_minutos is null
           or (pausa_max_minutos between 1 and 1440 and pausa_max_minutos >= pausa_min_minutos)))
);

notify pgrst, 'reload schema';
