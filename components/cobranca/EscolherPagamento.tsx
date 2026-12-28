"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { copyToClipboard } from "@/lib/clipboard";
import { documentoDoPagador } from "@/lib/cobranca/documento";
import { useT } from "@/lib/i18n/IdiomaProvider";

import { CamposDeQuemPaga, type QuemPaga } from "./CamposDeQuemPaga";
import { FormularioDoCartao, type CartaoDigitado } from "./FormularioDoCartao";

const ROTA = "/api/v1/cobranca/pagar";
const TEMPO = { timeoutMs: 90_000 };
/** Com o QR Code na tela, confere sozinha. Cabe no limite por empresa, que é por minuto. */
const ESPERA_DO_PIX_MS = 10_000;
/** O cartão responde na hora; o provedor leva alguns segundos para listar a cobrança. */
const RELEITURAS_DO_CARTAO = 3;
const ESPERA_DO_CARTAO_MS = 5_000;

interface Props {
  token: string;
  /** Preço no Pix; `null` = não há o que pagar por Pix agora. */
  pix: string | null;
  /** Preço no cartão; `null` = este link não cobra nada. */
  cartao: string | null;
  /** A Public Key do Mercado Pago; `null` = não configurada, e então só há Pix. */
  chavePublica: string | null;
  /** Mensalidade: o cartão é cobrado sozinho a cada período. `null` = um pagamento só (o ajuste). */
  automatico: { cobrando: boolean; intervalo: "mes" | "ano"; inicio: string | null } | null;
}

interface PixNaTela {
  referencia: string;
  copiaECola: string;
  imagem: string | null;
  expiraEm: number;
}

type Passo = "escolha" | "pix" | "cartao" | "parar";

