"use client";

import { useTransition } from "react";
import { toast } from "sonner";

import { setActiveOrg } from "@/app/actions/shell/setActiveOrg";
import { TenantMembers } from "@/components/admin/tenants/TenantMembers";
import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { useTenantDetail } from "@/hooks/useTenantDetail";
import { useTenantMembers } from "@/hooks/useTenantMembers";
import { Plus } from "@/lib/ui/icons";

/**
 * A aba Equipe: quem entra nesta empresa, com que nível e quando entrou pela
 * última vez.
 *
 * "Criar usuário com senha" não é refeito aqui. A tela que cria a pessoa já
 * existe na Equipe da própria empresa, com o limite do plano, a auditoria e a
 * senha mostrada uma vez; o botão troca para a empresa e abre essa tela. Por
 * isso ele só aparece para quem é administrador DELA: sem o vínculo, a troca
 * seria recusada depois do clique.
 */
export function TenantTeamClient({ id, meuId }: { id: string; meuId: string }) {
  const t = useT();
  const [abrindo, startTransition] = useTransition();
  const detalhe = useTenantDetail(id);
  const membros = useTenantMembers(id);

  const status = detalhe.data?.data.organization.status;
  const eu = membros.data?.data.members.find((m) => m.user_id === meuId);
  const administroEsta = eu?.role === "admin" && !!eu.accepted_at && !eu.revoked_at;
  const listaPronta = !!membros.data && !!detalhe.data;

  function criarPessoa() {
    startTransition(async () => {
      const troca = await setActiveOrg(id);
      if (!troca.ok) {
        toast.error(t("Não foi possível abrir a empresa. Tente de novo em instantes."));
        return;
      }
      // Documento novo: nada da empresa anterior continua na memória da página.
      window.location.assign("/app/team/novo");
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {t("Quem entra nesta empresa, com qual nível de acesso e quando entrou pela última vez.")}
        </p>
        {listaPronta && status === "active" && administroEsta && (
          <Button size="sm" onClick={criarPessoa} disabled={abrindo}>
            <Plus size={16} aria-hidden />
            {abrindo ? t("Abrindo…") : t("Criar usuário com senha")}
          </Button>
        )}
      </div>
      {listaPronta && status === "active" && !administroEsta && (
        <p className="rounded-md border px-4 py-3 text-sm text-muted-foreground">
          {t("Você não faz parte desta empresa: quem cria as pessoas dela é o administrador dela.")}
        </p>
      )}
      <TenantMembers organizationId={id} readOnly={status === "redacted"} />
    </div>
  );
}
