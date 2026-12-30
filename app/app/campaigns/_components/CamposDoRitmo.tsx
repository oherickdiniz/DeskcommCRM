"use client";

/**
 * O RITMO EM QUATRO BLOCOS — intervalo, pausa em lotes, janela e limites.
 *
 * O mesmo bloco serve às três telas que editam ritmo (campanha nova, campanha
 * pronta e os padrões da organização): eram três cópias dos mesmos campos, e
 * cada campo novo tinha de ser lembrado nas três.
 *
 * Campo vazio continua sendo `null`, que é "herda o número".
 */
import type { ReactNode } from "react";

import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { conferirIntervalo, conferirPausa } from "@/lib/campanhas/ritmo";

import { JanelaDeEnvio, janelaIncompleta, type HorasDeEnvio } from "./JanelaDeEnvio";

export interface RitmoNaTela {
  intervalo: string;
  intervaloMax: string;
  pausaCada: string;
  pausaMin: string;
  pausaMax: string;
  tetoDia: string;
  tetoHora: string;
  janela: HorasDeEnvio;
}

/** O ritmo como a API e o banco o escrevem. */
export interface RitmoSalvo {
  intervalo_segundos?: number | null;
  intervalo_max_segundos?: number | null;
  pausa_cada_envios?: number | null;
  pausa_min_minutos?: number | null;
  pausa_max_minutos?: number | null;
  janela_inicio_hora?: number | null;
  janela_fim_hora?: number | null;
  teto_diario?: number | null;
  teto_horario?: number | null;
}

const texto = (valor: number | null | undefined) => (valor == null ? "" : String(valor));

function numero(valor: string): number | null {
  const n = valor.trim() === "" ? Number.NaN : Number(valor);
  return Number.isFinite(n) ? n : null;
}

export function ritmoParaTela(c: RitmoSalvo | null | undefined): RitmoNaTela {
  return {
    intervalo: texto(c?.intervalo_segundos),
    intervaloMax: texto(c?.intervalo_max_segundos),
    pausaCada: texto(c?.pausa_cada_envios),
    pausaMin: texto(c?.pausa_min_minutos),
    pausaMax: texto(c?.pausa_max_minutos),
    tetoDia: texto(c?.teto_diario),
    tetoHora: texto(c?.teto_horario),
    janela: { inicio: texto(c?.janela_inicio_hora), fim: texto(c?.janela_fim_hora) },
  };
}

/**
 * `gradual`: intervalo e pausa só valem no envio gradual (a rajada tem o próprio
 * espaçamento). `tetos`: no broadcast a lista sai inteira, e quem freia é o número.
 */
export function ritmoParaApi(
  r: RitmoNaTela,
  { gradual = true, tetos = true }: { gradual?: boolean; tetos?: boolean } = {},
): Required<RitmoSalvo> {
  const intervalo = gradual ? numero(r.intervalo) : null;
  return {
    intervalo_segundos: intervalo,
    intervalo_max_segundos: intervalo === null ? null : numero(r.intervaloMax),
    pausa_cada_envios: gradual ? numero(r.pausaCada) : null,
    pausa_min_minutos: gradual ? numero(r.pausaMin) : null,
    pausa_max_minutos: gradual ? numero(r.pausaMax) : null,
    janela_inicio_hora: numero(r.janela.inicio),
    janela_fim_hora: numero(r.janela.fim),
    teto_diario: tetos ? numero(r.tetoDia) : null,
    teto_horario: tetos ? numero(r.tetoHora) : null,
  };
}

/** Falta preencher algo, ou um máximo ficou abaixo do mínimo: a rota recusaria. */
export function ritmoComDefeito(r: RitmoNaTela, opcoes?: { gradual?: boolean }): boolean {
  const api = ritmoParaApi(r, opcoes);
  return (
    janelaIncompleta(r.janela) ||
    conferirIntervalo(api.intervalo_segundos, api.intervalo_max_segundos) !== null ||
    conferirPausa(api) !== null
  );
}

