/**
 * O ADAPTADOR DO MERCADO PAGO da cobrança do revendedor.
 *
 * Por que existe ao lado do Asaas: Pix e cartão com preços DIFERENTES (o cartão
 * leva uma taxa), pagos na NOSSA página (checkout transparente). A assinatura do
 * Mercado Pago só cobra cartão e um preço só. Então a assinatura é nossa, e a dele é só um MEIO de
 * pagar os períodos dela, ao lado do Pix:
 *
 * - **A assinatura é nossa e cabe na referência** (`provedor_assinatura_id`):
 *   `mp.<id>.<n>.<mes|ano>.<desde>.<ate>.<dia>[.<c|r|p><cartão>-<contadas>][.x]` —
 *   quantos períodos já foram pagos, o último período pago (dias civis de São Paulo),
 *   o dia de vencimento, a cobrança automática no cartão e se terminou.
 *   `lerSituacao` lê no provedor SÓ a cobrança seguinte e a última paga, e devolve a
 *   referência avançada. Por isso a busca do provedor, que só alcança 12 meses, basta
 *   também para plano anual.
 * - **Cada cobrança tem referência própria** (`external_reference`):
 *   `crm-<empresa>-<id>-<n>`. Dois pagamentos aprovados na mesma referência são
 *   pagamento em dobro (`assinaturasVivas: 2`, que a Visão geral mostra).
 * - **O checkout é a página `/cobranca/pagar/<token>`**: o Pix sai como QR Code
 *   (`criarPix`), e o cartão é digitado nos campos do Mercado Pago (iframes do
 *   MercadoPago.js). Aqui só chega um código de uso único, nunca o número. Quem paga
 *   não precisa ter conta no Mercado Pago.
 * - **O cartão da mensalidade é automático** (`/preapproval`, a assinatura deles):
 *   cada cobrança aprovada paga um período da NOSSA assinatura, e a referência guarda
 *   quantas já foram contadas. Existe no máximo UMA cobrança automática por empresa.
 *   Criá-la já compromete o cartão e o provedor não aceita chave de idempotência ali:
 *   por isso a referência leva antes uma RESERVA (`reservaDeCartao`), que tranca o
 *   clique duplo; e se a resposta se perder, a leitura acha a assinatura criada
 *   (`acharCartao`) em vez de deixar uma cobrança que ninguém conta.
 *   Assinatura não aceita `notification_url`: quem descobre a cobrança é a releitura
 *   ("Já paguei" e o cron).
 *
 * Regras, cada uma com caso em mercadopago.test.ts:
 * - A credencial é `<teste|producao>:<Access Token>`: o começo do token não diz mais
 *   o ambiente (o de teste também pode começar com APP_USR-), então a tela pergunta.
 *   Em produção, pagamento com `live_mode: false` nunca conta.
 * - O Access Token só vai no `Authorization`; `ErroDoProvedor` leva status e código.
 * - O aviso é autenticado pela URL que nós registramos em cada cobrança, com um
 *   carimbo por empresa: a assinatura `x-signature` exigiria copiar à mão um segundo
 *   segredo do painel. Ele só acorda a releitura, como em todo provedor.
 */
import { createHash, randomBytes } from "node:crypto";

import { z } from "zod";

import { carimboDoAviso, carimboDoAvisoConfere, tokenDaPagina, type TipoDaPagina } from "@/lib/cobranca/pagina-de-pagamento";
import { valorNoCartao } from "@/lib/cobranca/taxa-do-cartao";
import { MOEDAS_DO_MERCADO_PAGO, type Intervalo } from "@/lib/cobranca/vocabulario";
import { logger } from "@/lib/logger";

import { ErroDoProvedor, type AdaptadorDeCobranca, type Modo, type SinalDoWebhook, type Situacao } from "./contrato";
import { dataCivilEmSaoPaulo, fimDoDiaEmSaoPaulo } from "./efi";

export const MERCADO_PAGO_API_BASE = "https://api.mercadopago.com";

const TENTATIVAS = 3;
const ESPERA_MAXIMA_MS = 5_000;
const TEMPO_LIMITE_MS = 20_000;
const DIA_MS = 86_400_000;
/** O mesmo pedido de Pix dentro desta janela devolve o mesmo QR Code. */
const JANELA_DO_PIX_MS = 30 * 60_000;
/** Contada do começo da janela: o QR Code vale de 1h a 1h30 (o provedor exige ao menos 30 minutos). */
const VALIDADE_DO_PIX_MS = 90 * 60_000;
/** Uma reserva mais nova que isto é um cadastro em andamento (o POST leva até 20 s). */
const RESERVA_EM_ANDAMENTO_MS = 2 * 60_000;
/** A próxima mensalidade aparece para pagar a partir de 10 dias antes. */
const ANTECEDENCIA_DO_LINK_MS = 10 * DIA_MS;
/** O Mercado Pago cobra ao longo do dia: sem recusa, a cobrança do cartão só conta como atrasada depois disto. */
const FOLGA_DO_CARTAO_MS = 2 * DIA_MS;
/** Página de `/authorized_payments/search`; o teto cobre mais de 12 anos de mensalidades. */
const COBRANCAS_POR_PAGINA = 15;
const PAGINAS_DE_COBRANCAS = 10;
const ASSINATURAS_POR_PAGINA = 50;
const PAGINAS_DE_ASSINATURAS = 20;
const HOSTS_DE_LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const CODIGO_SEGURO = /^[A-Za-z0-9_.:-]{1,80}$/;
const CREDENCIAL = /^(teste|producao):((?:APP_USR|TEST)-[A-Za-z0-9_-]{10,250})$/;
const REF_DA_ORG = /^org:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const REF_DA_ASSINATURA = /^mp\.([a-z0-9]{6,12})\.(\d{1,4})\.(mes|ano)\.(0|\d{8})\.(0|\d{8})\.(\d{1,2})(?:\.([crp])([A-Za-z0-9]{8,64})-(\d{1,4}))?(\.x)?$/;
const ID_DO_CARTAO = /^[A-Za-z0-9]{8,64}$/;
/** O id do provedor é hexadecimal: "novo" nunca é o começo de um. */
const RESERVA = /^novo([0-9a-z]{6,12})$/;
const REF_DO_AJUSTE = /^crm-aj-[0-9a-f]{32}$/;
const UUID = z.string().uuid();