/** Pix ou cartão, cada um com o seu preço, pagos nesta página. */
export function EscolherPagamento(p: Props) {
  const t = useT();
  const router = useRouter();
  const [passo, setPasso] = useState<Passo>("escolha");
  const [ocupado, setOcupado] = useState(false);
  const [recado, setRecado] = useState<{ texto: string; erro?: boolean } | null>(null);
  const [pago, setPago] = useState(false);
  const [quem, setQuem] = useState<QuemPaga>({ email: "", documento: "" });
  const [qr, setQr] = useState<PixNaTela | null>(null);
  const montado = useRef(true);
  const aviso = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // No celular o botão do cartão fica longe do topo, onde sai o recado.
  useEffect(() => {
    if (recado?.erro) aviso.current?.scrollIntoView?.({ block: "nearest" });
  }, [recado]);

  function mostrarErro(e: unknown) {
    if (!montado.current) return;
    setRecado({ erro: true, texto: t(e instanceof ApiError ? e.message : "Não foi possível concluir agora. Tente de novo.") });
    // Pago ou desistido enquanto a página estava aberta: a releitura mostra o estado de agora.
    if (e instanceof ApiError && e.code === "state_conflict") router.refresh();
  }

  /** `true` = resolvido, não há mais o que conferir. */
  async function conferir(referencia: string): Promise<boolean> {
    const { data } = await apiClient.post<{ data: { pago: boolean; cartao_ativo: boolean } }>(ROTA, { acao: "conferir", token: p.token, referencia });
    if (!montado.current) return true;
    if (!data.pago && !data.cartao_ativo) return false;
    if (data.pago) setPago(true);
    setRecado({ texto: t(data.pago ? "Pagamento confirmado. Obrigado!" : "Pronto! Seu cartão está cadastrado e a cobrança sai sozinha.") });
    setQr(null);
    setPasso("escolha");
    router.refresh();
    return true;
  }

  async function comTrava(fazer: () => Promise<void>) {
    setOcupado(true);
    setRecado(null);
    try {
      await fazer();
    } catch (e) {
      mostrarErro(e);
    } finally {
      if (montado.current) setOcupado(false);
    }
  }

  const conferirAgora = (referencia: string) =>
    comTrava(async () => {
      if (!(await conferir(referencia))) setRecado({ texto: t("Ainda não identificamos o pagamento. Se você acabou de pagar, confira de novo em instantes.") });
    });

  const gerarPix = () =>
    comTrava(async () => {
      const documento = documentoDoPagador(quem.documento);
      if (documento === null) return setRecado({ erro: true, texto: t("CPF ou CNPJ inválido. Confira os números.") });
      const { data } = await apiClient.post<{ data: { referencia: string; pix: { copia_e_cola: string; imagem: string | null; expira_em: string } } }>(
        ROTA, { acao: "pix", token: p.token, email: quem.email.trim(), documento }, TEMPO,
      );
      if (!montado.current) return;
      setQr({ referencia: data.referencia, copiaECola: data.pix.copia_e_cola, imagem: data.pix.imagem, expiraEm: Date.parse(data.pix.expira_em) });
    });

  const pagarNoCartao = (digitado: CartaoDigitado) =>
    comTrava(async () => {
      const { data } = await apiClient.post<{ data: { referencia: string; trocado?: boolean } }>(
        ROTA, { acao: "cartao", token: p.token, email: quem.email.trim(), documento: documentoDoPagador(quem.documento), ...digitado }, TEMPO,
      );
      if (!montado.current) return;
      setPasso("escolha");
      if (data.trocado) {
        setRecado({ texto: t("Cartão trocado. As próximas cobranças saem no cartão novo.") });
        return router.refresh();
      }
      setRecado({ texto: t("Confirmando seu pagamento…") });
      for (let i = 0; i < RELEITURAS_DO_CARTAO; i += 1) {
        if (i > 0) await new Promise((pronto) => setTimeout(pronto, ESPERA_DO_CARTAO_MS));
        // O cartão já foi aceito: uma conferência que falha não pode parecer recusa.
        if (!montado.current || (await conferir(data.referencia).catch(() => false))) return;
      }
      setRecado({ texto: t("Cartão aceito. A confirmação aparece aqui em alguns minutos; não é preciso enviar de novo.") });
      router.refresh();
    });

  const parar = () =>
    comTrava(async () => {
      await apiClient.post(ROTA, { acao: "parar_cartao", token: p.token }, TEMPO);
      if (!montado.current) return;
      setPasso("escolha");
      setRecado({ texto: t("Cobrança automática encerrada. O cartão não será mais cobrado.") });
      router.refresh();
    });

  useEffect(() => {
    if (qr === null) return;
    const relogio = setInterval(() => {
      if (Date.now() > qr.expiraEm) {
        clearInterval(relogio);
        setQr(null);
        setRecado({ texto: t("Este QR Code venceu. Se você ainda não pagou, gere outro.") });
      } else if (!document.hidden) {
        // Falha de uma conferência não interessa a quem está pagando: a próxima tenta de novo.
        void conferir(qr.referencia).catch(() => {});
      }
    }, ESPERA_DO_PIX_MS);
    return () => clearInterval(relogio);
    // Um relógio por QR Code: as funções são recriadas a cada desenho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qr]);

  async function copiar() {
    const ok = qr !== null && (await copyToClipboard(qr.copiaECola));
    setRecado(ok ? { texto: t("Código copiado. Cole no aplicativo do seu banco.") } : { erro: true, texto: t("Não consegui copiar. Selecione o texto e copie à mão.") });
  }

  function irPara(novo: Passo) {
    setRecado(null);
    setPasso(novo);
  }

  const preco = p.cartao ?? "";
  return (
    <div className="space-y-4">
      {recado && (
        <p ref={aviso} role={recado.erro ? "alert" : "status"} aria-live="polite" className={`text-sm ${recado.erro ? "text-error-fg" : pago ? "font-medium text-success-fg" : ""}`}>
          {recado.texto}
        </p>
      )}
      {p.cartao && !pago && passo === "escolha" && (
        <div className="space-y-3">
          {p.pix && (
            <Button className="h-auto w-full justify-between py-3" disabled={ocupado} onClick={() => irPara("pix")}>
              <span>{t("Pagar com Pix")}</span>
              <span className="font-semibold">{p.pix}</span>
            </Button>
          )}
          {p.chavePublica && (
            <Button variant="outline" className="h-auto w-full justify-between gap-3 whitespace-normal py-3 text-left" disabled={ocupado} onClick={() => irPara("cartao")}>
              <span>{t(p.automatico === null ? "Cartão de crédito em 1x" : p.automatico.cobrando ? "Trocar o cartão" : "Cartão de crédito, cobrado sozinho")}</span>
              <span className="shrink-0 font-semibold">{preco}{p.automatico && t(p.automatico.intervalo === "ano" ? "/ano" : "/mês")}</span>
            </Button>
          )}
          {p.automatico?.cobrando && (
            <Button variant="ghost" disabled={ocupado} onClick={() => irPara("parar")}>{t("Parar a cobrança automática")}</Button>
          )}
        </div>
      )}
      {!pago && passo === "pix" && qr === null && (
        <form
          className="space-y-3 rounded-md border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void gerarPix();
          }}
        >
          <CamposDeQuemPaga quem={quem} aoMudar={setQuem} />
          <p className="text-xs text-muted-foreground">{t("O Mercado Pago pede estes dados para gerar o Pix. Eles não ficam guardados neste sistema.")}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={ocupado}>{t(ocupado ? "Gerando…" : "Gerar QR Code")}</Button>
            <Button type="button" variant="ghost" disabled={ocupado} onClick={() => irPara("escolha")}>{t("Voltar")}</Button>
          </div>
        </form>
      )}
      {!pago && qr !== null && (
        <section aria-label={t("Pagar com Pix")} className="space-y-3 rounded-md border p-3">
          <p className="text-sm">{t("Abra o aplicativo do seu banco, escolha pagar com Pix e aponte para o QR Code, ou copie o código.")}</p>
          <p className="text-lg font-semibold">{p.pix}</p>
          {qr.imagem && (
            // Fundo branco sempre: no tema escuro o leitor do banco não acha o código.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/png;base64,${qr.imagem}`} alt={t("QR Code do Pix")} className="mx-auto size-56 rounded-md bg-white p-2" />
          )}
          <code className="block max-h-24 overflow-y-auto break-all rounded-md bg-muted p-2 text-xs">{qr.copiaECola}</code>
          <Button className="w-full" onClick={() => void copiar()}>{t("Copiar código Pix")}</Button>
          <p role="status" className="text-sm text-muted-foreground">{t("Aguardando o pagamento. Esta página avisa sozinha quando ele entrar.")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={ocupado} onClick={() => void conferirAgora(qr.referencia)}>{t("Já paguei: conferir pagamento")}</Button>
            <Button variant="ghost" disabled={ocupado} onClick={() => { setQr(null); irPara("escolha"); }}>{t("Voltar")}</Button>
          </div>
        </section>
      )}
      {!pago && passo === "cartao" && p.chavePublica && (
        <FormularioDoCartao
          chavePublica={p.chavePublica} quem={quem} aoMudarQuem={setQuem} ocupado={ocupado}
          botao={t(ocupado ? "Enviando…" : p.automatico === null ? "Pagar {valor}" : p.automatico.cobrando ? "Trocar o cartão" : "Cadastrar cartão").replace("{valor}", preco)}
          aoEnviar={pagarNoCartao} aoVoltar={() => irPara("escolha")}
        >
          {p.automatico === null
            ? t("{valor}, em uma vez só.").replace("{valor}", preco)
            : `${t(p.automatico.intervalo === "ano" ? "{valor} por ano, cobrados sozinhos no cartão." : "{valor} por mês, cobrados sozinhos no cartão.").replace("{valor}", preco)} ${
                p.automatico.inicio
                  ? t(p.automatico.cobrando ? "A próxima cobrança sai em {data}." : "A primeira cobrança sai em {data}.").replace("{data}", p.automatico.inicio)
                  : t("A primeira cobrança sai logo depois do cadastro.")
              } ${t("Você pode parar quando quiser, nesta página.")}`}
        </FormularioDoCartao>
      )}
      {passo === "parar" && (
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm">{t("O cartão deixa de ser cobrado, e as próximas mensalidades passam a ser pagas por aqui. A assinatura continua.")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" disabled={ocupado} onClick={() => void parar()}>{t("Parar de cobrar o cartão")}</Button>
            <Button variant="ghost" disabled={ocupado} onClick={() => irPara("escolha")}>{t("Voltar")}</Button>
          </div>
        </div>
      )}
      {(pago || !p.pix) && passo === "escolha" && (
        // <a>, não <Link>: a sessão pode não existir aqui, e o sistema decide para onde levar.
        <Button asChild variant={pago ? "default" : "outline"}>
          <a href="/app">{t("Ir para o sistema")}</a>
        </Button>
      )}
    </div>
  );
}
