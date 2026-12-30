import { TenantUsageClient } from "./_client";

interface TenantUsagePageProps {
  params: Promise<{ id: string }>;
}

export default async function TenantUsagePage({ params }: TenantUsagePageProps) {
  const { id } = await params;
  return <TenantUsageClient id={id} />;
}
