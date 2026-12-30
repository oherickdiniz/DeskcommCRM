"use client";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import type { UsageData } from "@/app/api/v1/admin/usage/route";

interface UsageResponse {
  data: UsageData;
}

export type UsageRange = "7d" | "30d" | "90d";

export const PERIODOS_DE_USO: readonly { value: UsageRange; label: string }[] = [
  { value: "7d", label: "Últimos 7 dias" },
  { value: "30d", label: "Últimos 30 dias" },
  { value: "90d", label: "Últimos 90 dias" },
];

export function useAdminUsage(range: UsageRange = "30d", tenantId?: string) {
  const params = new URLSearchParams({ range });
  if (tenantId) params.set("tenant_id", tenantId);

  return useQuery({
    queryKey: ["admin", "usage", range, tenantId ?? null],
    queryFn: () =>
      apiClient
        .get<UsageResponse>(`/api/v1/admin/usage?${params.toString()}`)
        .then((r) => r.data),
    staleTime: 5 * 60 * 1000, // 5 min
  });
}
