/**
 * O custo do teste do agente sai em DÓLAR, comparável com o extrato do provedor.
 * `cost_cents` é centavo de dólar; mostrado cru, 0,84 centavo se lia como 84.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: api }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import { TestPanel } from "@/app/app/ai/agents/[id]/_components/TestPanel";

const VERSAO = {
  id: "55555555-5555-4555-8555-555555555555",
  version_number: 2,
  status: "published",
  provider: "openrouter",
  model: "anthropic/claude-haiku-5.5",
  channel_session_id: null,
} as never;

async function custoNaTela(cost_cents: number | null): Promise<string> {
  api.post.mockResolvedValueOnce({
    data: { run_id: "r1", status: "ok", final_text: "oi", latency_ms: 900, cost_cents, candidates: [] },
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TestPanel
        agent={{ id: "44444444-4444-4444-8444-444444444444", name: "Sofia", published_version_id: null } as never}
        draft={null}
        published={VERSAO}
      />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText(/mensagem do cliente/i), { target: { value: "oi" } });
  fireEvent.click(screen.getByRole("button", { name: /executar teste/i }));
  const rotulo = await screen.findByText("Custo");
  return (rotulo.parentElement?.textContent ?? "").replace(/\s/g, " ");
}

describe("custo do teste do agente", () => {
  it("0,840126 centavo aparece como US$ 0,008401", async () => {
    expect(await custoNaTela(0.840126)).toBe("CustoUS$ 0,008401");
  });

  it("sem preço conhecido mostra travessão, nunca zero", async () => {
    expect(await custoNaTela(null)).toBe("Custo—");
  });
});
