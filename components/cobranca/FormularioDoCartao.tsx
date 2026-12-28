"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { abrirMercadoPago, type CampoDoCartao, type MercadoPagoNoNavegador } from "@/lib/cobranca/mercadopago-js";
import { documentoDoPagador } from "@/lib/cobranca/documento";
import { useT } from "@/lib/i18n/IdiomaProvider";

import { CamposDeQuemPaga, CampoDeTexto, type QuemPaga } from "./CamposDeQuemPaga";

const CAMPOS: ReadonlyArray<{ tipo: CampoDoCartao; exemplo: string; classe: string }> = [
  { tipo: "cardNumber", exemplo: "0000 0000 0000 0000", classe: "col-span-2" },
  { tipo: "expirationDate", exemplo: "MM/AA", classe: "" },
  { tipo: "securityCode", exemplo: "CVV", classe: "" },
];

export interface CartaoDigitado {
  cartao: string;
  metodo: string;
}

/**
 * O cartão, digitado nesta página em campos do Mercado Pago. `aoEnviar` recebe só o
 * código de uso único; se a cobrança for recusada, a pessoa corrige e envia de novo.
 */
export function FormularioDoCartao(p: {
  chavePublica: string;
  quem: QuemPaga;
  aoMudarQuem: (quem: QuemPaga) => void;
  ocupado: boolean;
  botao: string;
  children: ReactNode;
  aoEnviar: (cartao: CartaoDigitado) => Promise<void>;
  aoVoltar: () => void;
}) {
  const t = useT();
  const rotulos: Record<CampoDoCartao, string> = { cardNumber: t("Número do cartão"), expirationDate: t("Validade"), securityCode: t("Código de segurança") };
  const prefixo = useId().replace(/[^a-zA-Z0-9]/g, "");
  const caixa = useRef<HTMLDivElement>(null);
  const mp = useRef<MercadoPagoNoNavegador | null>(null);
  const bin = useRef<string | null>(null);
  const [pronto, setPronto] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [nome, setNome] = useState("");
  const [semCampos, setSemCampos] = useState(false);
  const [digitado, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    let abertos: Array<{ unmount(): void }> = [];
    void (async () => {
      try {
        const aberto = await abrirMercadoPago(p.chavePublica);
        if (!vivo) return;
        // Os campos são de outro endereço e não herdam o tema: leva a cor e a letra daqui.
        const cor = caixa.current ? getComputedStyle(caixa.current).color : "";
        const style = { "font-size": "16px", ...(cor.startsWith("rgb") ? { color: cor } : {}) };
        abertos = CAMPOS.map(({ tipo, exemplo }) => {
          const campo = aberto.fields.create(tipo, { placeholder: exemplo, style });
          if (tipo === "cardNumber") campo.on("binChange", (dado) => { bin.current = dado.bin; });
          return campo.mount(`${prefixo}-${tipo}`) ?? campo;
        });
        mp.current = aberto;
        setPronto(true);
      } catch {
        if (vivo) setSemCampos(true);
      }
    })();
    return () => {
      vivo = false;
      for (const campo of abertos) campo.unmount();
    };
  }, [p.chavePublica, prefixo]);

  async function enviar() {
    const doc = documentoDoPagador(p.quem.documento);
    if (!mp.current) return;
    if (doc === null) return setErro(t("CPF ou CNPJ inválido. Confira os números."));
    setErro(null);
    setLendo(true);
    try {
      const lido = await mp.current.fields
        .createCardToken({ cardholderName: nome.trim(), identificationType: doc.length === 11 ? "CPF" : "CNPJ", identificationNumber: doc })
        .catch(() => undefined);
      if (!lido?.id || bin.current === null) return setErro(t("Confira o número, a validade e o código de segurança do cartão."));
      const { results = [] } = await mp.current.getPaymentMethods({ bin: bin.current });
      const metodo = results.find((m) => m.payment_type_id === "credit_card")?.id;
      if (metodo === undefined) return setErro(t("Este cartão não é de crédito. Use outro cartão ou pague com Pix."));
      await p.aoEnviar({ cartao: lido.id, metodo });
    } catch {
      setErro(t("Não foi possível conferir o cartão agora. Tente de novo."));
    } finally {
      setLendo(false);
    }
  }

  const erro = semCampos ? t("Não foi possível abrir os campos do cartão. Confira sua conexão e recarregue a página, ou pague com Pix.") : digitado;
  const ocupado = p.ocupado || lendo;
  return (
    <form
      className="space-y-3 rounded-md border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void enviar();
      }}
    >
      <div ref={caixa} className="grid grid-cols-2 items-end gap-3">
        {CAMPOS.map(({ tipo, classe }) => (
          <div key={tipo} className={`space-y-1 ${classe}`}>
            <p className="text-sm font-medium">{rotulos[tipo]}</p>
            {/* A altura é do iframe do Mercado Pago, que ocupa a caixa inteira. */}
            <div id={`${prefixo}-${tipo}`} data-campo={tipo} className="h-10 min-h-11 rounded-sm border border-input bg-bg px-4 lg:min-h-0" />
          </div>
        ))}
      </div>
      <CampoDeTexto id={`${prefixo}-nome`} rotulo={t("Nome impresso no cartão")} valor={nome} aoMudar={setNome} autoComplete="cc-name" maxLength={80} />
      <CamposDeQuemPaga quem={p.quem} aoMudar={p.aoMudarQuem} />
      <p className="text-sm">{p.children}</p>
      <p className="text-xs text-muted-foreground">
        {t("Os dados do cartão vão direto para o Mercado Pago e não passam por este sistema. Não é preciso ter conta lá.")}
      </p>
      {erro && <p role="alert" className="text-sm text-error-fg">{erro}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={ocupado || !pronto}>{pronto || erro ? p.botao : t("Abrindo…")}</Button>
        <Button type="button" variant="ghost" disabled={ocupado} onClick={p.aoVoltar}>{t("Voltar")}</Button>
      </div>
    </form>
  );
}
