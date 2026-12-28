"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { linkDePagamentoSeguro } from "@/lib/cobranca/link";
import { abrirNoNavegador } from "@/lib/cobranca/navegar";
import { useT } from "@/lib/i18n/IdiomaProvider";

const ROTA = "/api/v1/cobranca/pagar";
/** O Pix aprovado chega ao Mercado Pago em segundos: relê três vezes antes de dizer que não achou. */
const RELEITURAS = 3;
const ESPERA_MS = 5_000;

/**
 * Pix ou cartão, cada um com o seu preço, e a volta do Mercado Pago. `pix`/`cartao`
 * nulos = não há o que pagar; a volta ainda confere o pagamento que trouxe a pessoa.
 */
export function EscolherPagamento(p: { token: string; voltouDe: string | null; pix: string | null; cartao: string | null; taxa: string | null }) {
  const t = useT();
  const router = useRouter();
  const [ocupado, setOcupado] = useState(p.voltouDe !== null);
  const [recado, setRecado] = useState<string | null>(p.voltouDe === null ? null : t("Confirmando seu pagamento…"));
  const [pago, setPago] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const montado = useRef(true);

  function mostrarErro(e: unknown) {
    if (!montado.current) return;
    setFalhou(true);
    setRecado(t(e instanceof ApiError ? e.message : "Não foi possível concluir agora. Tente de novo."));
    // Pago ou desistido enquanto a página estava aberta: a releitura mostra o estado de agora.
    if (e instanceof ApiError && e.code === "state_conflict") router.refresh();
  }

  async function conferir(referencia: string, vezes: number) {
    setOcupado(true);
    setFalhou(false);
    setRecado(t("Confirmando seu pagamento…"));
    try {
      for (let i = 0; i < vezes; i += 1) {
        if (i > 0) await new Promise((pronto) => setTimeout(pronto, ESPERA_MS));
        if (!montado.current) return;
        const { data } = await apiClient.post<{ data: { pago: boolean } }>(ROTA, { acao: "conferir", token: p.token, referencia });
        if (!montado.current) return;
        if (data.pago) {
          setPago(true);
          setRecado(t("Pagamento confirmado. Obrigado!"));
          router.refresh();
          return;
        }
      }
      setRecado(t("Ainda não identificamos o pagamento. Se você acabou de pagar, confira de novo em instantes."));
    } catch (e) {
      mostrarErro(e);
    } finally {
      if (montado.current) setOcupado(false);
    }
  }

  async function pagar(forma: "pix" | "cartao") {
    setOcupado(true);
    setFalhou(false);
    setRecado(t("Preparando seu pagamento…"));
    try {
      const { data } = await apiClient.post<{ data: { url: string } }>(ROTA, { acao: "pagar", token: p.token, forma }, { timeoutMs: 90_000 });
      const url = linkDePagamentoSeguro(data.url);
      if (!url) throw new Error("link_invalido");
      abrirNoNavegador(url);
    } catch (e) {
      mostrarErro(e);
      if (montado.current) setOcupado(false);
    }
  }

  useEffect(() => {
    montado.current = true;
    let cancelado = false;
    // Depois da montagem, para o cleanup do StrictMode cancelar a primeira passagem.
    if (p.voltouDe) queueMicrotask(() => { if (!cancelado) void conferir(p.voltouDe!, RELEITURAS); });
    return () => {
      cancelado = true;
      montado.current = false;
    };
    // Uma conferência por volta: as funções são recriadas a cada desenho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.voltouDe]);

  return (
    <div className="space-y-4">
      {recado && (
        <p role={falhou ? "alert" : "status"} aria-live="polite" className={pago ? "text-sm font-medium text-success-fg" : "text-sm"}>
          {recado}
        </p>
      )}
      {p.pix && p.cartao && !pago && (
        <div className="space-y-3">
          <Button className="h-auto w-full justify-between py-3" disabled={ocupado} onClick={() => void pagar("pix")}>
            <span>{t("Pagar com Pix")}</span>
            <span className="font-semibold">{p.pix}</span>
          </Button>
          <Button variant="outline" className="h-auto w-full justify-between py-3" disabled={ocupado} onClick={() => void pagar("cartao")}>
            <span>{t("Cartão de crédito em 1x")}</span>
            <span className="font-semibold">{p.cartao}</span>
          </Button>
          <p className="text-xs text-muted-foreground">
            {p.taxa && `${t("No cartão há um acréscimo de {n}%.").replace("{n}", p.taxa)} `}
            {t("O pagamento é feito na página do Mercado Pago.")}
          </p>
        </div>
      )}
      {p.voltouDe && !pago && (
        <Button variant="ghost" disabled={ocupado} onClick={() => void conferir(p.voltouDe!, 1)}>
          {t("Já paguei: conferir pagamento")}
        </Button>
      )}
      {(pago || !p.pix) && (
        // <a>, não <Link>: a sessão pode não existir aqui, e o sistema decide para onde levar.
        <Button asChild variant={pago ? "default" : "outline"}>
          <a href="/app">{t("Ir para o sistema")}</a>
        </Button>
      )}
    </div>
  );
}
