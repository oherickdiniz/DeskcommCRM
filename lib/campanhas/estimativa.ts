/**
 * QUANTO TEMPO A CAMPANHA LEVA — a conta que a tela mostra ANTES do envio.
 *
 * Não decide nada: quem manda é a rodada (`rodada.ts`). Aqui se repete, num laço de
 * minutos, o que ela faria com o ritmo escolhido e com as regras do número, duas vezes:
 * sempre no menor tempo do sorteio e sempre no maior. O que sai é uma FAIXA.
 *
 * O que ela não sabe, e a tela avisa: o que mais o número já mandou ou vai mandar por fora
 * desta campanha (gasta o mesmo limite do dia) e quem ficar de fora no caminho.
 *
 * O relógio é o do número PRINCIPAL, como na rodada, contado em minutos desde a meia-noite
 * do dia do começo. A janela é lida uma vez, para uma semana, e se repete: num fuso com
 * horário de verão, a estimativa que atravessa a virada erra uma hora.
 */
import type { PacingKnobs } from "@/lib/agent-engine/pacing/defaults";
import { dayStartInTz, janelaDeEnvioAberta, warmupCapFor } from "@/lib/agent-engine/pacing/engine";

import { RAJADA } from "./rajada";

const HORA = 60;
const DIA = 24 * HORA;
/** Depois disto a resposta útil é "mais de um ano", e não uma data. */
const HORIZONTE_EM_DIAS = 366;

export interface NumeroDaEstimativa {
  knobs: PacingKnobs;
  idadeEmDias: number;
  limiteDiario: number | null;
  /** Número por QR: só nele valem o aquecimento, o limite do dia e o espaçamento. */
  riscoDeBanimento: boolean;
}

export interface PedidoDeEstimativa {
  pessoas: number;
  inicio: Date;
  velocidade: "gradual" | "rapida" | "transmissao";
  ritmo: {
    intervalo_segundos: number | null;
    intervalo_max_segundos: number | null;
    pausa_cada_envios: number | null;
    pausa_min_minutos: number | null;
    pausa_max_minutos: number | null;
    janela_inicio_hora: number | null;
    janela_fim_hora: number | null;
    teto_diario: number | null;
    teto_horario: number | null;
  };
  /** O principal primeiro. */
  numeros: NumeroDaEstimativa[];
  /** Quantas a campanha já mandou: a pausa em lotes conta desde o começo dela. */
  jaEnviadas?: number;
}

/** O que fez a campanha esperar, além do intervalo e da pausa. */
export type Freio = "limite_do_numero" | "teto_diario" | "teto_horario" | "horario";

export interface Simulacao {
  /** Do começo marcado até a última mensagem. */
  minutos: number;
  termino: Date;
  freios: Set<Freio>;
}

export interface Estimativa {
  minima: Simulacao;
  maxima: Simulacao;
}

/** `null` = não termina em um ano (ou a janela nunca abre). */
export function estimarCampanha(pedido: PedidoDeEstimativa): Estimativa | null {
  if (pedido.pessoas <= 0 || pedido.numeros.length === 0) return null;
  const minima = simular(pedido, false);
  const maxima = simular(pedido, true);
  return minima && maxima ? { minima, maxima } : null;
}

/**
 * De quantos em quantos minutos a rodada consegue mandar, com uma espera de `segundos`.
 * A rodada passa uma vez por minuto. No pior caso, uma espera de minuto cheio perde a
 * rodada exata por milissegundos e sai na seguinte.
 */
function emRodadas(segundos: number, pior: boolean): number {
  return Math.max(1, pior ? Math.floor(segundos / 60) + 1 : Math.ceil(segundos / 60));
}

/** Quantas mensagens saem em cada rodada. */
function porRodada(velocidade: PedidoDeEstimativa["velocidade"], pior: boolean): number {
  if (velocidade === "gradual") return 1;
  // O provedor recebe a lista inteira de uma vez.
  if (velocidade === "transmissao") return Number.POSITIVE_INFINITY;
  // No pior caso cada envio leva um segundo, com `concorrencia` deles em voo.
  return Math.floor(
    pior
      ? (RAJADA.prazoMs / 1000) * RAJADA.concorrencia
      : RAJADA.prazoMs / RAJADA.intervaloEntreIniciosMs,
  );
}