export interface CredencialDoMercadoPago {
  readonly modo: Modo;
  readonly token: string;
}

export function credencialDoMercadoPago(chave: string): CredencialDoMercadoPago | null {
  const m = CREDENCIAL.exec(chave.trim());
  return m ? { modo: m[1] === "producao" ? "producao" : "teste", token: m[2]! } : null;
}

export function modoDaChaveMercadoPago(chave: string): Modo | null {
  return credencialDoMercadoPago(chave)?.modo ?? null;
}

// ── A assinatura, na referência ─────────────────────────────────────────────

export interface AssinaturaDoMercadoPago {
  readonly id: string;
  /** Períodos já pagos; é também o número da próxima cobrança. */
  readonly pagos: number;
  readonly intervalo: Intervalo;
  /** Início do último período pago (AAAAMMDD), ou "0". */
  readonly desde: string;
  /** Fim do último período pago; sem nenhum pago, o fim do teste grátis. "0" = não há. */
  readonly ate: string;
  /** O dia do mês do vencimento: 31 vira 28 em fevereiro e volta a 31 em março. */
  readonly dia: number;
  /** A cobrança automática no cartão, quando já se cadastrou uma. */
  readonly cartao?: CartaoAutomatico;
  readonly encerrada: boolean;
}

export interface CartaoAutomatico {
  /** O id da assinatura no Mercado Pago (`/preapproval/{id}`), ou a reserva de um cadastro em andamento. */
  readonly id: string;
  /** `ativo`: cobra sozinho. `recusado`: ativo, mas a cobrança não passou. `parado`: em cadastro, pausado ou encerrado. */
  readonly estado: "ativo" | "recusado" | "parado";
  /** Quantas cobranças aprovadas dele já viraram período pago. */
  readonly contadas: number;
}
const LETRA = { ativo: "c", recusado: "r", parado: "p" } as const;
const ESTADO_DA_LETRA: Record<string, CartaoAutomatico["estado"]> = { c: "ativo", r: "recusado", p: "parado" };

export function lerAssinatura(ref: string | null | undefined): AssinaturaDoMercadoPago | null {
  const m = ref ? REF_DA_ASSINATURA.exec(ref) : null;
  if (!m) return null;
  return {
    id: m[1]!, pagos: Number(m[2]), intervalo: m[3] === "ano" ? "ano" : "mes",
    desde: m[4]!, ate: m[5]!, dia: Number(m[6]),
    ...(m[8] ? { cartao: { id: m[8], estado: ESTADO_DA_LETRA[m[7]!]!, contadas: Number(m[9]) } } : {}),
    encerrada: m[10] !== undefined,
  };
}

export function escreverAssinatura(a: AssinaturaDoMercadoPago): string {
  const cartao = a.cartao ? `.${LETRA[a.cartao.estado]}${a.cartao.id}-${a.cartao.contadas}` : "";
  return `mp.${a.id}.${a.pagos}.${a.intervalo}.${a.desde}.${a.ate}.${a.dia}${cartao}${a.encerrada ? ".x" : ""}`;
}

/** A assinatura tem uma cobrança automática no cartão que pode entrar a qualquer hora. */
export function esperaCobrancaNoCartao(ref: string | null | undefined): boolean {
  const a = lerAssinatura(ref);
  return a !== null && a.cartao !== undefined && !a.encerrada;
}

/** A `external_reference` da próxima cobrança da assinatura (até 64: letras, números, `-` e `_`). */
export function referenciaDaCobranca(orgId: string, a: Pick<AssinaturaDoMercadoPago, "id">, n: number): string {
  return `crm-${orgId.replaceAll("-", "")}-${a.id}-${n}`;
}

export const referenciaDoAjuste = (chave: string) => `crm-aj-${chave.replaceAll("-", "").toLowerCase()}`;

const compacta = (d: Date) => dataCivilEmSaoPaulo(d).replaceAll("-", "");
const fimDoDia = (c: string): Date | null =>
  c === "0" ? null : fimDoDiaEmSaoPaulo(`${c.slice(0, 4)}-${c.slice(4, 6)}-${c.slice(6)}`);

