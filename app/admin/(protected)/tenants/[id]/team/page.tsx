import { requirePlatformAdmin } from "@/lib/auth/requirePlatformAdmin";

import { TenantTeamClient } from "./_client";

interface TenantTeamPageProps {
  params: Promise<{ id: string }>;
}

export default async function TenantTeamPage({ params }: TenantTeamPageProps) {
  const [{ id }, { user }] = await Promise.all([params, requirePlatformAdmin()]);
  return <TenantTeamClient id={id} meuId={user.id} />;
}
