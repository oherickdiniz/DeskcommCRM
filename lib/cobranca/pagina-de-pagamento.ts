/**
 * O ENDEREÇO DA PÁGINA DE PAGAMENTO do Mercado Pago (`/cobranca/pagar/<token>`).
 *
 * Um checkout do Mercado Pago tem UM preço, e aqui o cartão custa mais que o Pix:
 * quem mostra os dois preços é a nossa página. O link vai por e-mail e WhatsApp a
 * quem paga, sem login, então o token se prova sozinho: a empresa, o que se paga
 * (mensalidade ou ajuste de upgrade) e um HMAC com o segredo dos avisos. Ele não
 * carrega valor nenhum — o preço é sempre lido do banco na hora — e não dá acesso
 * ao sistema: quem o tem vê o nome da empresa e o valor, e pode pagar.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type TipoDaPagina = "mensalidade" | "ajuste";

const TOKEN = /^([0-9a-f]{32})\.([ma])\.([A-Za-z0-9_-]{32})$/;

function carimbo(segredo: string, texto: string): string {
  return createHmac("sha256", segredo).update(`mercadopago-v1\0${texto}`).digest("base64url").slice(0, 32);
}

function confere(recebido: string, esperado: string): boolean {
  const [a, b] = [Buffer.from(recebido), Buffer.from(esperado)];
  return a.length === b.length && timingSafeEqual(a, b);
}

const semTracos = (uuid: string) => uuid.replaceAll("-", "").toLowerCase();
const comTracos = (h: string) => `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;

export function tokenDaPagina(orgId: string, tipo: TipoDaPagina, segredo: string): string {
  const base = `${semTracos(orgId)}.${tipo === "mensalidade" ? "m" : "a"}`;
  return `${base}.${carimbo(segredo, `pagina\0${base}`)}`;
}

export function lerTokenDaPagina(token: string, segredo: string): { orgId: string; tipo: TipoDaPagina } | null {
  const m = TOKEN.exec(token);
  if (!m || !confere(m[3]!, carimbo(segredo, `pagina\0${m[1]}.${m[2]}`))) return null;
  return { orgId: comTracos(m[1]!), tipo: m[2] === "m" ? "mensalidade" : "ajuste" };
}

/** O que autentica o aviso de UMA empresa. Vai na URL dela; o segredo da instalação, nunca. */
export function carimboDoAviso(orgId: string, segredo: string): string {
  return carimbo(segredo, `aviso\0${semTracos(orgId)}`);
}

export function carimboDoAvisoConfere(recebido: string, orgId: string, segredo: string): boolean {
  return confere(recebido, carimboDoAviso(orgId, segredo));
}
