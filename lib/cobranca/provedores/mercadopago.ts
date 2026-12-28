/**
 * O ADAPTADOR DO MERCADO PAGO da cobrança do revendedor.
 *
 * Por que existe ao lado do Asaas: Pix e cartão em 1x com preços DIFERENTES (o
 * cartão leva uma taxa). O Checkout Pro cobra um preço só por checkout, e a
 * assinatura do Mercado Pago só cobra cartão. Então não há assinatura no provedor:
 *
 * - **A assinatura é nossa e cabe na referência** (`provedor_assinatura_id`):
 *   `mp.<id>.<n>.<mes|ano>.<desde>.<ate>.<dia>[.x]` — quantos períodos já foram
 *   pagos, o último período pago (dias civis de São Paulo), o dia de vencimento e
 *   se terminou. `lerSituacao` lê no provedor SÓ a cobrança seguinte e a última
 *   paga, e devolve a referência avançada. Por isso a busca do provedor, que só
 *   alcança 12 meses, basta também para plano anual.
 * - **Cada cobrança tem referência própria** (`external_reference`):
 *   `crm-<empresa>-<id>-<n>`. Dois pagamentos aprovados na mesma referência são
 *   pagamento em dobro (`assinaturasVivas: 2`, que a Visão geral mostra).
 * - **O checkout é a página `/cobranca/pagar/<token>`**, que mostra Pix e cartão e
 *   chama `criarPreferencia` com o preço do banco. A preferência vale 30 minutos.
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
import { MOEDAS_DO_MERCADO_PAGO, type Intervalo } from "@/lib/cobranca/vocabulario";
import { logger } from "@/lib/logger";

import { ErroDoProvedor, type AdaptadorDeCobranca, type Modo, type SinalDoWebhook, type Situacao } from "./contrato";
import { dataCivilEmSaoPaulo, fimDoDiaEmSaoPaulo } from "./efi";

export const MERCADO_PAGO_API_BASE = "https://api.mercadopago.com";
export type FormaDePagamento = "pix" | "cartao";

const TENTATIVAS = 3;
const ESPERA_MAXIMA_MS = 5_000;
const TEMPO_LIMITE_MS = 20_000;
const DIA_MS = 86_400_000;
const VALIDADE_DA_PREFERENCIA_MS = 30 * 60_000;
/** A próxima mensalidade aparece para pagar a partir de 10 dias antes. */
const ANTECEDENCIA_DO_LINK_MS = 10 * DIA_MS;
const HOSTS_DE_LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const CODIGO_SEGURO = /^[A-Za-z0-9_.:-]{1,80}$/;
const CREDENCIAL = /^(teste|producao):((?:APP_USR|TEST)-[A-Za-z0-9_-]{10,250})$/;
const REF_DA_ORG = /^org:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const REF_DA_ASSINATURA = /^mp\.([a-z0-9]{6,12})\.(\d{1,4})\.(mes|ano)\.(0|\d{8})\.(0|\d{8})\.(\d{1,2})(\.x)?$/;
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
  readonly encerrada: boolean;
}

export function lerAssinatura(ref: string | null | undefined): AssinaturaDoMercadoPago | null {
  const m = ref ? REF_DA_ASSINATURA.exec(ref) : null;
  if (!m) return null;
  return {
    id: m[1]!, pagos: Number(m[2]), intervalo: m[3] === "ano" ? "ano" : "mes",
    desde: m[4]!, ate: m[5]!, dia: Number(m[6]), encerrada: m[7] !== undefined,
  };
}

export function escreverAssinatura(a: AssinaturaDoMercadoPago): string {
  return `mp.${a.id}.${a.pagos}.${a.intervalo}.${a.desde}.${a.ate}.${a.dia}${a.encerrada ? ".x" : ""}`;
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

/** Dá para pagar agora: nada pago ainda, vencida, ou a 10 dias de vencer. */
export function horaDePagar(a: AssinaturaDoMercadoPago, agora: Date): boolean {
  const fim = fimDoDia(a.ate);
  return a.pagos === 0 || fim === null || fim.getTime() - agora.getTime() <= ANTECEDENCIA_DO_LINK_MS;
}

/** Até quando está pago (ou até quando vai o teste, se nada foi pago). */
export const vencimentoDe = (a: AssinaturaDoMercadoPago): Date | null => fimDoDia(a.ate);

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
const meios = z.array(z.object({ id: z.string(), payment_type_id: z.string() }));
const preferencia = z.object({ id: z.string(), init_point: z.string() });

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
  if (status === 401) return new ErroDoProvedor(401, "chave_invalida", false, true);
  if (status === 403) return new ErroDoProvedor(403, codigo ?? "sem_permissao", false, true);
  if (status === 429) return new ErroDoProvedor(429, "rate_limit", true);
  if (status >= 500) return new ErroDoProvedor(status, "provedor_fora", true);
  return new ErroDoProvedor(status, codigo ?? (status === 404 ? "nao_encontrado" : "recusado"), false);
}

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
}

export interface AdaptadorDoMercadoPago extends AdaptadorDeCobranca {
  /** O checkout de UMA forma e UM preço. Só a página de pagamento chama. */
  criarPreferencia(p: {
    orgId: string;
    referencia: string;
    titulo: string;
    valorCents: number;
    forma: FormaDePagamento;
    urlDeVolta: string;
  }): Promise<string>;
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

