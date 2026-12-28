-- manifest: **O Mercado Pago entra como provedor de cobrança, no encaixe que já existe.** `cobranca_assinaturas.provedor` e `webhook_events_log_provider_check` ganham `'mercadopago'`, e o índice único `uniq_webhook_events_log_cobranca` passa a cobrir o provedor novo (o `23505` dele é a idempotência do aviso). Alargamento puro de vocabulário: nenhuma linha que passava deixa de passar, nenhum backfill, nenhuma função e nenhuma policy tocadas.
--
-- O adaptador é `lib/cobranca/provedores/mercadopago.ts`. O checkout grava
-- `provedor = 'mercadopago'` em `cobranca_assinaturas` e a rota do aviso grava
-- `provider = 'mercadopago'` em `webhook_events_log`: sem os dois CHECKs alargados os
-- dois INSERTs morrem com 23514.
--
-- Nenhuma coluna nova: o Mercado Pago não tem assinatura para Pix, então a nossa cabe
-- em `provedor_assinatura_id` (texto, como já era), e `provedor_cliente_id` guarda a
-- empresa (`org:<uuid>`), como no Efi.
--
-- No `supabase/baseline.sql` os blocos são os MESMOS de sempre, editados no lugar (um
-- bloco por constraint). As listas abaixo são as COMPLETAS do baseline: esta migration
-- roda depois das que as alargaram, e uma lista menor apagaria vocabulário em uso.
-- O número 9950 deixa folga para as migrations do projeto original.

alter table public.cobranca_assinaturas
  drop constraint if exists cobranca_assinaturas_provedor_check;
alter table public.cobranca_assinaturas
  add constraint cobranca_assinaturas_provedor_check check (provedor in (
    'stripe', 'asaas', 'efi', 'mercadopago'
  ));

alter table public.webhook_events_log
  drop constraint if exists webhook_events_log_provider_check;
alter table public.webhook_events_log
  add constraint webhook_events_log_provider_check check (provider in (
    'waha', 'nuvemshop', 'generic', 'meta_cloud', 'zernio', 'datafy', 'twilio',
    'stripe', 'asaas', 'efi', 'mercadopago',
    'telegram', 'loja_integrada', 'yampi'
  ));

-- O aviso é `mp:<pagamento>:<janela de 1 minuto>`: a reentrega cai neste 23505 e uma
-- mudança posterior acorda a leitura de novo.
drop index if exists public.uniq_webhook_events_log_cobranca;
create unique index uniq_webhook_events_log_cobranca
  on public.webhook_events_log (provider, external_id)
  where provider in ('stripe', 'asaas', 'efi', 'mercadopago');
