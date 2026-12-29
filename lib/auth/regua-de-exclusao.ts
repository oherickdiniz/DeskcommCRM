/**
 * O banco também decide quem exclui contato e negócio (migration 9952), e ele não lê
 * variável de ambiente. Ao ligar, o servidor copia `NIVEIS_DE_ACESSO` para a linha de
 * mesmo nome em `platform_config`, que `fn_pode_excluir_contato_ou_negocio` lê.
 *
 * Só `original` vira linha. Sem linha, o banco usa a régua fechada — por isso os três
 * níveis APAGAM a linha em vez de gravar outro valor.
 */
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

import { tresNiveisLigados } from "./niveis-ligados";

const CHAVE = "NIVEIS_DE_ACESSO";

/** Nunca lança: roda na partida do servidor, e banco fora do ar não pode impedi-la. */
export async function espelharReguaDeExclusao(): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = tresNiveisLigados()
      ? await admin.from("platform_config").delete().eq("chave", CHAVE)
      : await admin
          .from("platform_config")
          .upsert({ chave: CHAVE, valor: "original", eh_segredo: false, semeado_do_env: true }, { onConflict: "chave" });
    if (error) throw new Error(error.message);
  } catch (erro) {
    logger.warn("[niveis] não deu para copiar NIVEIS_DE_ACESSO para o banco; a régua gravada continua valendo", {
      error: erro instanceof Error ? erro.message : String(erro),
    });
  }
}
