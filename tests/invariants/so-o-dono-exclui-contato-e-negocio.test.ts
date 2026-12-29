/**
 * 9952 — CONTATO E NEGÓCIO SÓ SAEM PELA MÃO DO DONO OU DA PLATAFORMA, também no banco.
 *
 * As rotas já recusavam; a sessão da pessoa fala direto com a API do Supabase, e ali a
 * régua era a antiga. Três portas: DELETE em `contacts`, DELETE em `crm_leads` e
 * `fn_apagar_contato_com_historico`. Com `NIVEIS_DE_ACESSO=original` em `platform_config`
 * a régua de origem volta. Cada recusa tem o par que passa, e cada comando roda numa
 * transação desfeita.
 */
import { execFileSync } from "node:child_process";
import { beforeAll, describe, expect, it } from "vitest";

import {
  GOV_ADMIN,
  GOV_AGENT_A,
  GOV_LEAD,
  GOV_MANAGER,
  GOV_ORG,
  GOV_VIEWER,
  seedGov,
  sql,
} from "./gov-helpers";

const N = "99520000";
const PLATAFORMA = `${N}-1111-4000-8000-000000000001`;
const SUPORTE_LEITURA = `${N}-1111-4000-8000-000000000002`;
const DONO_DE_OUTRA = `${N}-1111-4000-8000-000000000003`;
const OUTRA_ORG = `${N}-0000-4000-8000-000000000001`;
const CONTATO = `${N}-3333-4000-8000-000000000001`;

const ORIGINAL = `insert into public.platform_config (chave, valor) values ('NIVEIS_DE_ACESSO', 'original');`;
const OUTRO_VALOR = `insert into public.platform_config (chave, valor) values ('NIVEIS_DE_ACESSO', 'qualquer');`;

/** Exclui como `usuario` e devolve quantas linhas SOBRARAM, contadas pelo dono do banco. */
function sobra(usuario: string, porta: keyof typeof PORTAS, preparar = ""): number {
  const { comando, tabela, id } = PORTAS[porta];
  const saida = execFileSync(
    "docker",
    ["exec", "-i", process.env.TEST_DB_CONTAINER!, "psql", "-U", "postgres", "-d", "postgres",
      "-v", "ON_ERROR_STOP=1", "-tA", "-f", "-"],
    {
      input: `begin;
        ${preparar}
        set local role authenticated;
        select set_config('request.jwt.claims', '${JSON.stringify({ sub: usuario, role: "authenticated" })}', true);
        ${comando}
        reset role;
        select 'S:' || count(*) from public.${tabela} where id = '${id}';
        rollback;`,
      encoding: "utf8",
      stdio: "pipe",
    },
  );
  return Number(/S:(\d+)/.exec(saida)![1]);
}

const PORTAS = {
  "contato direto": {
    comando: `delete from public.contacts where id = '${CONTATO}';`,
    tabela: "contacts",
    id: CONTATO,
  },
  "contato com histórico": {
    comando: `select public.fn_apagar_contato_com_historico('${CONTATO}', '${GOV_ORG}');`,
    tabela: "contacts",
    id: CONTATO,
  },
  negócio: {
    comando: `delete from public.crm_leads where id = '${GOV_LEAD}';`,
    tabela: "crm_leads",
    id: GOV_LEAD,
  },
} as const;
const NOMES = Object.keys(PORTAS) as (keyof typeof PORTAS)[];

beforeAll(() => {
  seedGov();
  sql(`
    insert into auth.users (id, email) values
      ('${PLATAFORMA}', 'plataforma-9952@invariant.test'),
      ('${SUPORTE_LEITURA}', 'leitura-9952@invariant.test'),
      ('${DONO_DE_OUTRA}', 'dono-9952@invariant.test');
    insert into public.platform_admins (user_id, granted_by, scope, mfa_required, reason) values
      ('${PLATAFORMA}', '${PLATAFORMA}', 'full', false, 'invariante 9952'),
      ('${SUPORTE_LEITURA}', '${PLATAFORMA}', 'support_readonly', false, 'invariante 9952');
    insert into public.organizations (id, slug, legal_name, display_name)
      values ('${OUTRA_ORG}', 'outra-9952', 'Outra', 'Outra');
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${DONO_DE_OUTRA}', '${OUTRA_ORG}', 'admin', now());
    insert into public.contacts (id, organization_id, display_name)
      values ('${CONTATO}', '${GOV_ORG}', 'Contato 9952');
    -- Sem dono: visível para a atendente, então a recusa não é por falta de vista.
    update public.crm_leads set owner_user_id = null where id = '${GOV_LEAD}';
  `);
});

describe.each(NOMES)("%s", (porta) => {
  it.each([
    ["viewer", GOV_VIEWER],
    ["agent", GOV_AGENT_A],
    ["manager", GOV_MANAGER],
    ["dono de outra organização", DONO_DE_OUTRA],
    ["plataforma somente leitura", SUPORTE_LEITURA],
  ])("%s não exclui", (_quem, usuario) => {
    expect(sobra(usuario, porta)).toBe(1);
  });

  it.each([["dono", GOV_ADMIN], ["administrador da plataforma", PLATAFORMA]])("%s exclui", (_quem, usuario) => {
    expect(sobra(usuario, porta)).toBe(0);
  });

  it("a régua de origem devolve a exclusão a agent e manager, e só a eles", () => {
    expect(sobra(GOV_AGENT_A, porta, ORIGINAL)).toBe(0);
    expect(sobra(GOV_MANAGER, porta, ORIGINAL)).toBe(0);
    expect(sobra(GOV_VIEWER, porta, ORIGINAL)).toBe(1);
    expect(sobra(DONO_DE_OUTRA, porta, ORIGINAL)).toBe(1);
  });

  it("valor desconhecido fecha", () => {
    expect(sobra(GOV_AGENT_A, porta, OUTRO_VALOR)).toBe(1);
  });
});

it("a sessão não escreve a opção que abre a régua", () => {
  expect(() => sobra(GOV_ADMIN, "negócio", `set local role authenticated; ${ORIGINAL}`)).toThrow(/permission denied/);
});
