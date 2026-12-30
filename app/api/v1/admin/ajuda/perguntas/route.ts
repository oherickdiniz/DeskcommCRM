import { randomUUID } from "node:crypto";

import { listarSemResposta } from "@/lib/ajuda/chat/perguntas";
import { fail, ok } from "@/lib/api/wrappers";
import {
  falhaDaEscritaDePlatformAdmin,
  requirePlatformAdmin,
} from "@/lib/auth/requirePlatformAdmin";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

/** GET /api/v1/admin/ajuda/perguntas: o que perguntaram e a Ajuda não soube, em todas as empresas. */
export async function GET() {
  const requestId = randomUUID();
  try {
    await requirePlatformAdmin();
  } catch (err) {
    return falhaDaEscritaDePlatformAdmin(err, requestId);
  }
  try {
    return ok(await listarSemResposta(createAdminClient()), { requestId });
  } catch (err) {
    logger.error("[ajuda] perguntas sem resposta ilegíveis", {
      requestId,
      erro: err instanceof Error ? err.message : String(err),
    });
    return fail("internal_error", "Não foi possível carregar as perguntas.", 500, { requestId });
  }
}
