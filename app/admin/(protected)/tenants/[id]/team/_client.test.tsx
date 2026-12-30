// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  status: "active",
  membros: [] as Array<Record<string, unknown>>,
  setActiveOrg: vi.fn(),
  erro: vi.fn(),
  ir: vi.fn(),
}));

vi.mock("@/app/actions/shell/setActiveOrg", () => ({ setActiveOrg: estado.setActiveOrg }));
vi.mock("sonner", () => ({ toast: { error: estado.erro, success: vi.fn() } }));
vi.mock("@/hooks/useTenantDetail", () => ({
  useTenantDetail: () => ({ data: { data: { organization: { status: estado.status } } } }),
}));
vi.mock("@/hooks/useTenantMembers", () => ({
  useTenantMembers: () => ({ data: { data: { members: estado.membros } }, isLoading: false, isError: false }),
  useChangeMemberEmail: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { TenantTeamClient } from "./_client";

const pessoa = (troca: Record<string, unknown>) => ({
  user_id: "eu", email: "eu@exemplo.com", full_name: null, role: "admin", accepted_at: "2026-12-01T00:00:00Z",
  revoked_at: null, last_sign_in_at: null, is_platform_admin: false, is_owner: false, ...troca,
});
const botao = () => screen.queryByRole("button", { name: "Criar usuário com senha" });

beforeEach(() => {
  estado.status = "active";
  estado.membros = [pessoa({})];
  estado.setActiveOrg.mockReset().mockResolvedValue({ ok: true });
  estado.erro.mockReset();
  estado.ir.mockReset();
  vi.stubGlobal("location", { ...window.location, assign: estado.ir });
});

describe("aba Equipe da empresa", () => {
  it("mostra nome, e-mail, nível e último acesso, e diz quem nunca entrou", () => {
    estado.membros = [
      pessoa({ user_id: "a", full_name: "Ana Lima", email: "ana@exemplo.com", role: "agent", last_sign_in_at: "2026-12-29T15:00:00Z" }),
      pessoa({ user_id: "b", email: "bia@exemplo.com" }),
    ];
    render(<TenantTeamClient id="org-1" meuId="eu" />);
    expect(screen.getByText("Ana Lima")).toBeTruthy();
    expect(screen.getByText("ana@exemplo.com")).toBeTruthy();
    expect(screen.getByText(/29\/12\/2026/)).toBeTruthy();
    expect(screen.getAllByText(/Nunca entrou/)).toHaveLength(1);
  });

  it("troca para ESTA empresa antes de abrir a criação da pessoa", async () => {
    render(<TenantTeamClient id="org-1" meuId="eu" />);
    fireEvent.click(botao()!);
    await waitFor(() => expect(estado.ir).toHaveBeenCalledWith("/app/team/novo"));
    expect(estado.setActiveOrg).toHaveBeenCalledWith("org-1");
  });

  it("[DISCRIMINA] troca recusada não abre a criação: a pessoa nasceria na empresa errada", async () => {
    estado.setActiveOrg.mockResolvedValue({ ok: false, error: "forbidden" });
    render(<TenantTeamClient id="org-1" meuId="eu" />);
    fireEvent.click(botao()!);
    await waitFor(() => expect(estado.erro).toHaveBeenCalled());
    expect(estado.ir).not.toHaveBeenCalled();
  });

  it.each([
    ["não sou da empresa", { user_id: "outra" }],
    ["sou atendente nela", { role: "agent" }],
    ["perdi o acesso", { revoked_at: "2026-12-02T00:00:00Z" }],
    ["não aceitei o convite", { accepted_at: null }],
  ])("sem o botão quando %s", (_, troca) => {
    estado.membros = [pessoa(troca)];
    render(<TenantTeamClient id="org-1" meuId="eu" />);
    expect(botao()).toBeNull();
    expect(screen.getByText(/Você não faz parte|administrador dela/)).toBeTruthy();
  });

  it("empresa suspensa não oferece criar pessoa", () => {
    estado.status = "suspended";
    render(<TenantTeamClient id="org-1" meuId="eu" />);
    expect(botao()).toBeNull();
  });
});
