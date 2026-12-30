import { describe, expect, it } from "vitest";

import { PACING_DEFAULTS } from "@/lib/agent-engine/pacing/defaults";

import {
  estimarCampanha,
  limiteDeHoje,
  type NumeroDaEstimativa,
  type PedidoDeEstimativa,
} from "./estimativa";

const SEM_RITMO: PedidoDeEstimativa["ritmo"] = {
  intervalo_segundos: null,
  intervalo_max_segundos: null,
  pausa_cada_envios: null,
  pausa_min_minutos: null,
  pausa_max_minutos: null,
  janela_inicio_hora: null,
  janela_fim_hora: null,
  teto_diario: null,
  teto_horario: null,
};

/** Número por QR com mais de um mês: sem aquecimento, janela padrão 7h às 22h. */
const formado: NumeroDaEstimativa = {
  knobs: PACING_DEFAULTS,
  idadeEmDias: 60,
  limiteDiario: null,
  riscoDeBanimento: true,
};

// Terça-feira, 10h em São Paulo.
const TERCA_10H = new Date("2026-12-29T13:00:00Z");

function estimar(p: Partial<PedidoDeEstimativa>) {
  return estimarCampanha({
    pessoas: 100,
    inicio: TERCA_10H,
    velocidade: "gradual",
    ritmo: SEM_RITMO,
    numeros: [formado],
    ...p,
  })!;
}

describe("quanto tempo a campanha leva", () => {
  it("sem ritmo próprio, sai uma por minuto", () => {
    const e = estimar({});
    expect(e.minima.minutos).toBe(100);
    expect(e.maxima.minutos).toBe(100);
    expect(e.minima.termino.toISOString()).toBe("2026-12-29T14:40:00.000Z");
    expect(e.minima.freios.size).toBe(0);
  });

  it("o intervalo sorteado abre a faixa: 1 a 4 minutos entre uma e outra", () => {
    const e = estimar({
      pessoas: 11,
      ritmo: { ...SEM_RITMO, intervalo_segundos: 60, intervalo_max_segundos: 180 },
    });
    expect(e.minima.minutos).toBe(11);
    expect(e.maxima.minutos).toBe(41);
  });

  it("a pausa em lotes entra entre um lote e outro, e não depois do último", () => {
    const ritmo = {
      ...SEM_RITMO,
      pausa_cada_envios: 15,
      pausa_min_minutos: 15,
      pausa_max_minutos: 20,
    };
    // 28 passos de um minuto, uma pausa e o minuto da última.
    expect(estimar({ pessoas: 30, ritmo }).minima.minutos).toBe(28 + 15 + 1);
    expect(estimar({ pessoas: 30, ritmo }).maxima.minutos).toBe(28 + 21 + 1);
    // Retomada com 10 já enviadas: o lote fecha depois de mais cinco.
    expect(estimar({ pessoas: 6, ritmo, jaEnviadas: 10 }).minima.minutos).toBe(4 + 15 + 1);
  });

  it("fora da janela a campanha espera o dia seguinte", () => {
    const e = estimar({
      pessoas: 600,
      ritmo: { ...SEM_RITMO, janela_inicio_hora: 10, janela_fim_hora: 18 },
    });
    // 480 cabem das 10h às 18h; as outras 120 saem das 10h às 12h de quarta.
    expect(e.minima.termino.toISOString()).toBe("2026-12-30T15:00:00.000Z");
    expect([...e.minima.freios]).toEqual(["horario"]);
  });

  it("agendada para antes da abertura, conta a espera até o número abrir", () => {
    const e = estimar({ pessoas: 1, inicio: new Date("2026-12-29T08:00:00Z") });
    expect(e.minima.minutos).toBe(121);
  });

  it("número novo por QR respeita o aquecimento, que cresce com os dias", () => {
    const e = estimar({ pessoas: 130, numeros: [{ ...formado, idadeEmDias: 0 }] });
    // 20 por dia nos quatro primeiros dias, 50 no quinto.
    expect(e.minima.termino.toISOString().slice(0, 10)).toBe("2027-01-02");
    // Quem segura é o limite do dia: a janela fechar depois não vira outro motivo.
    expect([...e.minima.freios]).toEqual(["limite_do_numero"]);
  });

  it("número oficial não tem aquecimento nem limite do número", () => {
    const e = estimar({
      pessoas: 130,
      numeros: [{ ...formado, idadeEmDias: 0, limiteDiario: 10, riscoDeBanimento: false }],
    });
    expect(e.minima.minutos).toBe(130);
  });

  it("dois números somam o limite do dia", () => {
    const novo = { ...formado, idadeEmDias: 0 };
    expect(estimar({ pessoas: 40, numeros: [novo] }).minima.minutos).toBeGreaterThan(1000);
    expect(estimar({ pessoas: 40, numeros: [novo, novo] }).minima.minutos).toBe(40);
    expect(limiteDeHoje([novo, novo])).toBe(40);
  });

  it("os limites da campanha por dia e por hora seguram", () => {
    const porDia = estimar({ pessoas: 25, ritmo: { ...SEM_RITMO, teto_diario: 10 } });
    expect(porDia.minima.termino.toISOString().slice(0, 10)).toBe("2026-12-31");
    expect(porDia.minima.freios.has("teto_diario")).toBe(true);

    const porHora = estimar({ pessoas: 25, ritmo: { ...SEM_RITMO, teto_horario: 10 } });
    // Dez por hora: 10h, 11h e, ao meio-dia, as cinco que faltam.
    expect(porHora.minima.minutos).toBe(125);
    expect([...porHora.minima.freios]).toEqual(["teto_horario"]);
  });

  it("domingo desligado no número é pulado", () => {
    const semDomingo = {
      ...formado,
      knobs: { ...PACING_DEFAULTS, allowSunday: false },
      limiteDiario: 10,
    };
    const sabado = new Date("2027-01-02T13:00:00Z");
    const e = estimar({ pessoas: 20, inicio: sabado, numeros: [semDomingo] });
    expect(e.minima.termino.toISOString().slice(0, 10)).toBe("2027-01-04");
  });

  it("a rápida manda várias por rodada e a de broadcast manda tudo de uma vez", () => {
    const oficial = [{ ...formado, riscoDeBanimento: false }];
    const rapida = estimar({ pessoas: 500, velocidade: "rapida", numeros: oficial });
    expect(rapida.minima.minutos).toBe(3);
    expect(rapida.maxima.minutos).toBe(4);
    const broadcast = estimar({ pessoas: 5000, velocidade: "transmissao", numeros: oficial });
    expect(broadcast.maxima.minutos).toBe(1);
  });

  it("não promete data quando passa de um ano, nem quando não há ninguém", () => {
    const pedido = { inicio: TERCA_10H, velocidade: "gradual" as const, numeros: [formado] };
    expect(
      estimarCampanha({ ...pedido, pessoas: 5000, ritmo: { ...SEM_RITMO, teto_diario: 1 } }),
    ).toBeNull();
    expect(estimarCampanha({ ...pedido, pessoas: 0, ritmo: SEM_RITMO })).toBeNull();
  });
});