export function CamposDoRitmo({
  prefixo,
  valor,
  onChange,
  gradual = true,
  tetos = true,
}: {
  prefixo: string;
  valor: RitmoNaTela;
  onChange: (valor: RitmoNaTela) => void;
  gradual?: boolean;
  tetos?: boolean;
}) {
  const t = useT();
  const api = ritmoParaApi(valor);
  const intervaloInvertido =
    conferirIntervalo(api.intervalo_segundos, api.intervalo_max_segundos) !== null;
  const pausa = conferirPausa(api);

  const campo = (
    chave: Exclude<keyof RitmoNaTela, "janela">,
    id: string,
    curto: string,
    completo: string,
    defeito = false,
  ) => (
    <label className="space-y-1 text-xs text-muted-foreground">
      <span aria-hidden className="block">
        {curto}
      </span>
      <Input
        id={`${prefixo}-${id}`}
        type="number"
        inputMode="numeric"
        min={1}
        className="w-20"
        aria-label={completo}
        aria-invalid={defeito}
        value={valor[chave]}
        onChange={(e) => onChange({ ...valor, [chave]: e.target.value })}
      />
    </label>
  );

  return (
    <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
      {gradual && (
        <Bloco titulo={t("Intervalo entre mensagens")}>
          <div className="flex flex-wrap gap-3">
            {campo(
              "intervalo",
              "intervalo",
              t("Mín (s)"),
              t("Intervalo mínimo entre mensagens (segundos)"),
              intervaloInvertido,
            )}
            {campo(
              "intervaloMax",
              "intervalo-max",
              t("Máx (s)"),
              t("Intervalo máximo (segundos, opcional)"),
              intervaloInvertido,
            )}
          </div>
          <p
            className={
              intervaloInvertido ? "text-xs text-error-fg" : "text-xs text-muted-foreground"
            }
          >
            {intervaloInvertido
              ? t("O intervalo máximo não pode ser menor que o mínimo.")
              : t(
                  "Cada envio espera um tempo sorteado entre os dois. Quanto maior, menor o risco de bloqueio.",
                )}
          </p>
        </Bloco>
      )}
      {gradual && (
        <Bloco titulo={t("Pausa em lotes")}>
          <div className="flex flex-wrap gap-3">
            {campo(
              "pausaCada",
              "pausa-lote",
              t("A cada (msg)"),
              t("Pausar a cada quantas mensagens"),
              pausa === "incompleta",
            )}
            {campo(
              "pausaMin",
              "pausa-min",
              t("Mín (min)"),
              t("Pausa mínima (minutos)"),
              pausa !== null,
            )}
            {campo(
              "pausaMax",
              "pausa-max",
              t("Máx (min)"),
              t("Pausa máxima (minutos, opcional)"),
              pausa === "abaixo_do_minimo",
            )}
          </div>
          <p className={pausa ? "text-xs text-error-fg" : "text-xs text-muted-foreground"}>
            {pausa === "incompleta"
              ? t("Para pausar em lotes, preencha a quantidade de mensagens e a pausa mínima.")
              : pausa === "abaixo_do_minimo"
                ? t("A pausa máxima não pode ser menor que a mínima.")
                : t("Depois desse tanto de mensagens, a campanha descansa antes de seguir.")}
          </p>
        </Bloco>
      )}
      <JanelaDeEnvio
        prefixo={prefixo}
        valor={valor.janela}
        onChange={(janela) => onChange({ ...valor, janela })}
      />
      {tetos && (
        <Bloco titulo={t("Limites")}>
          <div className="flex flex-wrap gap-3">
            {campo("tetoDia", "dia", t("Por dia"), t("Máximo por dia"))}
            {campo("tetoHora", "hora", t("Por hora"), t("Máximo por hora"))}
          </div>
        </Bloco>
      )}
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">{titulo}</legend>
      {children}
    </fieldset>
  );
}
