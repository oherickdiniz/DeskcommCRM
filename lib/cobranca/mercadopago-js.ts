/**
 * O MercadoPago.js no navegador de quem paga: número, validade e CVV são campos do
 * PRÓPRIO Mercado Pago (iframes), e daqui só sai um código de uso único. Nem esta
 * página nem o servidor do CRM veem os dados do cartão.
 *
 * O script vem sempre do endereço oficial: o Mercado Pago não permite hospedar cópia.
 */
export type CampoDoCartao = "cardNumber" | "expirationDate" | "securityCode";

interface Campo {
  mount(id: string): Campo;
  unmount(): void;
  on(evento: "binChange", ouvir: (dado: { bin: string | null }) => void): void;
}

export interface MercadoPagoNoNavegador {
  fields: {
    create(tipo: CampoDoCartao, opcoes: { placeholder?: string; style?: Record<string, string> }): Campo;
    createCardToken(dono: { cardholderName: string; identificationType: "CPF" | "CNPJ"; identificationNumber: string }): Promise<{ id?: string } | undefined>;
  };
  getPaymentMethods(p: { bin: string }): Promise<{ results?: Array<{ id: string; payment_type_id: string }> }>;
}

type Construtor = new (chavePublica: string, opcoes: { locale: string }) => MercadoPagoNoNavegador;
declare global {
  interface Window {
    MercadoPago?: Construtor;
  }
}

const ENDERECO = "https://sdk.mercadopago.com/js/v2";
let carregando: Promise<void> | null = null;

function carregar(): Promise<void> {
  if (window.MercadoPago) return Promise.resolve();
  carregando ??= new Promise<void>((pronto, falhou) => {
    const script = document.createElement("script");
    script.src = ENDERECO;
    script.async = true;
    script.onload = () => pronto();
    script.onerror = () => {
      // Sem isto, quem perdeu a conexão uma vez nunca mais conseguiria tentar.
      carregando = null;
      script.remove();
      falhou(new Error("mercadopago_js_indisponivel"));
    };
    document.head.append(script);
  });
  return carregando;
}

export async function abrirMercadoPago(chavePublica: string): Promise<MercadoPagoNoNavegador> {
  await carregar();
  if (!window.MercadoPago) throw new Error("mercadopago_js_indisponivel");
  return new window.MercadoPago(chavePublica, { locale: "pt-BR" });
}