  /** GET repete em transitório; POST só em 429, que é recusa antes de processar. */
  async function chamar(metodo: "GET" | "POST", caminho: string, corpo?: Record<string, unknown>): Promise<unknown> {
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
      const repetivel = metodo === "POST" ? erro.status === 429 : erro.transitorio;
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
    async clienteExiste(clienteRef) {
      return REF_DA_ORG.test(clienteRef);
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
     * clique e não cobra ajuste que não está mais lá. ponytail: um checkout já aberto
     * na aba de quem desistiu ainda aceita pagamento pelos 30 minutos dele.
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
        return { ...situacao(a, { vivas: 0, link: null, cancelaNoFim: false, agora: agora() }), pagamentoSemAssinaturaViva: proxima.length > 0 };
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

      const instante = agora();
      const fim = fimDoDia(a.ate);
      const cancelaNoFim = p.cancelaNoFim === true;
      // Sem assinatura no provedor, "cancelar no fim" é a marca da linha: acabou o
      // período pago (ou nada foi pago), a assinatura termina aqui.
      if (cancelaNoFim && (a.pagos === 0 || fim === null || fim <= instante)) {
        return situacao({ ...a, encerrada: true }, { vivas: 0, link: null, cancelaNoFim: false, agora: instante });
      }
      const link = horaDePagar(a, instante) && !cancelaNoFim ? await urlDaPagina(orgId, "mensalidade") : null;
      return situacao(a, { vivas: emDobro ? 2 : 1, link, cancelaNoFim, agora: instante });
    },

    /** O preço não mora no provedor: a página cobra o plano gravado (o agendado, senão o atual). */
    async trocarPlano(p) {
      exigirReal(p.plano);
    },
    /** Idem: quem cancela é a marca da linha, que `lerSituacao` recebe. */
    async cancelarNoFim() {},
    async urlDeGerenciar() {
      return null;
    },

    async criarPreferencia(p) {
      const segredo = await dep.lerSegredo();
      const publica = dep.urlPublica?.trim().replace(/\/+$/, "") ?? "";
      if (segredo === null) throw new ErroDoProvedor(null, "sem_pagina_de_pagamento", false);
      // Os tipos a excluir saem da lista DESTA conta, em vez de uma lista fixa que
      // deixaria passar um meio novo pelo preço errado. O saldo da conta Mercado Pago
      // não pode ser excluído; ele paga o valor da forma escolhida.
      const lista = ler(meios, await chamar("GET", "/v1/payment_methods"));
      const tipo = p.forma === "pix" ? lista.find((m) => m.id === "pix")?.payment_type_id : "credit_card";
      if (tipo === undefined || !lista.some((m) => m.payment_type_id === tipo)) {
        throw new ErroDoProvedor(422, "forma_indisponivel", false);
      }
      const excluir = [...new Set(lista.map((m) => m.payment_type_id))].filter((x) => x !== tipo && x !== "account_money");
      const instante = agora();
      const data = (d: Date) => d.toISOString().replace("Z", "+00:00");
      const aviso = new URLSearchParams({ source_news: "webhooks", org: `org:${p.orgId}`, carimbo: carimboDoAviso(p.orgId, segredo) });
      const criada = ler(
        preferencia,
        await chamar("POST", "/checkout/preferences", {
          items: [{ id: p.referencia, title: p.titulo.slice(0, 200), quantity: 1, currency_id: "BRL", unit_price: p.valorCents / 100 }],
          external_reference: p.referencia,
          payment_methods: { excluded_payment_types: excluir.map((id) => ({ id })), installments: 1 },
          back_urls: { success: p.urlDeVolta, pending: p.urlDeVolta, failure: p.urlDeVolta },
          ...(p.urlDeVolta.startsWith("https:") ? { auto_return: "approved" } : {}),
          notification_url: `${publica}/api/v1/webhooks/cobranca/mercadopago?${aviso}`,
          expires: true,
          expiration_date_from: data(instante),
          expiration_date_to: data(new Date(instante.getTime() + VALIDADE_DA_PREFERENCIA_MS)),
        }),
      );
      const esquema = URL.canParse(criada.init_point) ? new URL(criada.init_point).protocol : "";
      if (esquema !== "https:" && !(esquema === "http:" && dep.baseUrl !== undefined)) {
        throw new ErroDoProvedor(200, "resposta_invalida", false);
      }
      return criada.init_point;
    },
  };
  return adaptador;
}

function situacao(
  a: AssinaturaDoMercadoPago | null,
  p: { vivas: number; link: string | null; cancelaNoFim: boolean; agora: Date },
): Situacao {
  const jaPagou = a !== null && a.pagos > 0;
  // Sem nada pago, `ate` é o fim do teste grátis, que a linha já guarda: não é período pago.
  const fim = jaPagou ? fimDoDia(a.ate) : null;
  const viva = a !== null && !a.encerrada;
  const emAtraso = viva && fim !== null && fim <= p.agora;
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
    emTesteNoProvedorAte: null,
    pagamentoSemAssinaturaViva: false,
    linkDePagamento: p.link,
    precoCents: null,
    statusBruto: a === null ? "sem_assinatura" : [`pagos_${a.pagos}`, a.encerrada ? "encerrada" : null, emAtraso ? "em_atraso" : null].filter(Boolean).join(":"),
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
