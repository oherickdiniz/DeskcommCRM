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
import instalar from "./aulas/instalar-o-aplicativo.json";
import medidasDeInstalar from "./aulas/instalar-o-aplicativo.medidas.json";
import importar from "./aulas/importar-contatos.json";
import medidasDeImportar from "./aulas/importar-contatos.medidas.json";
import etiquetas from "./aulas/separar-por-etiquetas.json";
import medidasDeEtiquetas from "./aulas/separar-por-etiquetas.medidas.json";
import disparo from "./aulas/disparo-para-uma-lista.json";
import medidasDeDisparo from "./aulas/disparo-para-uma-lista.medidas.json";
import proteger from "./aulas/proteger-o-numero.json";
import medidasDeProteger from "./aulas/proteger-o-numero.medidas.json";
import acompanhar from "./aulas/acompanhar-o-disparo.json";
import medidasDeAcompanhar from "./aulas/acompanhar-o-disparo.medidas.json";
import agente from "./aulas/ajustar-o-agente.json";
import medidasDeAgente from "./aulas/ajustar-o-agente.medidas.json";
import retomar from "./aulas/retomar-quem-sumiu.json";
import medidasDeRetomar from "./aulas/retomar-quem-sumiu.medidas.json";
import casos from "./aulas/responder-a-ia.json";
import medidasDeCasos from "./aulas/responder-a-ia.medidas.json";
import gasto from "./aulas/gasto-da-ia.json";
import medidasDeGasto from "./aulas/gasto-da-ia.medidas.json";
import etapas from "./aulas/etapas-do-funil.json";
import medidasDeEtapas from "./aulas/etapas-do-funil.medidas.json";
import produtos from "./aulas/produtos-e-precos.json";
import medidasDeProdutos from "./aulas/produtos-e-precos.medidas.json";
import automacao from "./aulas/criar-automacao.json";
import medidasDeAutomacao from "./aulas/criar-automacao.medidas.json";
import esquecidos from "./aulas/clientes-esquecidos.json";
import medidasDeEsquecidos from "./aulas/clientes-esquecidos.medidas.json";
import dia from "./aulas/o-dia-da-empresa.json";
import medidasDeDia from "./aulas/o-dia-da-empresa.medidas.json";
import vendas from "./aulas/vendas-e-meta.json";
import medidasDeVendas from "./aulas/vendas-e-meta.medidas.json";
import avisos from "./aulas/avisos-da-agenda.json";
import medidasDeAvisos from "./aulas/avisos-da-agenda.medidas.json";
import marca from "./aulas/marca-da-empresa.json";
import medidasDeMarca from "./aulas/marca-da-empresa.medidas.json";
import seguranca from "./aulas/seguranca-da-conta.json";
import medidasDeSeguranca from "./aulas/seguranca-da-conta.medidas.json";
import apagar from "./aulas/apagar-dados-do-cliente.json";
import medidasDeApagar from "./aulas/apagar-dados-do-cliente.medidas.json";
import type { Caixa, Tamanho } from "./camera";
import { Medidas, Roteiro, Vozes } from "./roteiro";
import { tempoDeLeitura } from "./narracao";

export type Trilha = Roteiro["trilha"];

/** O que o tocador recebe: só o que a tela usa, sem os seletores da captura. */
export type Aula = {
  id: string;
  trilha: Trilha;
  /** Aparece em todo guia. Quem fotografa é o login da `trilha`. */
  paraTodos?: true | undefined;
  titulo: string;
  resumo: string;
  fim: string;
  /** `audio` é a gravação daquele texto; ausente, lê a voz do navegador. */
  audioDoFim?: string | undefined;
  abrir: { href: string; rotulo: string };
  /** As telas em que a aula é oferecida: a que ela abre e as que ela percorre. */
  telas: string[];
  foto: Tamanho;
  minutos: number;
  passos: Array<{
    id: string;
    foto: string;
    falas: Array<{ texto: string; foco: Caixa | null; audio?: string | undefined }>;
    clique: { caixa: Caixa; pedido: string; audio?: string | undefined } | null;
  }>;
};

