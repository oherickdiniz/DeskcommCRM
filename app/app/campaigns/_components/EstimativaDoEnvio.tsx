"use client";

/**
 * QUANTO TEMPO VAI LEVAR — do menor ao maior, com o dia e a hora de acabar.
 *
 * A conta é de `lib/campanhas/estimativa.ts`, com o ritmo que está na tela AGORA (mexer num
 * campo muda a previsão na hora) e as regras do número, que vêm da ficha dele em Conexões.
 */
import { useMemo } from "react";

import { Card } from "@/components/ui/card";
import { useChannelSessions } from "@/hooks/channels/useChannelSessions";
import { usePacingKnobs } from "@/hooks/channels/usePacingKnobs";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { useAgoraDaTela } from "@/hooks/system/useAgoraDaTela";
import { estimarCampanha, limiteDeHoje, type NumeroDaEstimativa } from "@/lib/campanhas/estimativa";
import { canalTemRiscoDeBanimento } from "@/lib/channels/capabilities";

import type { RitmoSalvo } from "./CamposDoRitmo";
import type { Velocidade } from "./VelocidadeDaCampanha";

/** "45 minutos", "3 h 20 min", "2 dias 4 h": as duas maiores unidades, no idioma da tela. */
export function duracaoEmTexto(minutos: number, idioma: string): string {
  const unidade = (valor: number, unit: "day" | "hour" | "minute", longa = false) =>
    new Intl.NumberFormat(idioma, {
      style: "unit",
      unit,
      unitDisplay: longa ? "long" : "short",
    }).format(valor);
  if (minutos < 60) return unidade(minutos, "minute", true);
  const dias = Math.floor(minutos / 1440);
  const horas = Math.floor((minutos % 1440) / 60);
  const resto = minutos % 60;
  const partes =
    dias > 0
      ? [unidade(dias, "day", true), horas > 0 ? unidade(horas, "hour") : ""]
      : [unidade(horas, "hour"), resto > 0 ? unidade(resto, "minute") : ""];
  return partes.filter(Boolean).join(" ");
}

