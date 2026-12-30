"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import type { PerguntaSemResposta } from "@/lib/ajuda/chat/perguntas";
import { apiClient } from "@/lib/api/client";

const NIVEL: Record<PerguntaSemResposta["nivel"], string> = {
  administrador: "Administrador",
  dono: "Dono",
  atendente: "Atendente",
};

/** Só o administrador do sistema vê: é daqui que sai o próximo guia a escrever. */
export function PerguntasSemResposta() {
  const t = useT();
  const [linhas, mostrar] = useState<PerguntaSemResposta[] | null>(null);
  const [estado, mudar] = useState<"parado" | "lendo" | "erro">("parado");

  async function carregar() {
    mudar("lendo");
    try {
      const { data } = await apiClient.get<{ data: PerguntaSemResposta[] }>(
        "/api/v1/admin/ajuda/perguntas",
      );
      mostrar(data);
      mudar("parado");
    } catch {
      mudar("erro");
    }
  }

  return (
    <section
      data-testid="ajuda-perguntas-sem-resposta"
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          {t("Perguntas que a Ajuda não soube responder, em todas as empresas (últimos 90 dias).")}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11"
          disabled={estado === "lendo"}
          onClick={() => void carregar()}
        >
          {linhas ? t("Atualizar") : t("Ver perguntas")}
        </Button>
      </div>
      {estado === "erro" && (
        <p role="alert" className="text-sm text-destructive">
          {t("Não foi possível carregar as perguntas.")}
        </p>
      )}
      {linhas?.length === 0 && (
        <p className="text-sm text-muted-foreground">{t("Nenhuma pergunta ficou sem resposta.")}</p>
      )}
      {!!linhas?.length && (
        <ul className="flex flex-col divide-y">
          {linhas.map((p) => (
            <li key={p.id} className="py-2">
              <p className="text-sm break-words">{p.pergunta}</p>
              <p className="text-xs text-muted-foreground">
                {p.empresa} · {t(NIVEL[p.nivel])} ·{" "}
                {p.created_at.slice(0, 10).split("-").reverse().join("/")}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
