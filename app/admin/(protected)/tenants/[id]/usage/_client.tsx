"use client";

import { useState } from "react";

import { UsageCharts } from "@/components/admin/usage/UsageCharts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useTagDeIdioma } from "@/hooks/i18n/useLocaleDeData";
import { useT } from "@/hooks/i18n/useT";
import { PERIODOS_DE_USO, useAdminUsage, type UsageRange } from "@/hooks/useAdminUsage";
import { formatCentsUSD } from "@/lib/money";

/** O recorte de UMA empresa da tela Uso & Custo: mesma rota, mesma régua. */
export function TenantUsageClient({ id }: { id: string }) {
  const t = useT();
  const tag = useTagDeIdioma();
  const [periodo, setPeriodo] = useState<UsageRange>("30d");
  const { data, isLoading, isError } = useAdminUsage(periodo, id);
  const uso = data?.tenants[0];
  const numero = (n: number) => n.toLocaleString(tag);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {t("Mensagens, conversas e gasto de IA desta empresa no período.")}
        </p>
        <Select value={periodo} onValueChange={(v) => setPeriodo(v as UsageRange)}>
          <SelectTrigger className="w-[180px]" aria-label={t("Período")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERIODOS_DE_USO.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {t(p.label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-lg" />
          ))}
        </div>
      ) : isError || !data || !uso ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-6 py-10 text-center text-sm text-destructive"
        >
          {t("Erro ao carregar dados de uso. Tente recarregar.")}
        </div>
      ) : (
        <>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Numero rotulo={t("Mensagens")} valor={numero(uso.messages_count)} />
            <Numero rotulo={t("Conversas")} valor={numero(uso.conversations_count)} />
            <Numero
              rotulo={t("Chamadas de IA")}
              valor={numero(uso.ai_invocations_count)}
              detalhe={`${numero(uso.ai_tokens_total)} tokens`}
            />
            <Numero
              rotulo={t("Custo de IA (US$)")}
              valor={formatCentsUSD(uso.ai_cost_cents)}
              // Sem esta linha, chamada ainda sem preço passaria por custo zero.
              detalhe={
                uso.ai_unpriced_count
                  ? `${numero(uso.ai_unpriced_count)} ${t("chamadas sem preço")}`
                  : undefined
              }
            />
          </dl>
          <UsageCharts series={data.series} />
        </>
      )}
    </div>
  );
}

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{valor}</dd>
      {detalhe && <dd className="mt-1 text-xs text-muted-foreground">{detalhe}</dd>}
    </div>
  );
}
