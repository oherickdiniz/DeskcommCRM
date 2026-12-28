import { redirect } from "next/navigation";

import { minimoDaTela, podeMexerNoTecnico, telaSoDaPlataforma } from "@/lib/auth/niveis";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { roleAtLeast } from "@/lib/auth/types";

/**
 * A porta da PÁGINA nos três níveis (`lib/auth/niveis.ts`). Esconder do menu não
 * basta: o endereço pode ser digitado. O gate próprio da página continua valendo.
 */
export async function exigirTela(href: string): Promise<void> {
  const user = await requireAuth();
  if (telaSoDaPlataforma(href) && !podeMexerNoTecnico(user)) redirect("/403");
  if (user.is_platform_admin && !user.support) return;
  const org = await resolveActiveOrg(user);
  if (org && !roleAtLeast(org.role, minimoDaTela(href))) redirect("/403");
}