export function EstimativaDoEnvio({
  numeros,
  pessoas,
  exata,
  comecaEm,
  ritmo,
  ritmoComDefeito,
  velocidade,
  jaEnviadas = 0,
}: {
  /** Os números da campanha, o principal primeiro. */
  numeros: string[];
  pessoas: number;
  /** `false` = ainda não se contou quem recebe: a conta usa o máximo da campanha. */
  exata: boolean;
  /** `null` = agora. */
  comecaEm: string | null;
  ritmo: Required<RitmoSalvo>;
  ritmoComDefeito: boolean;
  velocidade: Velocidade;
  jaEnviadas?: number;
}) {
  const t = useT();
  const idioma = useTagDeIdioma();
  const canais = useChannelSessions();
  const regras = usePacingKnobs(numeros.length > 0);
  // De minuto em minuto: a previsão de quem "começa agora" anda com o relógio.
  const agora = useAgoraDaTela(null, 60_000);
  const chaveDoRitmo = JSON.stringify(ritmo);
  const chaveDosNumeros = numeros.join();

  const estimativa = useMemo(() => {
    const itens = regras.data?.items;
    if (!itens || ritmoComDefeito) return null;
    const lista = chaveDosNumeros.split(",").flatMap((id): NumeroDaEstimativa[] => {
      const item = itens.find((i) => i.channel_session.id === id);
      if (!item) return [];
      return [
        {
          knobs: item.effective,
          idadeEmDias: item.warmup.age_days,
          limiteDiario: item.channel_session.daily_message_limit,
          riscoDeBanimento: canalTemRiscoDeBanimento(
            canais.data?.find((c) => c.id === id)?.provider,
          ),
        },
      ];
    });
    if (lista.length === 0) return null;
    return {
      limiteDeHoje: limiteDeHoje(lista),
      faixa: estimarCampanha({
        pessoas,
        inicio: comecaEm ? new Date(comecaEm) : agora,
        velocidade,
        ritmo: JSON.parse(chaveDoRitmo) as Required<RitmoSalvo>,
        numeros: lista,
        jaEnviadas,
      }),
    };
  }, [
    regras.data,
    canais.data,
    chaveDosNumeros,
    chaveDoRitmo,
    ritmoComDefeito,
    pessoas,
    comecaEm,
    agora,
    velocidade,
    jaEnviadas,
  ]);

  const quando = (d: Date) =>
    d.toLocaleString(idioma, {
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  const faixa = estimativa?.faixa;
  const duracao =
    faixa && [faixa.minima, faixa.maxima].map((s) => duracaoEmTexto(s.minutos, idioma));
  const termino = faixa && [faixa.minima, faixa.maxima].map((s) => quando(s.termino));
  const freios = faixa?.maxima.freios;
  const anuncio = (
    !exata
      ? t("Para até {n} pessoas, o máximo desta campanha, começando {quando}.")
      : pessoas === 1
        ? t("Para 1 pessoa, começando {quando}.")
        : t("Para {n} pessoas, começando {quando}.")
  )
    .replace("{n}", pessoas.toLocaleString(idioma))
    .replace("{quando}", comecaEm ? quando(new Date(comecaEm)) : t("agora"));

  return (
    <Card className="space-y-3 p-4" data-testid="estimativa-do-envio">
      <h2 className="font-medium">{t("Quanto tempo vai levar")}</h2>
      {numeros.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("Escolha o número que vai enviar para ver a previsão.")}
        </p>
      ) : ritmoComDefeito ? (
        <p className="text-sm text-muted-foreground">
          {t("Acerte os campos do ritmo para ver a previsão.")}
        </p>
      ) : regras.isError ? (
        <p className="text-sm text-muted-foreground">
          {t("Não foi possível ler as regras deste número agora.")}
        </p>
      ) : !estimativa ? (
        <p className="text-sm text-muted-foreground">{t("Calculando…")}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {anuncio}
          </p>
          {!duracao || !termino ? (
            <p className="text-sm text-warning-fg">
              {t(
                "Neste ritmo, o envio não termina nem em um ano. Aumente os limites ou o horário.",
              )}
            </p>
          ) : (
            <dl className="grid gap-3 sm:grid-cols-2">
              <Linha
                titulo={t("Duração do envio")}
                menor={duracao[0]!}
                maior={duracao[1]!}
                rotuloDoMenor={t("no mínimo")}
                rotuloDoMaior={t("no máximo")}
              />
              <Linha
                titulo={t("Previsão de término")}
                menor={termino[0]!}
                maior={termino[1]!}
                rotuloDoMenor={t("mais cedo")}
                rotuloDoMaior={t("mais tarde")}
              />
            </dl>
          )}
          {freios && freios.size > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {freios.has("limite_do_numero") && (
                <li>
                  {t(
                    "Pelas regras do número, saem até {n} mensagens por dia hoje. O resto fica para os dias seguintes. Em número novo, esse limite sobe sozinho.",
                  ).replace("{n}", estimativa.limiteDeHoje.toLocaleString(idioma))}
                </li>
              )}
              {freios.has("teto_diario") && (
                <li>{t("O máximo por dia que você pôs faz o envio continuar em outros dias.")}</li>
              )}
              {freios.has("teto_horario") && (
                <li>{t("O máximo por hora que você pôs faz o envio esperar a hora seguinte.")}</li>
              )}
              {freios.has("horario") && (
                <li>
                  {t("Fora do horário de envio, a campanha para e continua na abertura seguinte.")}
                </li>
              )}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">
            {t(
              "É uma previsão. Outras mensagens que saírem por este número gastam o mesmo limite do dia e podem atrasar o fim.",
            )}
          </p>
        </>
      )}
    </Card>
  );
}

function Linha({
  titulo,
  menor,
  maior,
  rotuloDoMenor,
  rotuloDoMaior,
}: {
  titulo: string;
  menor: string;
  maior: string;
  rotuloDoMenor: string;
  rotuloDoMaior: string;
}) {
  const t = useT();
  return (
    <div className="space-y-2 rounded-md border border-border bg-surface p-3">
      <dt className="text-xs text-muted-foreground">{titulo}</dt>
      {menor === maior ? (
        <dd className="text-lg font-semibold">
          <span className="block text-xs font-normal text-muted-foreground">{t("cerca de")}</span>
          {menor}
        </dd>
      ) : (
        <dd className="flex flex-wrap gap-x-6 gap-y-2 text-lg font-semibold">
          <span>
            <span className="block text-xs font-normal text-muted-foreground">{rotuloDoMenor}</span>
            {menor}
          </span>
          <span>
            <span className="block text-xs font-normal text-muted-foreground">{rotuloDoMaior}</span>
            {maior}
          </span>
        </dd>
      )}
    </div>
  );
}
