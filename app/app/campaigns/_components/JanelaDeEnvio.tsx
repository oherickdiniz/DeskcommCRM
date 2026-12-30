"use client";

import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/hooks/i18n/useT";

export type HorasDeEnvio = { inicio: string; fim: string };

export function janelaIncompleta({ inicio, fim }: HorasDeEnvio) {
  return (inicio === "") !== (fim === "");
}

/** 0 → "00:00". A janela é por hora cheia (0 a 24), como no banco. */
const relogio = (hora: number) => `${String(hora).padStart(2, "0")}:00`;
const INICIOS = Array.from({ length: 24 }, (_, i) => i);
const FINS = Array.from({ length: 24 }, (_, i) => i + 1);

export function JanelaDeEnvio({
  prefixo,
  valor,
  onChange,
}: {
  prefixo: string;
  valor: HorasDeEnvio;
  onChange: (horas: HorasDeEnvio) => void;
}) {
  const t = useT();
  const incompleta = janelaIncompleta(valor);
  const ajuda = `${prefixo}-ajuda`;

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">{t("Janela de envio (horário permitido)")}</legend>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span aria-hidden>{t("De")}</span>
        <NativeSelect
          id={`${prefixo}-inicio`}
          className="w-24"
          aria-label={t("Enviar só a partir das (hora)")}
          aria-describedby={ajuda}
          aria-invalid={incompleta && valor.inicio === ""}
          value={valor.inicio}
          onChange={(e) => onChange({ ...valor, inicio: e.target.value })}
        >
          <option value="">--:--</option>
          {INICIOS.map((h) => (
            <option key={h} value={h}>
              {relogio(h)}
            </option>
          ))}
        </NativeSelect>
        <span aria-hidden>{t("até")}</span>
        <NativeSelect
          id={`${prefixo}-fim`}
          className="w-24"
          aria-label={t("Parar de enviar às (hora)")}
          aria-describedby={ajuda}
          aria-invalid={incompleta && valor.fim === ""}
          value={valor.fim}
          onChange={(e) => onChange({ ...valor, fim: e.target.value })}
        >
          <option value="">--:--</option>
          {FINS.map((h) => (
            <option key={h} value={h}>
              {relogio(h)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <p id={ajuda} className="text-xs text-muted-foreground">
        {t("O horário de envio se repete todos os dias e não agenda o início da campanha.")}{" "}
        <span className={incompleta ? "font-medium text-error-fg" : undefined}>
          {t("Preencha as duas horas ou deixe ambas em branco.")}
        </span>
      </p>
    </fieldset>
  );
}
