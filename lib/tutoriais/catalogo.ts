/**
 * As aulas narradas e quem vê cada uma. Os três logins são os de
 * `lib/auth/niveis.ts`; cada um vê as próprias aulas e as de quem está abaixo:
 *
 *   administrador → tudo    dono → dono e atendente    atendente → só atendente
 *
 * Para incluir uma aula: roteiro em `aulas/`, fotos com
 * `curso/capturar-tutoriais.ts`, a narração gravada (opcional) e uma linha em
 * `AULAS`. Sem gravação, a aula usa a voz do navegador.
 */
import { ehAdministradorDaPlataforma } from "@/lib/auth/niveis";
import { roleAtLeast, type AuthUser, type Role } from "@/lib/auth/types";

import assumir from "./aulas/assumir-e-responder.json";
import medidasDeAssumir from "./aulas/assumir-e-responder.medidas.json";
import vozesDeAssumir from "./aulas/assumir-e-responder.vozes.json";
import contato from "./aulas/achar-e-cadastrar-contato.json";
import medidasDeContato from "./aulas/achar-e-cadastrar-contato.medidas.json";
import vozesDeContato from "./aulas/achar-e-cadastrar-contato.vozes.json";
import achar from "./aulas/achar-uma-conversa.json";
import medidasDeAchar from "./aulas/achar-uma-conversa.medidas.json";
import vozesDeAchar from "./aulas/achar-uma-conversa.vozes.json";
import ficha from "./aulas/ficha-do-cliente.json";
import medidasDeFicha from "./aulas/ficha-do-cliente.medidas.json";
import vozesDeFicha from "./aulas/ficha-do-cliente.vozes.json";
import marcar from "./aulas/marcar-um-horario.json";
import medidasDeMarcar from "./aulas/marcar-um-horario.medidas.json";
import vozesDeMarcar from "./aulas/marcar-um-horario.vozes.json";
import encerrar from "./aulas/passar-e-encerrar.json";
import medidasDeEncerrar from "./aulas/passar-e-encerrar.medidas.json";
import vozesDeEncerrar from "./aulas/passar-e-encerrar.vozes.json";
import recado from "./aulas/recado-para-a-equipe.json";
import medidasDeRecado from "./aulas/recado-para-a-equipe.medidas.json";
import vozesDeRecado from "./aulas/recado-para-a-equipe.vozes.json";
import remarcar from "./aulas/remarcar-e-cancelar.json";
import medidasDeRemarcar from "./aulas/remarcar-e-cancelar.medidas.json";
import vozesDeRemarcar from "./aulas/remarcar-e-cancelar.vozes.json";
import tarefas from "./aulas/suas-tarefas.json";
import medidasDeTarefas from "./aulas/suas-tarefas.medidas.json";
import vozesDeTarefas from "./aulas/suas-tarefas.vozes.json";
import conectar from "./aulas/conectar-o-whatsapp.json";
import medidasDeConectar from "./aulas/conectar-o-whatsapp.medidas.json";
import cadastrar from "./aulas/cadastrar-a-atendente.json";
import medidasDeCadastrar from "./aulas/cadastrar-a-atendente.medidas.json";
import horario from "./aulas/horario-da-equipe.json";
import medidasDeHorario from "./aulas/horario-da-equipe.medidas.json";
import receber from "./aulas/quem-recebe-o-cliente.json";
import medidasDeReceber from "./aulas/quem-recebe-o-cliente.medidas.json";
import servicos from "./aulas/servicos-da-agenda.json";
import medidasDeServicos from "./aulas/servicos-da-agenda.medidas.json";
import respostas from "./aulas/respostas-prontas.json";
import medidasDeRespostas from "./aulas/respostas-prontas.medidas.json";
import negocios from "./aulas/acompanhar-os-negocios.json";
import medidasDeNegocios from "./aulas/acompanhar-os-negocios.medidas.json";
import ensinar from "./aulas/ensinar-a-ia.json";
import medidasDeEnsinar from "./aulas/ensinar-a-ia.medidas.json";
import campanha from "./aulas/campanha-de-mensagens.json";
import medidasDeCampanha from "./aulas/campanha-de-mensagens.medidas.json";
import numeros from "./aulas/numeros-da-empresa.json";
import medidasDeNumeros from "./aulas/numeros-da-empresa.medidas.json";
import type { Caixa, Tamanho } from "./camera";
import { Medidas, Roteiro, Vozes } from "./roteiro";
import { tempoDeLeitura } from "./narracao";

export type Trilha = Roteiro["trilha"];

/** O que o tocador recebe: só o que a tela usa, sem os seletores da captura. */
export type Aula = {
  id: string;
  trilha: Trilha;
  titulo: string;
  resumo: string;
  fim: string;
  /** `audio` é a gravação daquele texto; ausente, lê a voz do navegador. */
  audioDoFim?: string | undefined;
  abrir: { href: string; rotulo: string };
  foto: Tamanho;
  minutos: number;
  passos: Array<{
    id: string;
    foto: string;
    falas: Array<{ texto: string; foco: Caixa | null; audio?: string | undefined }>;
    clique: { caixa: Caixa; pedido: string; audio?: string | undefined } | null;
  }>;
};

