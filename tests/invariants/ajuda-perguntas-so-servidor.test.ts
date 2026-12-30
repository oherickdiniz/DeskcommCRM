import { describe, expect, it } from "vitest";

import { countAs, GOV_AGENT_A, sql } from "./gov-helpers";

/**
 * `ajuda_perguntas_sem_resposta` (migration 9953) é EXCLUSIVA DO SERVIDOR: quem
 * grava é a rota do chat e quem lê é o administrador do sistema, pela rota dele.
 * O texto é livre e pode trazer nome de cliente: nem a própria empresa o alcança
 * pela API do banco.
 */
const NOME = "ajuda_perguntas_sem_resposta";
const TABELA = `public.${NOME}`;
const ORG = "cccccccc-0000-4000-8000-000000000001";

describe("perguntas sem resposta da Ajuda: só o servidor passa", () => {
  it("RLS ligada e nenhuma policy", () => {
    expect(sql(`select relrowsecurity from pg_class where oid = '${TABELA}'::regclass`)).toBe("t");
    expect(
      sql(`select count(*) from pg_policies where schemaname = 'public' and tablename = '${NOME}'`),
    ).toBe("0");
  });

  it("anon e authenticated ficam sem privilégio nenhum; service_role lê, grava e apaga", () => {
    expect(
      sql(
        `select bool_or(has_table_privilege(r, '${TABELA}', p))
           from unnest(array['anon','authenticated']) r,
                unnest(array['select','insert','update','delete']) p`,
      ),
    ).toBe("f");
    expect(
      sql(
        `select bool_and(has_table_privilege('service_role', '${TABELA}', p))
           from unnest(array['select','insert','delete']) p`,
      ),
    ).toBe("t");
  });

  it("quem é da própria empresa também é recusado", () => {
    expect(() =>
      countAs(GOV_AGENT_A, `select count(*) from ${TABELA} where organization_id = '${ORG}';`),
    ).toThrow();
  });

  it("não guarda quem perguntou", () => {
    expect(
      sql(
        `select count(*) from information_schema.columns
          where table_schema = 'public' and table_name = '${NOME}' and column_name like '%user%'`,
      ),
    ).toBe("0");
  });
});
