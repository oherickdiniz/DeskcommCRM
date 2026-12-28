/**
 * A TAXA DO CARTÃO no Mercado Pago: quanto o cartão custa a MAIS que o Pix. Puro
 * de propósito — a tela da Conexão importa para mostrar o exemplo, e a página de
 * pagamento cobra pela MESMA conta. O percentual em vigor sai de
 * `percentualDaTaxaDoCartao` (`lib/cobranca/configuracao.ts`).
 */
export const TAXA_DO_CARTAO_PADRAO = 5;
export const TAXA_DO_CARTAO_MAXIMA = 30;

/** De 0 a 30, com até duas casas ("4.98"). `null` = não é uma taxa. */
export function taxaDoCartaoValida(n: number): number | null {
  if (!Number.isFinite(n) || n < 0 || n > TAXA_DO_CARTAO_MAXIMA) return null;
  return Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? Math.round(n * 100) / 100 : null;
}

/** R$ 500,00 a 5% = R$ 525,00. Em inteiros: a taxa vira pontos-base antes da conta. */
export function valorNoCartao(precoCents: number, percentual: number): number {
  return Math.round((precoCents * (10_000 + Math.round(percentual * 100))) / 10_000);
}
