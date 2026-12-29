/**
 * O cenário da segunda leva de aulas do DONO (lib/tutoriais, trilha "dono"):
 * IA, funil, produtos, propostas, automações, avisos e números.
 *
 * Parte de `tutoriais-do-dono` e soma as sementes do curso das outras telas.
 * Fica à parte para as fotos das dez primeiras aulas continuarem iguais.
 */
import type { Contexto } from "../semear-demonstracao";
import { semear as semearAlertas } from "./alertas-da-ia";
import { semear as semearAvisos } from "./aviso-de-agendamento";
import { semear as semearCasos } from "./casos";
import { semear as semearContatos } from "./contatos";
import { semear as semearEtapas } from "./etapas-do-funil";
import { semear as semearFollowUps } from "./follow-ups";
import { semear as semearProdutos } from "./produtos";
import { semear as semearPropostas } from "./propostas-do-crm";
import { semear as semearRadar } from "./radar";
import { semear as semearBase } from "./tutoriais-do-dono";
import { semear as semearUso } from "./uso-e-orcamento";
import { semear as semearWebhooks } from "./webhooks";

export async function semear(c: Contexto) {
  await semearBase(c);
  for (const s of [
    semearFollowUps,
    semearCasos,
    semearAlertas,
    semearUso,
    semearEtapas,
    semearContatos,
    semearProdutos,
    semearPropostas,
    semearWebhooks,
    semearRadar,
    semearAvisos,
  ]) {
    await s(c);
  }
}
