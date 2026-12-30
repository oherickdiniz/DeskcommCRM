"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";

/** O campo `datetime-local` no fuso do computador; `null` = vazio ou já passou. */
export function momentoFuturo(valor: string): string | null {
  const quando = new Date(valor);
  return valor !== "" && quando.getTime() > Date.now() ? quando.toISOString() : null;
}

export function CampoDeAgenda({
  id,
  valor,
  onChange,
}: {
  id: string;
  valor: string;
  /** `valida` = vazio ou no futuro, medido na hora em que a pessoa escolheu. */
  onChange: (valor: string, valida: boolean) => void;
}) {
  const t = useT();
  const [passou, setPassou] = useState(false);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("Agendar para (opcional)")}</Label>
      <Input
        id={id}
        type="datetime-local"
        aria-describedby={`${id}-ajuda`}
        aria-invalid={passou}
        value={valor}
        onChange={(e) => {
          const valida = e.target.value === "" || momentoFuturo(e.target.value) !== null;
          setPassou(!valida);
          onChange(e.target.value, valida);
        }}
      />
      <p
        id={`${id}-ajuda`}
        className={passou ? "text-xs text-error-fg" : "text-xs text-muted-foreground"}
      >
        {passou
          ? t("Escolha uma data no futuro.")
          : valor === ""
            ? t("No horário deste computador.")
            : t("Na hora marcada, a campanha começa a enviar sozinha.")}
      </p>
    </div>
  );
}
