/**
 * As perguntas que a Ajuda não soube responder (`ajuda_perguntas_sem_resposta`,
 * migration 9953). É o laço de volta do chat: o administrador lê e sabe que guia
 * falta escrever. Sem o nome de quem perguntou, e some em 90 dias.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import type { Trilha } from "@/lib/tutoriais/catalogo";

const TABELA = "ajuda_perguntas_sem_resposta";
const MAXIMO_DA_PERGUNTA = 500;
export const DIAS_GUARDADAS = 90;

export type PerguntaSemResposta = {
  id: string;
  empresa: string;
  nivel: Trilha;
  pergunta: string;
  created_at: string;
};

/** Nunca lança: a pessoa já tem a resposta dela, e o registro é para depois. */
export async function guardarSemResposta(
  admin: SupabaseClient,
  p: { organizationId: string; nivel: Trilha; pergunta: string },
): Promise<void> {
  const { error } = await admin.from(TABELA).insert({
    organization_id: p.organizationId,
    nivel: p.nivel,
    pergunta: p.pergunta.slice(0, MAXIMO_DA_PERGUNTA),
  });
  if (error)
    logger.warn("[ajuda] pergunta sem resposta não foi guardada", { detalhe: error.message });
}

/** Todas as empresas: só o administrador do sistema chama. */
export async function listarSemResposta(admin: SupabaseClient): Promise<PerguntaSemResposta[]> {
  const { data, error } = await admin
    .from(TABELA)
    .select("id, nivel, pergunta, created_at, organizations(display_name)")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []).map((linha) => {
    const org = linha.organizations as unknown as { display_name: string } | null;
    return {
      id: linha.id as string,
      empresa: org?.display_name ?? "",
      nivel: linha.nivel as Trilha,
      pergunta: linha.pergunta as string,
      created_at: linha.created_at as string,
    };
  });
}

export async function podarSemResposta(admin: SupabaseClient, agora = Date.now()) {
  return admin
    .from(TABELA)
    .delete({ count: "exact" })
    .lt("created_at", new Date(agora - DIAS_GUARDADAS * 86_400_000).toISOString());
}