const caminho = (rota: string) => rota.split("?")[0]!;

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
    paraTodos: r.paraTodos,
    titulo: r.titulo,
    resumo: r.resumo,
    fim: r.fim,
    audioDoFim: gravado(r.fim),
    abrir: r.abrir,
    telas: [...new Set([r.abrir.href, ...r.passos.flatMap((p) => p.rota ?? [])].map(caminho))],
    foto: { w: m.largura, h: m.altura },
    minutos: Math.max(
      1,
      Math.round(lidos.filter(Boolean).reduce((s, t) => s + tempoDeLeitura(t), 0) / 60_000),
    ),
    passos,
  };
}

export const AULAS: readonly Aula[] = [
  montarAula(instalar, medidasDeInstalar),
  montarAula(conectar, medidasDeConectar),
  montarAula(proteger, medidasDeProteger),
  montarAula(cadastrar, medidasDeCadastrar),
  montarAula(horario, medidasDeHorario),
  montarAula(receber, medidasDeReceber),
  montarAula(servicos, medidasDeServicos),
  montarAula(avisos, medidasDeAvisos),
  montarAula(respostas, medidasDeRespostas),
  montarAula(importar, medidasDeImportar),
  montarAula(etiquetas, medidasDeEtiquetas),
  montarAula(disparo, medidasDeDisparo),
  montarAula(campanha, medidasDeCampanha),
  montarAula(acompanhar, medidasDeAcompanhar),
  montarAula(negocios, medidasDeNegocios),
  montarAula(etapas, medidasDeEtapas),
  montarAula(esquecidos, medidasDeEsquecidos),
  montarAula(produtos, medidasDeProdutos),
  montarAula(ensinar, medidasDeEnsinar),
  montarAula(agente, medidasDeAgente),
  montarAula(casos, medidasDeCasos),
  montarAula(retomar, medidasDeRetomar),
  montarAula(gasto, medidasDeGasto),
  montarAula(automacao, medidasDeAutomacao),
  montarAula(numeros, medidasDeNumeros),
  montarAula(vendas, medidasDeVendas),
  montarAula(dia, medidasDeDia),
  montarAula(marca, medidasDeMarca),
  montarAula(seguranca, medidasDeSeguranca),
  montarAula(apagar, medidasDeApagar),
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
    .filter((trilha) => aulas.some((a) => a.trilha === trilha))
    .map((trilha) => ({ trilha, aulas: aulas.filter((a) => a.paraTodos || a.trilha === trilha) }));
}

export function aulaPara(trilhas: readonly Trilha[], id: string): Aula | null {
  return AULAS.find((a) => a.id === id && (a.paraTodos || trilhas.includes(a.trilha))) ?? null;
}

export type TutoriaisPorTela = Readonly<Record<string, ReadonlyArray<{ id: string; titulo: string }>>>;

/** O que o botão Tutorial de cada tela oferece a esta pessoa. */
export function tutoriaisPorTela(
  trilhas: readonly Trilha[],
  aulas: readonly Aula[] = AULAS,
): TutoriaisPorTela {
  const telas: Record<string, Array<{ id: string; titulo: string }>> = {};
  const incluir = (tela: string, a: Aula) =>
    (telas[tela] ??= []).push({ id: a.id, titulo: a.titulo });
  const minhas = aulas.filter((a) => a.paraTodos || trilhas.includes(a.trilha));
  // Primeiro as aulas sobre a própria tela; depois as que só passam por ela.
  for (const a of minhas) incluir(caminho(a.abrir.href), a);
  for (const a of minhas)
    for (const tela of a.telas) if (tela !== caminho(a.abrir.href)) incluir(tela, a);
  return telas;
}
