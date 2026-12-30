-- manifest: **Contato e negócio só são excluídos pelo dono da empresa ou pela plataforma, também no banco.** Policy restritiva `exclusao_so_do_dono` (DELETE) em `contacts` e `crm_leads`, e a mesma régua em `fn_apagar_contato_com_historico`: `agent` e `manager` deixam de excluir com a própria sessão. A régua é `fn_pode_excluir_contato_ou_negocio`; com `NIVEIS_DE_ACESSO=original` espelhado em `platform_config`, volta a de origem. Nenhum dado tocado.
--
-- As rotas já recusavam (`minimoParaExcluir`, lib/auth/niveis.ts), mas a sessão da
-- pessoa também fala direto com a API do Supabase, e ali a regra era a antiga.
--
-- O banco não lê variável de ambiente. O servidor grava `NIVEIS_DE_ACESSO` em
-- `platform_config` ao ligar (lib/auth/regua-de-exclusao.ts). Sem a linha, vale a
-- régua fechada: a dúvida fecha, como em lib/auth/niveis-ligados.ts.
--
-- A policy é RESTRITIVA, no molde da 9788: as permissivas não mudam, e reaplicar o
-- baseline nunca passa por um estado sem a trava. O servidor (service role e funções
-- `security definer`) e as cascatas de chave estrangeira não passam por ela.

create or replace function public.fn_pode_excluir_contato_ou_negocio(p_org uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return public.fn_is_platform_admin_full()
    or public.fn_role_at_least(p_org, case
      when exists (select 1 from public.platform_config
                    where chave = 'NIVEIS_DE_ACESSO' and valor = 'original') then 'agent'
      else 'admin'
    end);
end;
$$;

revoke execute on function public.fn_pode_excluir_contato_ou_negocio(uuid) from public, anon;
grant  execute on function public.fn_pode_excluir_contato_ou_negocio(uuid) to authenticated, service_role;

do $so_o_dono_exclui$
declare
  v_tabela text;
begin
  foreach v_tabela in array array['contacts', 'crm_leads'] loop
    execute format('drop policy if exists exclusao_so_do_dono on public.%I', v_tabela);
    execute format('create policy exclusao_so_do_dono on public.%I as restrictive for delete to authenticated using (public.fn_pode_excluir_contato_ou_negocio(organization_id))', v_tabela);
  end loop;
end
$so_o_dono_exclui$;

-- Corpo da 9405/9792; muda só quem pode excluir.
create or replace function public.fn_apagar_contato_com_historico(
  p_contact_id uuid,
  p_organization_id uuid
)
returns boolean
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_pessoa boolean := auth.uid() is not null;
begin
  if v_pessoa then
    -- Quem pode excluir na organização pedida (9952), e suporte com escrita.
    if not public.fn_pode_excluir_contato_ou_negocio(p_organization_id)
       or not public.fn_support_write_allowed(p_organization_id) then
      return false;
    end if;
    if not public.fn_session_mfa_proven() then
      raise exception 'contact_delete_mfa_required' using errcode = '42501';
    end if;
    -- A ficha é visível para quem chama: a regra de `tenant_isolation_contacts_read`.
    if not exists (
      select 1 from public.contacts c
       where c.id = p_contact_id
         and c.organization_id = p_organization_id
         and case
               when public.fn_is_platform_admin() then true
               when p_organization_id in (
                 select s.organization_id from public.fn_contact_scope() s where s.org_wide_read) then true
               when c.created_by_user_id = auth.uid() then true
               else public.fn_contact_visivel_por_dono(c.organization_id, c.id, c.created_by_user_id)
             end
    ) then
      return false;
    end if;
  end if;

  -- 9405: compromisso CANCELADO não segura a ficha. Ele fica na agenda, sem
  -- o contato. Reserva de serviço fica de fora (ver cabeçalho da 9405).
  -- Para uma pessoa, só o que ela pode mudar na agenda (`calendar_appointments_write`).
  update public.calendar_appointments a
     set contact_id = null,
         conversation_id = null
   where a.contact_id = p_contact_id
     and a.organization_id = p_organization_id
     and a.status = 'cancelled'
     and a.service_occurrence_id is null
     and (not v_pessoa
          or public.fn_is_platform_admin_full()
          or public.fn_role_at_least(a.organization_id, 'manager')
          or public.fn_can_view_appointment(a.organization_id, a.owner_user_id)
          or public.fn_colegas_podem_mexer_na_agenda(a.organization_id));

  -- RESTRICT da #752: o histórico sai antes da ficha, na mesma transação. Para uma
  -- pessoa, só as conversas que ela vê; havendo outra, a chave estrangeira recusa a
  -- ficha (23503) e nada sai.
  delete from public.messages m
   where m.contact_id = p_contact_id
     and m.organization_id = p_organization_id
     and (not v_pessoa or exists (
       select 1 from public.conversations c
        where c.id = m.conversation_id
          and c.organization_id = m.organization_id
          and public.fn_can_view_conversation(c.organization_id, c.assigned_to_user_id)));

  delete from public.conversations c
   where c.contact_id = p_contact_id
     and c.organization_id = p_organization_id
     and (not v_pessoa
          or public.fn_can_view_conversation(c.organization_id, c.assigned_to_user_id));

  delete from public.contacts
   where id = p_contact_id
     and organization_id = p_organization_id;

  -- `found` é do DELETE da ficha: false = a ficha não estava acessível para quem
  -- chamou (outra organização, papel, corrida) — a rota devolve 404 nesse caso.
  return found;
end;
$$;

revoke execute on function public.fn_apagar_contato_com_historico(uuid, uuid) from public, anon;
grant  execute on function public.fn_apagar_contato_com_historico(uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
