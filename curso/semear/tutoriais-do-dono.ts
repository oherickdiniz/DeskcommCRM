/**
 * O cenário das aulas do DONO (lib/tutoriais, trilha "dono"): o que o Carlos vê.
 *
 * Com os três níveis de acesso ligados, dono é o papel `admin` da empresa, sem
 * poder de administrador da plataforma. A base cria o Carlos como `manager`;
 * aqui ele sobe para `admin`, e a próxima semeadura da base o devolve.
 *
 * As telas usam as sementes do curso. A Ana fica sem horário publicado: é o
 * horário dela que a aula monta. A segunda empresa existe porque, numa instalação
 * com vários clientes, o dono só convida: "Criar usuário com senha" some da tela
 * dele (lib/auth/criar-pessoa-com-senha.ts), e a foto precisa mostrar isso. A base
 * a apaga na próxima semeadura.
 */
import { type Contexto, semErro } from "../semear-demonstracao";
import { semear as semearCampanhas } from "./campanhas";
import { semear as semearConhecimento } from "./conhecimento";
import { semear as semearDesempenho } from "./desempenho";
import { semear as semearDistribuicao } from "./distribuicao-de-atendimento";
import { semear as semearEquipe } from "./equipe";
import { semear as semearFunis } from "./funis";
import { semear as semearRespostas } from "./respostas-rapidas";
import { semear as semearTipos } from "./tipos-de-agendamento";

export async function semear(c: Contexto) {
  semErro(
    await c.db
      .from("user_organizations")
      .update({ role: "admin" })
      .eq("organization_id", c.org)
      .eq("user_id", c.pessoa.carlos),
    "Carlos como dono",
  );
  semErro(
    await c.db.from("organizations").upsert({
      id: "a7000000-0000-4000-8000-000000000001", // declarado em ORGANIZACOES_DE_EXEMPLO
      slug: "odonto-sorriso-leve",
      display_name: "Odonto Sorriso Leve",
      legal_name: "Odonto Sorriso Leve Clínica Odontológica Ltda",
    }),
    "segunda empresa",
  );
  await semearDistribuicao(c);
  await semearFunis(c);
  await semearDesempenho(c);
  await semearRespostas(c);
  await semearTipos(c);
  await semearCampanhas(c);
  semErro(
    await c.db
      .from("campaigns")
      .delete()
      .eq("organization_id", c.org)
      .in("name", ["Lembrete de retorno", "Novidades para a minha lista"]),
    "rascunhos que as aulas de campanha criaram",
  );
  await semearConhecimento(c);
  await semearEquipe(c);
  semErro(
    await c.db
      .from("attendant_availability")
      .update({ schedule: { timezone: "America/Sao_Paulo", windows: [] } })
      .eq("organization_id", c.org)
      .eq("user_id", c.pessoa.ana),
    "Ana sem horário publicado",
  );
}
