// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useAdminUsage = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAdminUsage", async (original) => ({ ...(await original<object>()), useAdminUsage }));
vi.mock("@/components/admin/usage/UsageCharts", () => ({ UsageCharts: () => <div data-testid="graficos" /> }));

import { TenantUsageClient } from "./_client";

const linha = {
  organization_id: "org-1", tenant_name: "Loja", tenant_slug: "loja", messages_count: 1234,
  conversations_count: 56, ai_invocations_count: 7, ai_tokens_total: 8900, ai_cost_cents: 250,
  ai_unpriced_count: 0, agent_name: null,
};
const responde = (tenants: unknown[]) =>
  useAdminUsage.mockReturnValue({ data: { range: "30d", tenants, series: { messages: [], ai_cost: [], ai_tokens: [] } }, isLoading: false, isError: false });

beforeEach(() => useAdminUsage.mockReset());

describe("aba Uso da empresa", () => {
  it("pede só ESTA empresa e mostra os números dela", () => {
    responde([linha]);
    render(<TenantUsageClient id="org-1" />);
    expect(useAdminUsage).toHaveBeenCalledWith("30d", "org-1");
    expect(screen.getByText("1.234")).toBeTruthy();
    expect(screen.getByText("56")).toBeTruthy();
    expect(screen.getByText(/2[.,]50/)).toBeTruthy();
    expect(screen.queryByText(/chamadas sem preço/)).toBeNull();
    expect(screen.getByTestId("graficos")).toBeTruthy();
  });

  it("diz quantas chamadas ainda estão sem preço, em vez de fingir custo zero", () => {
    responde([{ ...linha, ai_unpriced_count: 3 }]);
    render(<TenantUsageClient id="org-1" />);
    expect(screen.getByText("3 chamadas sem preço")).toBeTruthy();
  });

  it("falha de leitura aparece como erro, nunca como zero", () => {
    useAdminUsage.mockReturnValue({ data: undefined, isLoading: false, isError: true });
    render(<TenantUsageClient id="org-1" />);
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});
