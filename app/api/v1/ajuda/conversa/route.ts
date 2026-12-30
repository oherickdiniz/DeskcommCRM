/**
 * POST /api/v1/ajuda/conversa: o chat da tela Ajuda.
 *
 * Responde "como eu faço isto?" com os guias do próprio CRM que a pessoa pode
 * usar (`lib/ajuda/chat`). Não lê contato, conversa nem negócio, e não executa
 * nada. A conversa não é guardada; só a pergunta que ficou SEM resposta é, sem
 * o nome de quem perguntou, para o administrador saber que guia falta.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { alcanceDe } from "@/lib/ajuda/chat/alcance";
import { guardarSemResposta } from "@/lib/ajuda/chat/perguntas";
import { responderDuvida } from "@/lib/ajuda/chat/responder";
import { lerCorpoComTeto } from "@/lib/api/corpo-com-teto";
import { ok } from "@/lib/api/wrappers";
import { tratarErroDoModelo } from "@/lib/assistente-gerencial/erro-modelo";
import { falhaDoAssistente } from "@/lib/assistente-gerencial/falha";
import { mensagensDoAssistenteSchema } from "@/lib/assistente-gerencial/mensagens";
import { requireRole } from "@/lib/auth/require-role";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { modulosLigados } from "@/lib/instalacao/modulos";
import { capacidadesDaOrganizacao } from "@/lib/organizacao/capacidades";
import { createAdminClient } from "@/lib/supabase/admin";

const entrada = z.strictObject({ mensagens: mensagensDoAssistenteSchema });

/** Cada pergunta gasta IA da empresa. Folgado para quem está aprendendo, curto para abuso. */
const POR_MINUTO = 6;
const POR_DIA = 40;

export async function POST(req: Request) {
  const requestId = randomUUID();
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const auth = await requireRole("viewer", { requestId });
  if (!auth.ok) return auth.response;
  const { user, org } = auth;
  const idioma = user.idioma;
  const fail = falhaDoAssistente(idioma);

  const corpo = await lerCorpoComTeto(req, 120_000, { requestId, idioma });
  if (!corpo.ok) return corpo.response;
  const parsed = entrada.safeParse(await corpo.corpo.json().catch(() => null));
  const pergunta = parsed.success ? parsed.data.mensagens.at(-1) : undefined;
  if (!parsed.success || pergunta?.role !== "user")
    return fail("validation_failed", "Dados inválidos.", 422, { requestId });

  const quem = `${org.orgId}:${user.id}`;
  if (!(await checkRateLimit(`ajuda:min:${quem}`, POR_MINUTO, 60)).allowed)
    return fail("rate_limited", "Muitas solicitações. Tente novamente em instantes.", 429, {
      requestId,
    });
  if (!(await checkRateLimit(`ajuda:dia:${quem}`, POR_DIA, 86_400)).allowed)
    return fail(
      "rate_limited",
      "Você chegou ao limite de perguntas de hoje. Os tutoriais continuam disponíveis.",
      429,
      { requestId },
    );

  try {
    const admin = createAdminClient();
    const [modulos, capacidades] = await Promise.all([
      modulosLigados(admin, org.orgId),
      capacidadesDaOrganizacao(admin, org.orgId),
    ]);
    const alcance = alcanceDe({
      user,
      papel: org.role,
      interfaceDaOrganizacao: org.interface_settings,
      modulos,
      capacidades,
    });
    const resposta = await responderDuvida({
      organizationId: org.orgId,
      alcance,
      falas: parsed.data.mensagens,
      idioma: idioma ?? null,
    });
    if (!resposta.resposta)
      return fail("ai_empty_response", "A IA não respondeu.", 502, { requestId });
    if (resposta.sem_resposta)
      await guardarSemResposta(admin, {
        organizationId: org.orgId,
        nivel: alcance.nivel,
        pergunta: pergunta.content,
      });
    return ok(resposta, { requestId });
  } catch (erro) {
    return tratarErroDoModelo(erro, { requestId, ...(idioma ? { idioma } : {}) });
  }
}
