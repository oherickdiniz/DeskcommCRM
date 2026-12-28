/**
 * PATCH /api/v1/admin/cobranca/taxa-do-cartao — a única escritora de
 * `COBRANCA_TAXA_CARTAO_PERCENTUAL`: quanto o cartão custa a mais que o Pix no
 * Mercado Pago. Vale na próxima vez que alguém abrir a página de pagamento.
 */
import { randomUUID } from "node:crypto";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import {
  falhaDaEscritaDePlatformAdmin,
  requirePlatformAdminEscrita,
  type PlatformAdminContext,
} from "@/lib/auth/requirePlatformAdmin";
import { percentualDaTaxaDoCartao } from "@/lib/cobranca/configuracao";
import { taxaDoCartaoValida } from "@/lib/cobranca/taxa-do-cartao";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { gravarPelaTela } from "@/lib/instalacao/config";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const corpoSchema = z.strictObject({ percentual: z.number().refine((n) => taxaDoCartaoValida(n) !== null) });

export async function PATCH(req: NextRequest) {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  let ctx: PlatformAdminContext;
  try {
    ctx = await requirePlatformAdminEscrita();
  } catch (err) {
    return falhaDaEscritaDePlatformAdmin(err, requestId);
  }
  if (!(await moduloLigado(createAdminClient(), "cobranca"))) return fail("not_found", "Not found", 404, { requestId });
  const corpo = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!corpo.success) {
    return fail("validation_failed", "A taxa vai de 0 a 30%, com até duas casas.", 422, { requestId, details: corpo.error.flatten() });
  }
  const para = corpo.data.percentual;
  const de = await percentualDaTaxaDoCartao();
  const gravado = await gravarPelaTela("COBRANCA_TAXA_CARTAO_PERCENTUAL", String(para), { ehSegredo: false, ator: ctx.user.id });
  if (!gravado.ok) return fail("internal_error", "Não foi possível salvar a taxa.", 500, { requestId });
  void audit({
    action: "cobranca.taxa_do_cartao_salva",
    actorUserId: ctx.user.id,
    actingAsPlatformAdmin: true,
    bypassedRls: true,
    resourceType: "platform_config",
    requestId,
    metadata: { de, para },
  });
  return ok({ percentual: para }, { requestId });
}
