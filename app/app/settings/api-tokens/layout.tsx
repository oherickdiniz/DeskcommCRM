import { exigirTela } from "@/lib/auth/exigir-tela";

export default async function Layout({ children }: { children: React.ReactNode }) {
  await exigirTela("/app/settings/api-tokens");
  return children;
}
