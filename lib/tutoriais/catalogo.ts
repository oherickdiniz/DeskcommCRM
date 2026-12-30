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
import vozesDeConectar from "./aulas/conectar-o-whatsapp.vozes.json";
import cadastrar from "./aulas/cadastrar-a-atendente.json";
import medidasDeCadastrar from "./aulas/cadastrar-a-atendente.medidas.json";
import vozesDeCadastrar from "./aulas/cadastrar-a-atendente.vozes.json";
import horario from "./aulas/horario-da-equipe.json";
import medidasDeHorario from "./aulas/horario-da-equipe.medidas.json";
import vozesDeHorario from "./aulas/horario-da-equipe.vozes.json";
import receber from "./aulas/quem-recebe-o-cliente.json";
import medidasDeReceber from "./aulas/quem-recebe-o-cliente.medidas.json";
import vozesDeReceber from "./aulas/quem-recebe-o-cliente.vozes.json";
import servicos from "./aulas/servicos-da-agenda.json";
import medidasDeServicos from "./aulas/servicos-da-agenda.medidas.json";
import vozesDeServicos from "./aulas/servicos-da-agenda.vozes.json";
import respostas from "./aulas/respostas-prontas.json";
import medidasDeRespostas from "./aulas/respostas-prontas.medidas.json";
import vozesDeRespostas from "./aulas/respostas-prontas.vozes.json";
import negocios from "./aulas/acompanhar-os-negocios.json";
import medidasDeNegocios from "./aulas/acompanhar-os-negocios.medidas.json";
import vozesDeNegocios from "./aulas/acompanhar-os-negocios.vozes.json";
import ensinar from "./aulas/ensinar-a-ia.json";
import medidasDeEnsinar from "./aulas/ensinar-a-ia.medidas.json";
import vozesDeEnsinar from "./aulas/ensinar-a-ia.vozes.json";
import campanha from "./aulas/campanha-de-mensagens.json";
import medidasDeCampanha from "./aulas/campanha-de-mensagens.medidas.json";
import vozesDeCampanha from "./aulas/campanha-de-mensagens.vozes.json";
import campos from "./aulas/campanha-campo-por-campo.json";
import medidasDeCampos from "./aulas/campanha-campo-por-campo.medidas.json";
import vozesDeCampos from "./aulas/campanha-campo-por-campo.vozes.json";
import numeros from "./aulas/numeros-da-empresa.json";
import medidasDeNumeros from "./aulas/numeros-da-empresa.medidas.json";
import vozesDeNumeros from "./aulas/numeros-da-empresa.vozes.json";
import instalar from "./aulas/instalar-o-aplicativo.json";
import medidasDeInstalar from "./aulas/instalar-o-aplicativo.medidas.json";
import vozesDeInstalar from "./aulas/instalar-o-aplicativo.vozes.json";
import importar from "./aulas/importar-contatos.json";
import medidasDeImportar from "./aulas/importar-contatos.medidas.json";
import vozesDeImportar from "./aulas/importar-contatos.vozes.json";
import etiquetas from "./aulas/separar-por-etiquetas.json";
import medidasDeEtiquetas from "./aulas/separar-por-etiquetas.medidas.json";
import vozesDeEtiquetas from "./aulas/separar-por-etiquetas.vozes.json";
import disparo from "./aulas/disparo-para-uma-lista.json";
import medidasDeDisparo from "./aulas/disparo-para-uma-lista.medidas.json";
import vozesDeDisparo from "./aulas/disparo-para-uma-lista.vozes.json";
import proteger from "./aulas/proteger-o-numero.json";
import medidasDeProteger from "./aulas/proteger-o-numero.medidas.json";
import vozesDeProteger from "./aulas/proteger-o-numero.vozes.json";
import acompanhar from "./aulas/acompanhar-o-disparo.json";
import medidasDeAcompanhar from "./aulas/acompanhar-o-disparo.medidas.json";
import vozesDeAcompanhar from "./aulas/acompanhar-o-disparo.vozes.json";
import agente from "./aulas/ajustar-o-agente.json";
import medidasDeAgente from "./aulas/ajustar-o-agente.medidas.json";
import vozesDeAgente from "./aulas/ajustar-o-agente.vozes.json";
import retomar from "./aulas/retomar-quem-sumiu.json";
import medidasDeRetomar from "./aulas/retomar-quem-sumiu.medidas.json";
import vozesDeRetomar from "./aulas/retomar-quem-sumiu.vozes.json";
import casos from "./aulas/responder-a-ia.json";
import medidasDeCasos from "./aulas/responder-a-ia.medidas.json";
import vozesDeCasos from "./aulas/responder-a-ia.vozes.json";
import gasto from "./aulas/gasto-da-ia.json";
import medidasDeGasto from "./aulas/gasto-da-ia.medidas.json";
import vozesDeGasto from "./aulas/gasto-da-ia.vozes.json";
import etapas from "./aulas/etapas-do-funil.json";
import medidasDeEtapas from "./aulas/etapas-do-funil.medidas.json";
import vozesDeEtapas from "./aulas/etapas-do-funil.vozes.json";
import produtos from "./aulas/produtos-e-precos.json";
import medidasDeProdutos from "./aulas/produtos-e-precos.medidas.json";
import vozesDeProdutos from "./aulas/produtos-e-precos.vozes.json";
import automacao from "./aulas/criar-automacao.json";
import medidasDeAutomacao from "./aulas/criar-automacao.medidas.json";
import vozesDeAutomacao from "./aulas/criar-automacao.vozes.json";
import esquecidos from "./aulas/clientes-esquecidos.json";
import medidasDeEsquecidos from "./aulas/clientes-esquecidos.medidas.json";
import vozesDeEsquecidos from "./aulas/clientes-esquecidos.vozes.json";
import dia from "./aulas/o-dia-da-empresa.json";
import medidasDeDia from "./aulas/o-dia-da-empresa.medidas.json";
import vozesDeDia from "./aulas/o-dia-da-empresa.vozes.json";
import vendas from "./aulas/vendas-e-meta.json";
import medidasDeVendas from "./aulas/vendas-e-meta.medidas.json";
import vozesDeVendas from "./aulas/vendas-e-meta.vozes.json";
import avisos from "./aulas/avisos-da-agenda.json";
import medidasDeAvisos from "./aulas/avisos-da-agenda.medidas.json";
import vozesDeAvisos from "./aulas/avisos-da-agenda.vozes.json";
import marca from "./aulas/marca-da-empresa.json";
import medidasDeMarca from "./aulas/marca-da-empresa.medidas.json";
import vozesDeMarca from "./aulas/marca-da-empresa.vozes.json";
import seguranca from "./aulas/seguranca-da-conta.json";
import medidasDeSeguranca from "./aulas/seguranca-da-conta.medidas.json";
import vozesDeSeguranca from "./aulas/seguranca-da-conta.vozes.json";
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
  montarAula(instalar, medidasDeInstalar, vozesDeInstalar),
  montarAula(conectar, medidasDeConectar, vozesDeConectar),
  montarAula(proteger, medidasDeProteger, vozesDeProteger),
  montarAula(cadastrar, medidasDeCadastrar, vozesDeCadastrar),
  montarAula(horario, medidasDeHorario, vozesDeHorario),
  montarAula(receber, medidasDeReceber, vozesDeReceber),
  montarAula(servicos, medidasDeServicos, vozesDeServicos),
  montarAula(avisos, medidasDeAvisos, vozesDeAvisos),
  montarAula(respostas, medidasDeRespostas, vozesDeRespostas),
  montarAula(importar, medidasDeImportar, vozesDeImportar),
  montarAula(etiquetas, medidasDeEtiquetas, vozesDeEtiquetas),
  montarAula(disparo, medidasDeDisparo, vozesDeDisparo),
  montarAula(campanha, medidasDeCampanha, vozesDeCampanha),
  montarAula(campos, medidasDeCampos, vozesDeCampos),
  montarAula(acompanhar, medidasDeAcompanhar, vozesDeAcompanhar),
  montarAula(negocios, medidasDeNegocios, vozesDeNegocios),
  montarAula(etapas, medidasDeEtapas, vozesDeEtapas),
  montarAula(esquecidos, medidasDeEsquecidos, vozesDeEsquecidos),
  montarAula(produtos, medidasDeProdutos, vozesDeProdutos),
  montarAula(ensinar, medidasDeEnsinar, vozesDeEnsinar),
  montarAula(agente, medidasDeAgente, vozesDeAgente),
  montarAula(casos, medidasDeCasos, vozesDeCasos),
  montarAula(retomar, medidasDeRetomar, vozesDeRetomar),
  montarAula(gasto, medidasDeGasto, vozesDeGasto),
  montarAula(automacao, medidasDeAutomacao, vozesDeAutomacao),
  montarAula(numeros, medidasDeNumeros, vozesDeNumeros),
  montarAula(vendas, medidasDeVendas, vozesDeVendas),
  montarAula(dia, medidasDeDia, vozesDeDia),
  montarAula(marca, medidasDeMarca, vozesDeMarca),
  montarAula(seguranca, medidasDeSeguranca, vozesDeSeguranca),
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
