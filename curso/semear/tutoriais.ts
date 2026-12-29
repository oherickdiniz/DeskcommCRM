/**
 * O cenário dos tutoriais narrados (lib/tutoriais): o que a atendente Ana vê.
 *
 * A atendente só abre conversa dela ou da Fila, então a Fernanda — que na base é
 * de outra pessoa — passa a ser cliente da Ana. As outras telas usam as sementes
 * do curso, para as duas fotos contarem a mesma história.
 */
import { type Contexto, conversaId, semErro } from "../semear-demonstracao";
import { semear as semearAgenda } from "./agenda";
import { semear as semearContatos } from "./contatos";
import { semear as semearTarefas } from "./tarefas";

export async function semear(c: Contexto) {
  semErro(
    await c.db.rpc("fn_conversation_assign", {
      p_organization_id: c.org,
      p_conversation_id: conversaId(5),
      p_to_user_id: c.pessoa.ana,
      p_reason: "transfer",
    }),
    "conversa da Fernanda com a Ana",
  );
  await semearContatos(c);
  await semearAgenda(c);
  await semearTarefas(c);
}
