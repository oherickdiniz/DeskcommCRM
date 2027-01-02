/**
 * TRÊS NÍVEIS DE ACESSO — a única fonte da regra.
 *
 *   administrador da plataforma  >  dono (`admin` da empresa)  >  secretária (`agent`)
 *
 * Os papéis do banco não mudam. Este arquivo só APERTA o que eles já davam:
 *   1. o que é TÉCNICO (chaves, integrações) sai da mão do dono;
 *   2. relatórios, financeiro e exclusão de contato ou negócio saem da mão da secretária.
 *
 * Quem aplica: `requireRole` (rotas), `podeMexerNoTecnico` (server actions),
 * `exigirTela` (páginas) e `canSee` (menu). Para mudar o que cada nível pode,
 * mude as listas daqui.
 */
import { tresNiveisLigados } from "@/lib/auth/niveis-ligados";
import { escreveComoPlatformAdmin, roleAtLeast, type AuthUser, type Role } from "@/lib/auth/types";

type Quem = Pick<AuthUser, "is_platform_admin" | "platform_admin_scope" | "support">;

/** `sempre`: nem ler. `configurar`: só o que já exigia `admin` (o dono ainda lê para usar). */
const RECURSOS_TECNICOS: Readonly<Record<string, "sempre" | "configurar">> = {
  api_tokens: "sempre",
  mcp_oauth: "sempre",
  webhook_sources: "sempre",
  voip_trunk_settings: "sempre",
  ad_conversion_dispatches: "sempre",
  meta_ctwa_click_dispatches: "sempre",
  ai_credentials: "configurar",
  ai_providers: "configurar",
  ai_budget: "configurar",
  external_db_connections: "configurar",
  organization_extensions: "configurar",
  amigo_config: "configurar",
  feegow_config: "configurar",
};

/** Recursos que a secretária não alcança, nem para ler. */
const RECURSOS_DO_DONO: readonly string[] = [
  "financeiro",
  "reports",
  "metrics",
  "honorarios_contratos",
  "honorarios_parcelas",
];

const TELAS_TECNICAS: readonly string[] = [
  "/app/ai/credentials",
  "/app/ai/providers",
  "/app/integrations/feegow",
  "/app/integrations/nuvemshop",
  "/app/integrations/loja-integrada",
  "/app/integrations/yampi",
  "/app/extensions",
  "/app/integracao-dados",
  "/app/settings/modulos",
  "/app/settings/conversoes",
  "/app/settings/meta-ads",
  "/app/settings/api-tokens",
  "/app/settings/voip-trunk",
  "/app/settings/servidor-mcp-externo",
];

const TELAS_DO_DONO: readonly string[] = [
  "/app/comandas",
  "/app/settings/tenant/financeiro",
  "/app/faturamento",
  "/app/honorarios",
  "/app/vendas",
  "/app/metrics",
  "/app/activities",
  "/app/campaigns",
];

/**
 * Administrador da plataforma com escrita, direto ou acompanhando um cliente.
 * Acompanhamento somente leitura não conta.
 */
export function ehAdministradorDaPlataforma(user: Quem): boolean {
  if (user.support) return user.support.status === "active" && user.support.access_mode === "full";
  return escreveComoPlatformAdmin(user);
}

/** Pode mexer no que é técnico? O papel na empresa continua sendo cobrado à parte. */
export function podeMexerNoTecnico(user: Quem): boolean {
  return !tresNiveisLigados() || ehAdministradorDaPlataforma(user);
}

/** `requireRole` pergunta aqui: este pedido é de configuração técnica? */
export function recursoSoDaPlataforma(resource: string | undefined, min: Role): boolean {
  if (!tresNiveisLigados() || !resource || !Object.hasOwn(RECURSOS_TECNICOS, resource)) return false;
  return RECURSOS_TECNICOS[resource] === "sempre" || min === "admin";
}

/** O papel mínimo de verdade: nunca menor que o pedido pela rota. */
export function minimoDoRecurso(resource: string | undefined, min: Role): Role {
  if (!tresNiveisLigados() || !resource || !RECURSOS_DO_DONO.includes(resource)) return min;
  return roleAtLeast(min, "manager") ? min : "manager";
}

/** Contato e negócio só saem pela mão do dono ou da plataforma: exclusão não volta. */
export function minimoParaExcluir(): Role {
  return tresNiveisLigados() ? "admin" : "agent";
}

export function telaSoDaPlataforma(href: string): boolean {
  return tresNiveisLigados() && TELAS_TECNICAS.includes(href);
}

export function minimoDaTela(href: string, min: Role = "viewer"): Role {
  if (!tresNiveisLigados() || !TELAS_DO_DONO.includes(href)) return min;
  return roleAtLeast(min, "manager") ? min : "manager";
}

/** O menu de quem é da plataforma; acompanhando um cliente, ele continua completo. */
export function menuDePlataforma(user: Quem): boolean {
  if (user.is_platform_admin && !user.support) return true;
  return tresNiveisLigados() && !!user.support && ehAdministradorDaPlataforma(user);
}

/**
 * Os níveis oferecidos ao cadastrar alguém: dono e secretária. O papel que a
 * pessoa JÁ tem entra na lista, para o seletor nunca aparecer vazio.
 */
export function papeisOferecidos<R extends Role>(todos: readonly R[], atual?: string): R[] {
  if (!tresNiveisLigados()) return [...todos];
  return todos.filter((r) => r === "agent" || r === "admin" || r === atual);
}