export function montarAula(roteiroCru: unknown, medidasCruas: unknown, vozesCruas?: unknown): Aula {
  const r = Roteiro.parse(roteiroCru);
  const m = Medidas.parse(medidasCruas);
  const vozes = vozesCruas === undefined ? null : Vozes.parse(vozesCruas).arquivos;
  // Tudo gravado ou nada: duas vozes na mesma aula soam como defeito.
  const gravado = (texto: string) => {
    if (!vozes) return undefined;
    if (!vozes[texto]) throw new Error(`aula ${r.id}: grave a voz de "${texto}"`);
    return `/tutoriais/${r.id}/voz/${vozes[texto]}`;
  };
  const passos = r.passos.map((p) => {
    const medida = m.passos[p.id];
    const medidaCompleta =
      medida &&
      medida.falas.length === p.falas.length &&
      p.falas.every((f, i) => (f.foco !== undefined) === (medida.falas[i] !== null)) &&
      (p.clicar !== undefined) === (medida.clicar !== null);
    if (!medidaCompleta) throw new Error(`aula ${r.id}: refaça as fotos, o passo ${p.id} mudou`);
    return {
      id: p.id,
      foto: `/tutoriais/${r.id}/${p.id}.jpg`,
      falas: p.falas.map((f, i) => ({ texto: f.texto, foco: medida.falas[i] ?? null, audio: gravado(f.texto) })),
      clique:
        medida.clicar && p.pedido
          ? { caixa: medida.clicar, pedido: p.pedido, audio: gravado(p.pedido) }
          : null,
    };
  });
  const lidos = passos.flatMap((p) => [...p.falas.map((f) => f.texto), p.clique?.pedido ?? ""]);
  return {
    id: r.id,
    trilha: r.trilha,
    titulo: r.titulo,
    resumo: r.resumo,
    fim: r.fim,
    audioDoFim: gravado(r.fim),
    abrir: r.abrir,
    foto: { w: m.largura, h: m.altura },
    minutos: Math.max(
      1,
      Math.round(lidos.filter(Boolean).reduce((s, t) => s + tempoDeLeitura(t), 0) / 60_000),
    ),
    passos,
  };
}

export const AULAS: readonly Aula[] = [
  montarAula(conectar, medidasDeConectar),
  montarAula(cadastrar, medidasDeCadastrar),
  montarAula(horario, medidasDeHorario),
  montarAula(receber, medidasDeReceber),
  montarAula(servicos, medidasDeServicos),
  montarAula(respostas, medidasDeRespostas),
  montarAula(negocios, medidasDeNegocios),
  montarAula(ensinar, medidasDeEnsinar),
  montarAula(campanha, medidasDeCampanha),
  montarAula(numeros, medidasDeNumeros),
  montarAula(assumir, medidasDeAssumir, vozesDeAssumir),
  montarAula(achar, medidasDeAchar, vozesDeAchar),
  montarAula(ficha, medidasDeFicha, vozesDeFicha),
  montarAula(recado, medidasDeRecado, vozesDeRecado),
  montarAula(encerrar, medidasDeEncerrar, vozesDeEncerrar),
  montarAula(contato, medidasDeContato, vozesDeContato),
  montarAula(marcar, medidasDeMarcar, vozesDeMarcar),
  montarAula(remarcar, medidasDeRemarcar, vozesDeRemarcar),
  montarAula(tarefas, medidasDeTarefas, vozesDeTarefas),
];

const ALCANCE: Record<Trilha, readonly Trilha[]> = {
  administrador: ["administrador", "dono", "atendente"],
  dono: ["dono", "atendente"],
  atendente: ["atendente"],
};

/** De quem são as aulas que esta pessoa vê, a própria primeiro. */
export function trilhasDe(user: AuthUser, papel: Role | null): readonly Trilha[] {
  if (ehAdministradorDaPlataforma(user)) return ALCANCE.administrador;
  return papel && roleAtLeast(papel, "manager") ? ALCANCE.dono : ALCANCE.atendente;
}

/** As trilhas com aula pronta. Trilha vazia não aparece: a tela não promete o que não tem. */
export function guiasDe(
  trilhas: readonly Trilha[],
  aulas: readonly Aula[] = AULAS,
): Array<{ trilha: Trilha; aulas: Aula[] }> {
  return trilhas
    .map((trilha) => ({ trilha, aulas: aulas.filter((a) => a.trilha === trilha) }))
    .filter((g) => g.aulas.length > 0);
}

export function aulaPara(trilhas: readonly Trilha[], id: string): Aula | null {
  return AULAS.find((a) => a.id === id && trilhas.includes(a.trilha)) ?? null;
}
