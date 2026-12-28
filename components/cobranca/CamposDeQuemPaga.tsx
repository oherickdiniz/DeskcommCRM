"use client";

import { useId } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n/IdiomaProvider";

export interface QuemPaga {
  email: string;
  documento: string;
}

export function CampoDeTexto(p: {
  id: string;
  /** Já traduzido. */
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  type?: "text" | "email";
  autoComplete?: string;
  maxLength: number;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={p.id}>{p.rotulo}</Label>
      <Input
        id={p.id} type={p.type ?? "text"} required maxLength={p.maxLength} autoComplete={p.autoComplete}
        value={p.valor} onChange={(e) => p.aoMudar(e.target.value)}
      />
    </div>
  );
}

/** O Mercado Pago exige os dois em Pix e cartão. O link é público, então nada vem preenchido do cadastro. */
export function CamposDeQuemPaga({ quem, aoMudar }: { quem: QuemPaga; aoMudar: (quem: QuemPaga) => void }) {
  const t = useT();
  const id = useId();
  return (
    <>
      <CampoDeTexto id={`${id}-documento`} rotulo={t("CPF ou CNPJ de quem paga")} valor={quem.documento} aoMudar={(documento) => aoMudar({ ...quem, documento })} maxLength={20} />
      <CampoDeTexto id={`${id}-email`} rotulo={t("E-mail de quem paga")} type="email" autoComplete="email" valor={quem.email} aoMudar={(email) => aoMudar({ ...quem, email })} maxLength={120} />
    </>
  );
}