function simular(pedido: PedidoDeEstimativa, pior: boolean): Simulacao | null {
  const { ritmo, inicio, pessoas } = pedido;
  const gradual = pedido.velocidade === "gradual";
  const numeros = pedido.numeros.map((n) => ({ ...n, hoje: 0 }));
  const fuso = numeros[0]!.knobs.timezone;
  const meiaNoite = dayStartInTz(inicio, fuso).getTime();
  // A primeira rodada é a do minuto seguinte, e é dela que a duração conta.
  const comeco = Math.max(0, Math.ceil((inicio.getTime() - meiaNoite) / 60_000));

  // As 168 horas da semana em que cada número pode falar.
  const abertas = numeros.map((n) =>
    Array.from({ length: 7 * 24 }, (_, h) => {
      const { janela_inicio_hora: de, janela_fim_hora: ate } = ritmo;
      const horaDoDia = h % 24;
      if (de !== null && ate !== null && (horaDoDia < de || horaDoDia >= ate)) return false;
      return janelaDeEnvioAberta(new Date(meiaNoite + h * 3_600_000), n.knobs);
    }),
  );

  const intervalo = pior
    ? (ritmo.intervalo_max_segundos ?? ritmo.intervalo_segundos)
    : ritmo.intervalo_segundos;
  const pausa = pior
    ? (ritmo.pausa_max_minutos ?? ritmo.pausa_min_minutos)
    : ritmo.pausa_min_minutos;
  // O espaçamento do próprio número: com vários, o rodízio usa o que estiver livre.
  const doNumero = numeros.map((n) =>
    n.riscoDeBanimento ? n.knobs.throttleMs + (pior ? n.knobs.jitterMaxMs : 0) : 0,
  );
  const espacamento = Math.min(...doNumero) / 1000;
  const passo = gradual
    ? Math.max(
        espacamento > 0 ? Math.ceil(espacamento / 60) : 1,
        intervalo === null ? 1 : emRodadas(intervalo, pior),
      )
    : 1;
  const passoDaPausa = gradual && pausa !== null ? emRodadas(pausa * 60, pior) : 0;
  const lote = porRodada(pedido.velocidade, pior);

  const freios = new Set<Freio>();
  // Conta o que PAROU o envio, e não o que veio depois: quem bate o limite do dia às 10h
  // não está esperando a janela, embora ela feche às 22h com ele parado.
  let parado = false;
  const parar = (freio: Freio) => {
    if (!parado) freios.add(freio);
    parado = true;
  };
  /** `[minuto, quantas]` das rodadas da última hora. */
  let ultimaHora: Array<[number, number]> = [];
  let enviadas = 0;
  let enviadasHoje = 0;
  let dia = 0;
  let agora = comeco;

  while (enviadas < pessoas) {
    const diaDeAgora = Math.floor(agora / DIA);
    if (diaDeAgora > HORIZONTE_EM_DIAS) return null;
    if (diaDeAgora !== dia) {
      dia = diaDeAgora;
      enviadasHoje = 0;
      for (const n of numeros) n.hoje = 0;
    }

    if (ritmo.teto_diario !== null && enviadasHoje >= ritmo.teto_diario) {
      parar("teto_diario");
      agora = (dia + 1) * DIA;
      continue;
    }

    const hora = Math.floor(agora / HORA);
    const naJanela = numeros.filter((_, i) => abertas[i]![hora % abertas[i]!.length]);
    if (naJanela.length === 0) {
      parar("horario");
      agora = (hora + 1) * HORA;
      continue;
    }

    // O rodízio usa quem tem mais folga no dia.
    let escolhido = naJanela[0]!;
    let folga = -1;
    for (const n of naJanela) {
      const resta = limiteDoDia(n, dia) - n.hoje;
      if (resta > folga) {
        escolhido = n;
        folga = resta;
      }
    }
    if (folga <= 0) {
      parar("limite_do_numero");
      agora = (hora + 1) * HORA;
      continue;
    }

    ultimaHora = ultimaHora.filter(([minuto]) => minuto > agora - HORA);
    const naHora = ultimaHora.reduce((soma, [, quantas]) => soma + quantas, 0);
    if (ritmo.teto_horario !== null && naHora >= ritmo.teto_horario) {
      parar("teto_horario");
      agora = ultimaHora[0]![0] + HORA;
      continue;
    }

    const quantas = Math.min(
      lote,
      pessoas - enviadas,
      folga,
      ritmo.teto_diario === null ? Number.POSITIVE_INFINITY : ritmo.teto_diario - enviadasHoje,
      ritmo.teto_horario === null ? Number.POSITIVE_INFINITY : ritmo.teto_horario - naHora,
    );
    parado = false;
    enviadas += quantas;
    enviadasHoje += quantas;
    escolhido.hoje += quantas;
    if (ritmo.teto_horario !== null) ultimaHora.push([agora, quantas]);
    if (enviadas >= pessoas) break;

    const fechouOLote =
      passoDaPausa > 0 &&
      ritmo.pausa_cada_envios !== null &&
      ((pedido.jaEnviadas ?? 0) + enviadas) % ritmo.pausa_cada_envios === 0;
    agora += fechouOLote ? Math.max(passo, passoDaPausa) : passo;
  }

  // O minuto em que a última rodada roda conta inteiro.
  const fim = agora + 1;
  return {
    minutos: fim - comeco,
    termino: new Date(meiaNoite + fim * 60_000),
    freios,
  };
}

/** Quantas mensagens os números da campanha podem mandar hoje, somados. */
export function limiteDeHoje(numeros: NumeroDaEstimativa[]): number {
  return numeros.reduce((soma, n) => soma + limiteDoDia(n, 0), 0);
}

function limiteDoDia(n: NumeroDaEstimativa, dia: number): number {
  if (!n.riscoDeBanimento) return Number.POSITIVE_INFINITY;
  const aquecimento = warmupCapFor(n.idadeEmDias + dia, n.knobs.warmupDailyCaps);
  return Math.min(
    aquecimento ?? Number.POSITIVE_INFINITY,
    n.limiteDiario ?? Number.POSITIVE_INFINITY,
  );
}
