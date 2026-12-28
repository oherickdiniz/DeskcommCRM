"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { linkDePagamentoSeguro } from "@/lib/cobranca/link";
import { abrirNoNavegador } from "@/lib/cobranca/navegar";
import { useT } from "@/lib/i18n/IdiomaProvider";

const ROTA = "/api/v1/cobranca/pagar";
/** O Pix aprovado chega ao Mercado Pago em segundos: relê três vezes antes de dizer que não achou. */
const RELEITURAS = 3;
const ESPERA_MS = 5_000;

interface Props {
  token: string;
  voltouDe: string | null;
  /** Preço no Pix; `null` = não há o que pagar por Pix agora. */
  pix: string | null;
  /** Preço no cartão; `null` = este link não cobra nada. */
  cartao: string | null;
  /** Mensalidade: o cartão é cobrado sozinho a cada período. `null` = um pagamento só (o ajuste). */
  automatico: { cobrando: boolean; intervalo: "mes" | "ano"; inicio: string | null } | null;
}

/** Pix ou cartão, cada um com o seu preço, e a volta do Mercado Pago, que confere o que a pessoa acabou de fazer. */
export function EscolherPagamento(p: Props) {
  const t = useT();
  const router = useRouter();
  const [ocupado, setOcupado] = useState(p.voltouDe !== null);
  const [recado, setRecado] = useState<string | null>(p.voltouDe === null ? null : t("Confirmando seu pagamento…"));
  const [pago, setPago] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [cadastrando, setCadastrando] = useState(false);
  const [parando, setParando] = useState(false);
  const [email, setEmail] = useState("");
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
        const { data } = await apiClient.post<{ data: { pago: boolean; cartao_ativo: boolean } }>(ROTA, { acao: "conferir", token: p.token, referencia });
        if (!montado.current) return;
        if (data.pago) {
          setPago(true);
          setRecado(t("Pagamento confirmado. Obrigado!"));
          router.refresh();
          return;
        }
        if (data.cartao_ativo) {
          setRecado(t("Pronto! Seu cartão está cadastrado e a cobrança sai sozinha."));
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
      const { data } = await apiClient.post<{ data: { url: string } }>(ROTA, { acao: "pagar", token: p.token, forma, ...(forma === "cartao" && p.automatico ? { email: email.trim() } : {}) }, { timeoutMs: 90_000 });
      const url = linkDePagamentoSeguro(data.url);
      if (!url) throw new Error("link_invalido");
      abrirNoNavegador(url);
    } catch (e) {
      mostrarErro(e);
      if (montado.current) setOcupado(false);
    }
  }

  async function parar() {
    setOcupado(true);
    setFalhou(false);
    setRecado(null);
    try {
      await apiClient.post(ROTA, { acao: "parar_cartao", token: p.token }, { timeoutMs: 90_000 });
      if (!montado.current) return;
      setParando(false);
      setRecado(t("Cobrança automática encerrada. O cartão não será mais cobrado."));
      router.refresh();
    } catch (e) {
      mostrarErro(e);
    } finally {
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
      {p.cartao && !pago && (
        <div className="space-y-3">
          {p.pix && (
            <Button className="h-auto w-full justify-between py-3" disabled={ocupado} onClick={() => void pagar("pix")}>
              <span>{t("Pagar com Pix")}</span>
              <span className="font-semibold">{p.pix}</span>
            </Button>
          )}
          {p.automatico === null ? (
            <Button variant="outline" className="h-auto w-full justify-between py-3" disabled={ocupado} onClick={() => void pagar("cartao")}>
              <span>{t("Cartão de crédito em 1x")}</span>
              <span className="font-semibold">{p.cartao}</span>
            </Button>
          ) : !cadastrando ? (
            <Button variant="outline" className="h-auto w-full justify-between gap-3 whitespace-normal py-3 text-left" disabled={ocupado} onClick={() => setCadastrando(true)}>
              <span>{t(p.automatico.cobrando ? "Trocar o cartão" : "Cartão de crédito, cobrado sozinho")}</span>
              <span className="shrink-0 font-semibold">{p.cartao}{t(p.automatico.intervalo === "ano" ? "/ano" : "/mês")}</span>
            </Button>
          ) : (
            <form
              className="space-y-3 rounded-md border p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void pagar("cartao");
              }}
            >
              <div className="space-y-1">
                <Label htmlFor="email-de-quem-paga">{t("E-mail da conta Mercado Pago de quem vai pagar")}</Label>
                <Input
                  id="email-de-quem-paga" type="email" required maxLength={120} autoComplete="email" autoFocus
                  value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby="email-de-quem-paga-ajuda"
                />
                <p id="email-de-quem-paga-ajuda" className="text-xs text-muted-foreground">
                  {t("Use o mesmo e-mail na página do Mercado Pago: com outro, a cobrança é recusada. Ele não fica guardado neste sistema.")}
                </p>
              </div>
              <p className="text-sm">
                {t(p.automatico.intervalo === "ano" ? "{valor} por ano, cobrados sozinhos no cartão." : "{valor} por mês, cobrados sozinhos no cartão.").replace("{valor}", p.cartao)}{" "}
                {p.automatico.inicio
                  ? t("A primeira cobrança sai em {data}.").replace("{data}", p.automatico.inicio)
                  : t("A primeira cobrança sai logo depois do cadastro.")}{" "}
                {t("Você pode parar quando quiser, nesta página.")}
                {p.automatico.cobrando && ` ${t("O cartão atual deixa de ser cobrado assim que você continuar.")}`}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={ocupado || email.trim() === ""}>{t("Continuar no Mercado Pago")}</Button>
                <Button type="button" variant="ghost" disabled={ocupado} onClick={() => setCadastrando(false)}>{t("Voltar")}</Button>
              </div>
            </form>
          )}
          {p.automatico?.cobrando && !parando && (
            <Button variant="ghost" disabled={ocupado} onClick={() => setParando(true)}>{t("Parar a cobrança automática")}</Button>
          )}
          {parando && (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-sm">{t("O cartão deixa de ser cobrado, e as próximas mensalidades passam a ser pagas por aqui. A assinatura continua.")}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="destructive" disabled={ocupado} onClick={() => void parar()}>{t("Parar de cobrar o cartão")}</Button>
                <Button variant="ghost" disabled={ocupado} onClick={() => setParando(false)}>{t("Voltar")}</Button>
              </div>
            </div>
          )}
        </div>
      )}
      {/* Cartão cadastrado para cobrar só mais à frente: não há pagamento a conferir. */}
      {p.voltouDe && !pago && !(p.automatico?.cobrando && p.automatico.inicio) && (
        <Button variant="ghost" disabled={ocupado} onClick={() => void conferir(p.voltouDe!, 1)}>
          {t("Já paguei: conferir pagamento")}
        </Button>
      )}
      {(pago || !p.pix) && !cadastrando && (
        // <a>, não <Link>: a sessão pode não existir aqui, e o sistema decide para onde levar.
        <Button asChild variant={pago ? "default" : "outline"}>
          <a href="/app">{t("Ir para o sistema")}</a>
        </Button>
      )}
    </div>
  );
}
