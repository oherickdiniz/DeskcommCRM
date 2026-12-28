"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { TAXA_DO_CARTAO_MAXIMA, taxaDoCartaoValida, valorNoCartao } from "@/lib/cobranca/taxa-do-cartao";
import { formatCents } from "@/lib/money";

const EXEMPLO_CENTS = 50_000;

/** Quanto o cartão custa a mais que o Pix no Mercado Pago, com o exemplo da mesma conta que cobra. */
export function TaxaDoCartao({ percentual }: { percentual: number }) {
  const t = useT();
  const router = useRouter();
  const [texto, setTexto] = useState(String(percentual));
  const [ocupado, setOcupado] = useState(false);
  // "4,98" é como se escreve aqui.
  const valor = texto.trim() === "" ? null : taxaDoCartaoValida(Number(texto.replace(",", ".")));

  async function salvar() {
    setOcupado(true);
    try {
      await apiClient.patch("/api/v1/admin/cobranca/taxa-do-cartao", { percentual: valor });
      toast.success(t("Taxa salva."));
      router.refresh();
    } catch (e) {
      showApiError(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Card className="max-w-2xl space-y-4 p-6">
      <h2 className="text-base font-semibold">{t("Pix e cartão de crédito")}</h2>
      <div className="space-y-1">
        <Label htmlFor="taxa-do-cartao">{t("Acréscimo no cartão (%)")}</Label>
        <Input
          id="taxa-do-cartao"
          inputMode="decimal"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          aria-invalid={valor === null}
          aria-describedby="taxa-do-cartao-ajuda"
          className="w-28"
        />
        <p id="taxa-do-cartao-ajuda" className="text-xs text-muted-foreground">
          {t("De 0 a {n}%. O preço do plano é o do Pix; no cartão entra este acréscimo. Quem já tem o cartão cadastrado continua no valor que aceitou, até trocar de cartão ou de plano.").replace("{n}", String(TAXA_DO_CARTAO_MAXIMA))}
        </p>
      </div>
      <p className="text-sm" aria-live="polite">
        {t("Exemplo: {pix} no Pix, {cartao} no cartão.")
          .replace("{pix}", formatCents(EXEMPLO_CENTS, "BRL"))
          .replace("{cartao}", formatCents(valorNoCartao(EXEMPLO_CENTS, valor ?? percentual), "BRL"))}
      </p>
      <Button disabled={ocupado || valor === null} onClick={() => void salvar()}>
        {t("Salvar taxa")}
      </Button>
    </Card>
  );
}