function somarPeriodo(c: string, intervalo: Intervalo, dia: number): string {
  const total = Number(c.slice(0, 4)) * 12 + Number(c.slice(4, 6)) - 1 + (intervalo === "ano" ? 12 : 1);
  const [ano, mes] = [Math.floor(total / 12), (total % 12) + 1];
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${ano}${String(mes).padStart(2, "0")}${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

/** O lugar do cartão que se vai cadastrar, gravado ANTES de pedir ao provedor. */
export const reservaDeCartao = (agora: Date): CartaoAutomatico => ({ id: `novo${agora.getTime().toString(36)}`, estado: "parado", contadas: 0 });

/** Outra aba (ou outro clique) está cadastrando um cartão neste momento. */
export function cadastroEmAndamento(a: AssinaturaDoMercadoPago, agora: Date): boolean {
  const m = RESERVA.exec(a.cartao?.id ?? "");
  return m !== null && agora.getTime() - parseInt(m[1]!, 36) < RESERVA_EM_ANDAMENTO_MS;
}

/** Dá para pagar agora: nada pago ainda, vencida, ou a 10 dias de vencer. */
export function horaDePagar(a: AssinaturaDoMercadoPago, agora: Date): boolean {
  const fim = fimDoDia(a.ate);
  return a.pagos === 0 || fim === null || fim.getTime() - agora.getTime() <= ANTECEDENCIA_DO_LINK_MS;
}

/** Até quando está pago (ou até quando vai o teste, se nada foi pago). */
export const vencimentoDe = (a: AssinaturaDoMercadoPago): Date | null => fimDoDia(a.ate);

/**
 * Quando o cartão cadastrado agora faz a primeira cobrança: no começo do último dia
 * já pago (ou do teste grátis), ou `null` = já, porque não há dia pago pela frente.
 */
export function primeiraCobrancaDoCartao(a: AssinaturaDoMercadoPago, agora: Date): Date | null {
  const fim = fimDoDia(a.ate);
  if (fim === null) return null;
  const inicio = new Date(fim.getTime() - DIA_MS + 5 * 60_000);
  return inicio > agora ? inicio : null;
}

/**
 * O período que um pagamento compra. Pagou antes do fim do teste ou do vencimento:
 * começa onde o anterior acaba (ninguém perde dias). Pagou atrasado dentro da
 * tolerância: também, porque usou esses dias. Pagou depois dela: a empresa esteve
 * suspensa, então começa no dia do pagamento.
 */
export function avancar(a: AssinaturaDoMercadoPago, aprovadoEm: Date, toleranciaDias: number): AssinaturaDoMercadoPago {
  const pago = compacta(aprovadoEm);
  const fim = fimDoDia(a.ate);
  const segue = fim !== null && (a.pagos === 0 ? a.ate > pago : aprovadoEm.getTime() <= fim.getTime() + toleranciaDias * DIA_MS);
  const desde = segue ? a.ate : pago;
  const dia = segue && a.pagos > 0 ? a.dia : Number(desde.slice(6));
  return { ...a, pagos: a.pagos + 1, desde, ate: somarPeriodo(desde, a.intervalo, dia), dia };
}

// ── As respostas do provedor: só o que é usado ───────────────────────────────

const pagamento = z.object({
  status: z.string(),
  live_mode: z.boolean().nullish(),
  date_approved: z.string().nullish(),
  date_created: z.string().nullish(),
});
type Pagamento = z.infer<typeof pagamento>;
const busca = z.object({ results: z.array(pagamento) });
const usuario = z.object({ site_id: z.string().nullish(), tags: z.array(z.string()).nullish() });
const pixCriado = z.object({
  point_of_interaction: z.object({
    transaction_data: z.object({ qr_code: z.string().min(20).max(1000), qr_code_base64: z.string().regex(/^[A-Za-z0-9+/=]{100,}$/).nullish() }),
  }),
});
const assinaturasAchadas = z.object({
  paging: z.object({ total: z.number() }).nullish(),
  results: z.array(z.object({ id: z.string(), external_reference: z.string().nullish() })),
});
const assinaturaNoCartao = z.object({ id: z.string().regex(ID_DO_CARTAO), status: z.string(), date_created: z.string().nullish() });
const cobrancasDoCartao = z.object({
  paging: z.object({ total: z.number() }).nullish(),
  results: z.array(z.object({
    debit_date: z.string().nullish(),
    date_created: z.string().nullish(),
    payment: z.object({ status: z.string().nullish() }).nullish(),
  })),
});

/** Dinheiro que entrou e ficou. Em disputa ainda não foi devolvido. */
const PAGO = new Set(["approved", "in_mediation"]);
const DEVOLVIDO = new Set(["refunded", "charged_back"]);

function ler<T>(schema: z.ZodType<T>, dados: unknown): T {
  const lido = schema.safeParse(dados);
  if (!lido.success) throw new ErroDoProvedor(200, "resposta_invalida", false);
  return lido.data;
}

/** `error` é identificador; `message` é texto livre e só passa se for um identificador. */
export function erroDoMercadoPago(status: number, corpo: unknown): ErroDoProvedor {
  const c = corpo !== null && typeof corpo === "object" ? (corpo as Record<string, unknown>) : {};
  const codigo = [c.error, c.code, c.message].find((v): v is string => typeof v === "string" && CODIGO_SEGURO.test(v));
  // A conta não tem chave Pix cadastrada: o provedor só conta isso no texto ou no código da causa.
  if (status === 400 && /13253|without key enabled/i.test(JSON.stringify([c.message, c.cause]))) return new ErroDoProvedor(400, "forma_indisponivel", false);
  if (status === 401) return new ErroDoProvedor(401, "chave_invalida", false, true);
  if (status === 403) return new ErroDoProvedor(403, codigo ?? "sem_permissao", false, true);
  if (status === 429) return new ErroDoProvedor(429, "rate_limit", true);
  if (status >= 500) return new ErroDoProvedor(status, "provedor_fora", true);
  return new ErroDoProvedor(status, codigo ?? (status === 404 ? "nao_encontrado" : "recusado"), false);
}

const chaveDoPedido = (corpo: Record<string, unknown>): string => createHash("sha256").update(JSON.stringify(corpo)).digest("hex");

function exigirReal(plano: { moeda: string }): void {
  if (!(MOEDAS_DO_MERCADO_PAGO as readonly string[]).includes(plano.moeda)) {
    throw new ErroDoProvedor(null, "moeda_nao_suportada", false);
  }
}

export interface DependenciasDoMercadoPago {
  lerChave: () => Promise<string | null>;
  fetch?: typeof fetch;
  /** Só loopback (o dublê do e2e), e então só credencial de teste. */
  baseUrl?: string;
  esperar?: (ms: number) => Promise<void>;
  agora?: () => Date;
  marca: string;
  urlPublica: string | null;
  lerSegredo: () => Promise<string | null>;
  /** A tolerância da régua: até ela, pagar atrasado não muda o dia do vencimento. */
  tolerancia: () => Promise<number>;
  /** O acréscimo do cartão (%), para a troca de plano mudar o valor da cobrança automática. */
  percentual: () => Promise<number>;
}

export interface AdaptadorDoMercadoPago extends AdaptadorDeCobranca {
  /** O QR Code de UMA cobrança. O mesmo pedido, dentro de meia hora, devolve o mesmo Pix. */
  criarPix(p: CobrancaAvulsa): Promise<{ copiaECola: string; imagem: string | null; expiraEm: Date }>;
  /** Um pagamento só no cartão, em 1x (o ajuste do upgrade). `false` = o cartão foi recusado. */
  cobrarNoCartao(p: CobrancaAvulsa & { cartao: string; metodo: string }): Promise<boolean>;
  /** Começa a cobrança automática, com o cartão já digitado. Grave a reserva ANTES (`reservaDeCartao`). */
  criarCobrancaNoCartao(p: {
    orgId: string;
    assinatura: AssinaturaDoMercadoPago;
    titulo: string;
    valorCents: number;
    email: string;
    cartao: string;
    urlDeVolta: string;
  }): Promise<string>;
  /** Troca o cartão de uma cobrança automática que está em dia; se o novo não passar, o antigo continua. */
  trocarCartao(p: { id: string; cartao: string; valorCents: number }): Promise<void>;
  /** Encerra a cobrança automática de vez. Só volta sem erro se o Mercado Pago disser que ela acabou. */
  encerrarCartao(a: AssinaturaDoMercadoPago): Promise<void>;
}

export interface CobrancaAvulsa {
  readonly orgId: string;
  readonly referencia: string;
  readonly titulo: string;
  readonly valorCents: number;
  readonly email: string;
  /** CPF (11) ou CNPJ (14), já conferido. Vai ao provedor; não é guardado aqui. */
  readonly documento: string;
}

export function criarAdaptadorMercadoPago(dep: DependenciasDoMercadoPago): AdaptadorDoMercadoPago {
  if (dep.baseUrl !== undefined && !(URL.canParse(dep.baseUrl) && HOSTS_DE_LOOPBACK.has(new URL(dep.baseUrl).hostname))) {
    throw new Error("base da API do Mercado Pago recusada: só a oficial ou loopback");
  }
  const buscar = dep.fetch ?? fetch;
  const esperar = dep.esperar ?? ((ms: number) => new Promise<void>((pronto) => setTimeout(pronto, ms)));
  const agora = dep.agora ?? (() => new Date());

  async function credencial(): Promise<CredencialDoMercadoPago> {
    const chave = await dep.lerChave();
    const c = chave === null ? null : credencialDoMercadoPago(chave);
    if (c === null) throw new ErroDoProvedor(null, "sem_chave", false, true);
    if (dep.baseUrl !== undefined && c.modo === "producao") {
      throw new ErroDoProvedor(null, "chave_real_fora_do_mercado_pago", false, true);
    }
    return c;
  }

  /**
   * GET e PUT (que grava sempre o mesmo valor) repetem em transitório, e o POST com
   * chave de idempotência também; sem ela, só em 429, que é recusa antes de processar.
   */
  async function chamar(metodo: "GET" | "POST" | "PUT", caminho: string, corpo?: Record<string, unknown>, idempotencia?: string): Promise<unknown> {
    const { token } = await credencial();
    const base = (dep.baseUrl ?? MERCADO_PAGO_API_BASE).replace(/\/+$/, "");
    for (let tentativa = 1; ; tentativa += 1) {
      let erro: ErroDoProvedor;
      let pedida: string | null = null;
      try {
        const r = await buscar(`${base}${caminho}`, {
          method: metodo,
          headers: {
            authorization: `Bearer ${token}`,
            accept: "application/json",
            "user-agent": `cobranca-do-revendedor/${dep.marca}`,
            ...(corpo === undefined ? {} : { "content-type": "application/json" }),
            ...(idempotencia === undefined ? {} : { "x-idempotency-key": idempotencia }),
          },
          body: corpo === undefined ? undefined : JSON.stringify(corpo),
          cache: "no-store",
          signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
        });
        const lido: unknown = await r.json().catch(() => null);
        if (r.ok) return lido;
        erro = erroDoMercadoPago(r.status, lido);
        pedida = r.headers.get("retry-after");
      } catch {
        erro = new ErroDoProvedor(null, "sem_resposta", true);
      }
      const repetivel = metodo === "POST" && idempotencia === undefined ? erro.status === 429 : erro.transitorio;
      if (tentativa >= TENTATIVAS || !repetivel) throw erro;
      logger.warn("cobranca.mercadopago.nova_tentativa", { status: erro.status, codigo: erro.codigo, tentativa });
      const ms = pedida !== null && /^\d+$/.test(pedida) ? Number(pedida) * 1000 : 500 * 2 ** (tentativa - 1);
      await esperar(Math.min(ms, ESPERA_MAXIMA_MS));
    }
  }

  function uuidDaOrg(id: string): string {
    const lido = UUID.safeParse(id);
    if (!lido.success) throw new ErroDoProvedor(null, "org_invalida", false);
    return lido.data.toLowerCase();
  }

  async function urlDaPagina(orgId: string, tipo: TipoDaPagina): Promise<string> {
    const segredo = await dep.lerSegredo();
    const publica = dep.urlPublica?.trim().replace(/\/+$/, "") ?? "";
    if (segredo === null || !URL.canParse(publica)) throw new ErroDoProvedor(null, "sem_pagina_de_pagamento", false);
    return `${publica}/cobranca/pagar/${tokenDaPagina(orgId, tipo, segredo)}`;
  }

  async function pagamentosDe(referencia: string): Promise<Pagamento[]> {
    const { modo } = await credencial();
    const q = new URLSearchParams({
      external_reference: referencia, sort: "date_created", criteria: "desc",
      range: "date_created", begin_date: "NOW-11MONTHS", end_date: "NOW", limit: "50",
    });
    const { results } = ler(busca, await chamar("GET", `/v1/payments/search?${q}`));
    return modo === "producao" ? results.filter((p) => p.live_mode !== false) : results;
  }

  /** O que Pix e cartão avulso têm em comum: quem paga, quanto, e a quem avisar. */
  async function corpoDoPagamento(p: CobrancaAvulsa): Promise<Record<string, unknown>> {
    const segredo = await dep.lerSegredo();
    const publica = dep.urlPublica?.trim().replace(/\/+$/, "") ?? "";
    if (segredo === null) throw new ErroDoProvedor(null, "sem_pagina_de_pagamento", false);
    const aviso = new URLSearchParams({ source_news: "webhooks", org: `org:${p.orgId}`, carimbo: carimboDoAviso(p.orgId, segredo) });
    return {
      transaction_amount: p.valorCents / 100,
      description: p.titulo.slice(0, 200),
      external_reference: p.referencia,
      notification_url: `${publica}/api/v1/webhooks/cobranca/mercadopago?${aviso}`,
      payer: { email: p.email, identification: { type: p.documento.length === 11 ? "CPF" : "CNPJ", number: p.documento } },
    };
  }

  /**
   * A cobrança automática que ficou viva no provedor sem a referência saber o id: a
   * resposta do cadastro se perdeu. A busca não filtra por `external_reference`; por
   * isso percorre as ativas, das mais novas para as mais antigas.
   */
  async function acharCartao(a: AssinaturaDoMercadoPago): Promise<string | null> {
    let lidas = 0;
    for (let pagina = 0; pagina < PAGINAS_DE_ASSINATURAS; pagina += 1) {
      const q = new URLSearchParams({ status: "authorized", sort: "date_created:desc", limit: String(ASSINATURAS_POR_PAGINA), offset: String(lidas) });
      const { results, paging } = ler(assinaturasAchadas, await chamar("GET", `/preapproval/search?${q}`));
      const achada = results.find((x) => x.external_reference?.endsWith(`-${a.id}-cartao`));
      if (achada) return ID_DO_CARTAO.test(achada.id) ? achada.id : null;
      lidas += results.length;
      if (results.length === 0 || lidas >= (paging?.total ?? 0)) return null;
    }
    // Não dá para afirmar que não existe: melhor erro que uma cobrança esquecida.
    throw new ErroDoProvedor(200, "assinaturas_demais", false);
  }
  /** O id de verdade; `null` = o cadastro não chegou a existir no provedor. */
  const idDoCartao = async (a: AssinaturaDoMercadoPago): Promise<string | null> =>
    a.cartao === undefined ? null : RESERVA.test(a.cartao.id) ? acharCartao(a) : a.cartao.id;

  const lerCartao = async (id: string) => ler(assinaturaNoCartao, await chamar("GET", `/preapproval/${id}`));

  /** Todas as cobranças que o cartão automático já fez, da mais antiga à mais nova. */
  async function cobrancasDe(id: string): Promise<Array<{ status: string; em: number }>> {
    const todas: Array<{ status: string; em: number }> = [];
    for (let pagina = 0; pagina < PAGINAS_DE_COBRANCAS; pagina += 1) {
      const q = new URLSearchParams({ preapproval_id: id, limit: String(COBRANCAS_POR_PAGINA), offset: String(todas.length) });
      const { results, paging } = ler(cobrancasDoCartao, await chamar("GET", `/authorized_payments/search?${q}`));
      todas.push(...results.map((x) => ({ status: x.payment?.status ?? "", em: Date.parse(x.debit_date ?? x.date_created ?? "") })));
      if (results.length === 0 || todas.length >= (paging?.total ?? 0)) break;
    }
    if (todas.some((x) => PAGO.has(x.status) && !Number.isFinite(x.em))) throw new ErroDoProvedor(200, "resposta_invalida", false);
    return todas.sort((x, y) => (x.em || 0) - (y.em || 0));
  }

  /**
   * A assinatura com o que o cartão automático pagou (ou devolveu) desde a última leitura.
   * `coberta`: o cartão foi cadastrado antes do vencimento e nada foi recusado, então a
   * cobrança deste período está a caminho. Quem cadastrou já devendo segue devendo até pagar.
   */
  async function comOCartao(a: AssinaturaDoMercadoPago, c: CartaoAutomatico): Promise<{ a: AssinaturaDoMercadoPago; coberta: boolean }> {
    const id = await idDoCartao(a);
    if (id === null) return { a, coberta: false };
    const [lido, cobrancas, tolerancia] = await Promise.all([lerCartao(id), cobrancasDe(id), dep.tolerancia()]);
    const pagas = cobrancas.filter((x) => PAGO.has(x.status));
    let r = a;
    // ponytail: estorno e cobrança nova entre duas leituras se anulam; as leituras são de horas, as cobranças, de um mês.
    pagas.slice(c.contadas).forEach((x, i) => {
      // A 1ª cobrança define o dia do Mercado Pago. Manter o vencimento antigo deixaria
      // todo mês seguinte "atrasado" pelos mesmos dias: atrasada, ela recomeça o período.
      r = avancar(r, new Date(x.em), c.contadas + i === 0 ? 0 : tolerancia);
    });
    if (pagas.length < c.contadas && r.pagos > 0) r = { ...r, pagos: r.pagos - 1, ate: r.desde, desde: "0" };

    const ultima = cobrancas.filter((x) => x.status !== "").at(-1);
    const fim = fimDoDia(r.ate)?.getTime() ?? 0;
    const cadastro = Date.parse(lido.date_created ?? "") || 0;
    const devidaDesde = Math.max(fim, cadastro);
    const recusado = ultima?.status === "rejected" || (devidaDesde > 0 && agora().getTime() - devidaDesde > FOLGA_DO_CARTAO_MS);
    const estado = lido.status !== "authorized" ? "parado" : recusado ? "recusado" : "ativo";
    return { a: { ...r, cartao: { id, estado, contadas: pagas.length } }, coberta: estado === "ativo" && cadastro <= fim };
  }

  const adaptador: AdaptadorDoMercadoPago = {
    id: "mercadopago",

    async testarChave(opcoes) {
      const chave = await dep.lerChave();
      const c = chave === null ? null : credencialDoMercadoPago(chave);
      if (c === null) return { ok: false, motivo: "chave_invalida" };
      if (
        (opcoes?.modoExigido !== undefined && opcoes.modoExigido !== c.modo) ||
        (c.modo === "producao" && (dep.baseUrl !== undefined || c.token.startsWith("TEST-")))
      ) {
        return { ok: false, motivo: "modo_divergente", modo: c.modo };
      }
      try {
        const eu = ler(usuario, await chamar("GET", "/users/me"));
        // Conta de outro país não cobra em real.
        if (eu.site_id && eu.site_id !== "MLB") return { ok: false, motivo: "chave_invalida" };
        if (c.modo === "producao" && eu.tags?.includes("test_user")) return { ok: false, motivo: "modo_divergente", modo: "teste" };
        return { ok: true, modo: c.modo };
      } catch (e) {
        if (!(e instanceof ErroDoProvedor)) throw e;
        if (e.status === 403) return { ok: false, motivo: "sem_permissao" };
        return { ok: false, motivo: e.transitorio ? "provedor_fora" : "chave_invalida" };
      }
    },

    /**
     * Nada a cadastrar no painel: a URL do aviso viaja em cada cobrança. O segredo é
     * REUSADO, porque assina também o link de pagamento que já foi por e-mail.
     */
    async prepararWebhook() {
      const segredo = (await dep.lerSegredo()) ?? randomBytes(32).toString("base64url");
      return { segredo, confirmar: async () => {}, desfazer: async () => {} };
    },
    async removerWebhooks() {
      return 0;
    },
    /** Com a referência de quem tem cartão automático, confere que a cobrança dele está NESTA conta. */
    async clienteExiste(clienteRef) {
      const cartao = lerAssinatura(clienteRef)?.cartao;
      if (!cartao || RESERVA.test(cartao.id)) return REF_DA_ORG.test(clienteRef) || lerAssinatura(clienteRef) !== null;
      try {
        await lerCartao(cartao.id);
        return true;
      } catch (e) {
        if (e instanceof ErroDoProvedor && (e.status === 404 || e.status === 403)) return false;
        throw e;
      }
    },
    verificarWebhook: verificarWebhookMercadoPago,
    async garantirCliente(org) {
      return `org:${uuidDaOrg(org.id)}`;
    },

    async iniciarAssinatura(p) {
      exigirReal(p.plano);
      const orgId = uuidDaOrg(p.orgId);
      const instante = agora();
      return {
        url: await urlDaPagina(orgId, "mensalidade"),
        expiraEm: null,
        assinaturaRef: escreverAssinatura({
          id: instante.getTime().toString(36), pagos: 0, intervalo: p.plano.intervalo, desde: "0",
          ate: p.trialAte !== null && p.trialAte > instante ? compacta(p.trialAte) : "0", dia: 0, encerrada: false,
        }),
        sessaoId: null,
      };
    },

    async iniciarAjusteProporcional(p) {
      exigirReal(p.plano);
      return { pagamentoRef: referenciaDoAjuste(uuidDaOrg(p.chaveIdempotencia)), url: await urlDaPagina(uuidDaOrg(p.orgId), "ajuste") };
    },

    async lerPagamentoProporcional(pagamentoRef) {
      if (!REF_DO_AJUSTE.test(pagamentoRef)) throw new ErroDoProvedor(422, "ajuste_de_outro_provedor", false);
      return (await pagamentosDe(pagamentoRef)).some((x) => PAGO.has(x.status)) ? "pago" : "pendente";
    },

    /**
     * O ajuste morre quando sai da linha: a página de pagamento relê o banco a cada
     * clique e não cobra ajuste que não está mais lá. ponytail: um QR Code já aberto
     * na aba de quem desistiu ainda aceita pagamento até vencer (1h30).
     */
    async expirarSessao(sessaoId) {
      if (!REF_DO_AJUSTE.test(sessaoId)) throw new ErroDoProvedor(422, "sessao_de_outro_provedor", false);
    },

    async lerSituacao(p) {
      const orgId = uuidDaOrg(p.organizacao);
      let a = lerAssinatura(p.assinaturaRef);
      if (a === null) return situacao(null, { vivas: 0, link: null, cancelaNoFim: false, agora: agora() });

      const proxima = (await pagamentosDe(referenciaDaCobranca(orgId, a, a.pagos))).filter((x) => PAGO.has(x.status));
      if (a.encerrada) {
        // Encerrada não reabre: a referência fica como estava, e o pagamento vira aviso ao dono.
        const pagou = proxima.length > 0 || (a.cartao !== undefined && (await comOCartao(a, a.cartao)).a.cartao!.contadas > a.cartao.contadas);
        return { ...situacao(a, { vivas: 0, link: null, cancelaNoFim: false, agora: agora() }), pagamentoSemAssinaturaViva: pagou };
      }
      let emDobro = false;
      if (proxima.length > 0) {
        // O primeiro a aprovar é o que vale; os outros são o mesmo mês pago de novo.
        const datas = proxima.map((x) => Date.parse(x.date_approved ?? x.date_created ?? "")).filter(Number.isFinite);
        if (datas.length === 0) throw new ErroDoProvedor(200, "resposta_invalida", false);
        a = avancar(a, new Date(Math.min(...datas)), await dep.tolerancia());
        emDobro = proxima.length > 1;
      } else if (a.pagos > 0) {
        const ultima = await pagamentosDe(referenciaDaCobranca(orgId, a, a.pagos - 1));
        const validos = ultima.filter((x) => PAGO.has(x.status)).length;
        emDobro = validos > 1;
        // Devolvido ou contestado, sem outro pagamento no lugar: o período volta a ser devido.
        if (validos === 0 && ultima.some((x) => DEVOLVIDO.has(x.status))) {
          a = { ...a, pagos: a.pagos - 1, ate: a.desde, desde: "0" };
        }
      }

      // Depois do Pix: os dois podem ter entrado entre duas leituras, e cada um paga um período.
      let coberta = false;
      if (a.cartao) ({ a, coberta } = await comOCartao(a, a.cartao));

      const instante = agora();
      const fim = fimDoDia(a.ate);
      const cancelaNoFim = p.cancelaNoFim === true;
      // Sem assinatura no provedor, "cancelar no fim" é a marca da linha: acabou o
      // período pago (ou nada foi pago), a assinatura termina aqui.
      if (cancelaNoFim && (a.pagos === 0 || fim === null || fim <= instante)) {
        return situacao({ ...a, encerrada: true }, { vivas: 0, link: null, cancelaNoFim: false, agora: instante });
      }
      // Com o cartão cobrando sozinho não há o que pagar por link; recusado, há.
      const link = horaDePagar(a, instante) && !cancelaNoFim && a.cartao?.estado !== "ativo" ? await urlDaPagina(orgId, "mensalidade") : null;
      return situacao(a, { vivas: emDobro ? 2 : 1, link, cancelaNoFim, agora: instante, coberta });
    },

    /**
     * No link, o preço não mora no provedor: a página cobra o plano gravado (o agendado,
     * senão o atual). No cartão automático, mora: a próxima cobrança já sai no valor novo.
     */
    async trocarPlano(p) {
      exigirReal(p.plano);
      const a = lerAssinatura(p.assinaturaRef);
      const id = a === null ? null : await idDoCartao(a);
      if (a === null || id === null) return;
      // Pausada com o preço velho: morre, e o cliente cadastra o cartão de novo com o preço certo.
      if ((await lerCartao(id)).status !== "authorized") return adaptador.encerrarCartao(a);
      const valor = valorNoCartao(p.plano.precoCents, await dep.percentual());
      await chamar("PUT", `/preapproval/${id}`, { auto_recurring: { transaction_amount: valor / 100, currency_id: "BRL" } });
    },
    /** Quem cancela é a marca da linha, que `lerSituacao` recebe; aqui só o cartão para de ser cobrado. */
    async cancelarNoFim(assinaturaRef) {
      const a = lerAssinatura(assinaturaRef);
      if (a !== null) await adaptador.encerrarCartao(a);
    },
    /** A nossa página: cadastrar, trocar ou parar o cartão. */
    async urlDeGerenciar(p) {
      return urlDaPagina(uuidDaOrg(p.organizacao), "mensalidade");
    },

    async encerrarCartao(a) {
      const id = await idDoCartao(a);
      if (id === null || (await lerCartao(id)).status === "cancelled") return;
      try {
        await chamar("PUT", `/preapproval/${id}`, { status: "cancelled" });
      } catch (e) {
        // A resposta pode ter se perdido com o cancelamento feito: quem decide é a releitura.
        if ((await lerCartao(id)).status !== "cancelled") throw e;
      }
    },

    async criarCobrancaNoCartao(p) {
      const inicio = primeiraCobrancaDoCartao(p.assinatura, agora());
      const criada = ler(
        assinaturaNoCartao,
        await chamar("POST", "/preapproval", {
          reason: p.titulo.slice(0, 60),
          external_reference: `crm-${uuidDaOrg(p.orgId).replaceAll("-", "")}-${p.assinatura.id}-cartao`,
          payer_email: p.email,
          card_token_id: p.cartao,
          back_url: p.urlDeVolta,
          auto_recurring: {
            frequency: p.assinatura.intervalo === "ano" ? 12 : 1,
            frequency_type: "months",
            transaction_amount: p.valorCents / 100,
            currency_id: "BRL",
            ...(inicio === null ? {} : { start_date: inicio.toISOString() }),
          },
          status: "authorized",
        }),
      );
      return criada.id;
    },

    async trocarCartao(p) {
      if (!ID_DO_CARTAO.test(p.id) || RESERVA.test(p.id)) throw new ErroDoProvedor(422, "cartao_de_outro_provedor", false);
      await chamar("PUT", `/preapproval/${p.id}`, {
        card_token_id: p.cartao,
        auto_recurring: { transaction_amount: p.valorCents / 100, currency_id: "BRL" },
      });
    },

    async criarPix(p) {
      const janela = Math.floor(agora().getTime() / JANELA_DO_PIX_MS) * JANELA_DO_PIX_MS;
      // Tudo sai da janela: o mesmo pedido repete o mesmo corpo, com a mesma chave.
      const expiraEm = new Date(janela + VALIDADE_DO_PIX_MS);
      const corpo = {
        ...(await corpoDoPagamento(p)),
        payment_method_id: "pix",
        date_of_expiration: expiraEm.toISOString().replace("Z", "+00:00"),
      };
      const { transaction_data: d } = ler(pixCriado, await chamar("POST", "/v1/payments", corpo, chaveDoPedido(corpo))).point_of_interaction;
      return { copiaECola: d.qr_code, imagem: d.qr_code_base64 ?? null, expiraEm };
    },

    async cobrarNoCartao(p) {
      const corpo = {
        ...(await corpoDoPagamento(p)),
        token: p.cartao, payment_method_id: p.metodo, installments: 1,
        // Aprovado ou recusado na hora: "em análise" deixaria a página sem resposta.
        binary_mode: true,
      };
      return PAGO.has(ler(pagamento, await chamar("POST", "/v1/payments", corpo, chaveDoPedido(corpo))).status);
    },
  };
  return adaptador;
}

function situacao(
  a: AssinaturaDoMercadoPago | null,
  p: { vivas: number; link: string | null; cancelaNoFim: boolean; agora: Date; coberta?: boolean },
): Situacao {
  const jaPagou = a !== null && a.pagos > 0;
  // Sem nada pago, `ate` é o fim do teste grátis, que a linha já guarda: não é período pago.
  const fim = jaPagou ? fimDoDia(a.ate) : null;
  const viva = a !== null && !a.encerrada;
  // O cartão automático cobra ao longo do dia do vencimento: só há atraso se ele não passou.
  const emAtraso = viva && fim !== null && fim <= p.agora && !p.coberta;
  const fimDoTeste = viva && p.coberta && !jaPagou ? fimDoDia(a.ate) : null;
  return {
    assinaturaRef: a === null ? null : escreverAssinatura(a),
    existe: viva && jaPagou,
    assinaturasVivas: p.vivas,
    cancelada: a !== null && a.encerrada,
    cancelaNoFim: p.cancelaNoFim,
    emAtraso,
    vencidaDesde: emAtraso ? fim : null,
    proximoVencimento: fim,
    // O período corre de fim de dia a fim de dia: o mesmo relógio nas duas pontas.
    periodoPagoDesde: jaPagou ? fimDoDia(a.desde) : null,
    jaPagou,
    // Teste grátis com o cartão já cadastrado: a 1ª cobrança sai no último dia dele.
    emTesteNoProvedorAte: fimDoTeste === null ? null : new Date(fimDoTeste.getTime() + FOLGA_DO_CARTAO_MS),
    pagamentoSemAssinaturaViva: false,
    linkDePagamento: p.link,
    precoCents: null,
    statusBruto: a === null ? "sem_assinatura" : [`pagos_${a.pagos}`, a.encerrada ? "encerrada" : null, a.cartao ? `cartao_${a.cartao.estado}` : null, emAtraso ? "em_atraso" : null].filter(Boolean).join(":"),
  };
}

/** Reentrega dentro do minuto é o MESMO aviso; depois dele, mudança nova acorda a leitura de novo. */
const JANELA_DO_AVISO_MS = 60_000;

/** Nunca lança. Quem autentica é o carimbo da empresa na URL que registramos na cobrança. */
export function verificarWebhookMercadoPago(
  corpoCru: string,
  _headers: Headers,
  segredo: string,
  agora: Date,
  url?: URL,
): SinalDoWebhook | null {
  if (!segredo || url === undefined) return null;
  const org = url.searchParams.get("org") ?? "";
  const m = REF_DA_ORG.exec(org);
  if (!m || !carimboDoAvisoConfere(url.searchParams.get("carimbo") ?? "", m[1]!, segredo)) return null;
  let corpo: { type?: unknown; topic?: unknown; data?: { id?: unknown } | null } = {};
  try {
    const lido: unknown = JSON.parse(corpoCru);
    if (lido !== null && typeof lido === "object") corpo = lido;
  } catch {
    // O aviso traz os mesmos dados na URL; corpo vazio não o invalida.
  }
  const id = url.searchParams.get("data.id") ?? url.searchParams.get("id") ?? corpo.data?.id;
  const tipo = url.searchParams.get("type") ?? url.searchParams.get("topic") ?? corpo.type ?? corpo.topic;
  // Sem id legível, o hash do corpo separa um aviso do outro.
  const chave = /^[\w-]{1,64}$/.test(String(id ?? "")) ? String(id) : createHash("sha256").update(corpoCru).digest("hex").slice(0, 32);
  return {
    eventoId: `mp:${chave}:${Math.floor(agora.getTime() / JANELA_DO_AVISO_MS)}`,
    tipo: typeof tipo === "string" && CODIGO_SEGURO.test(tipo) ? tipo : "payment",
    clienteRef: org,
  };
}
