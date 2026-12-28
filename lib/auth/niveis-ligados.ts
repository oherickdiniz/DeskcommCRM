/**
 * Os três níveis de acesso (administrador da plataforma > dono > secretária)
 * estão valendo nesta instalação?
 *
 * LIGADO por padrão, e qualquer valor desconhecido também liga: a dúvida fecha,
 * nunca abre. Só `NIVEIS_DE_ACESSO=original` devolve a régua do projeto de origem.
 *
 * Arquivo sem import nenhum de propósito: `lib/auth/types.ts` o usa.
 */
export function tresNiveisLigados(): boolean {
  const doNavegador = typeof window !== "undefined" ? window.__PUBLIC_ENV__?.NIVEIS_DE_ACESSO : undefined;
  const doServidor = typeof process !== "undefined" ? process.env.NIVEIS_DE_ACESSO : undefined;
  return (doNavegador ?? doServidor ?? "").trim() !== "original";
}
