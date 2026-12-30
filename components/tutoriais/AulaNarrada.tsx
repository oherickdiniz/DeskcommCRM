"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { marcarAssistida } from "@/lib/tutoriais/assistidas";
import { enquadrar, noPalco, type Tamanho } from "@/lib/tutoriais/camera";
import type { Aula } from "@/lib/tutoriais/catalogo";
import { aoMudarAsVozes, falar, tocar, vozDoNavegador } from "@/lib/tutoriais/narracao";
import {
  ArrowsClockwise,
  ArrowsInSimple,
  ArrowsOutSimple,
  CaretLeft,
  CaretRight,
  CheckCircle,
  Pause,
  Play,
  SpeakerHigh,
  SpeakerSlash,
} from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

type Momento = "capa" | "tocando" | "pausado" | "sua-vez" | "fim";
const VELOCIDADES = [1, 1.25, 0.8] as const;
const DURACAO = "duration-700 ease-out motion-reduce:duration-0";

/**
 * O tocador de uma aula narrada: a foto da tela, a câmera que aproxima do que a
 * voz explica e, no fim de cada passo, a vez da pessoa clicar no lugar certo.
 *
 * O conteúdo da aula é em português e não passa por `t()`: a narração usa a voz
 * em português, e as fotos também são da tela em português.
 */
export function AulaNarrada({ aula }: { aula: Aula }) {
  const t = useT();
  const [momento, setMomento] = useState<Momento>("capa");
  const [indice, setIndice] = useState({ passo: 0, fala: 0 });
  const [comVoz, setComVoz] = useState(true);
  const [velocidade, setVelocidade] = useState<number>(1);
  const [errou, setErrou] = useState(false);
  const [palco, medirPalco] = useTamanho();
  const alvoRef = useRef<HTMLButtonElement>(null);
  const { cheia, caixaRef, abrirCheia, fecharCheia } = useTelaCheia();
  const voz = useSyncExternalStore(aoMudarAsVozes, vozDoNavegador, () => null);

  const passo = aula.passos[indice.passo]!;
  const fala = passo.falas[indice.fala]!;
  const suaVez = momento === "sua-vez";
  const clique = suaVez ? passo.clique : null;
  const foco = momento === "capa" || momento === "fim" ? null : (clique?.caixa ?? fala.foco);
  const camera = enquadrar(palco, aula.foto, foco);
  const destaque = foco && palco.w > 0 ? noPalco(camera, foco) : null;
  const legenda =
    momento === "fim" ? aula.fim : errou ? t("Quase! Clique no lugar que está piscando.") : (clique?.pedido ?? fala.texto);

  const irPara = useCallback(
    (n: number) => {
      setErrou(false);
      if (n >= aula.passos.length) {
        marcarAssistida(aula.id);
        setMomento("fim");
        return;
      }
      setIndice({ passo: Math.max(0, n), fala: 0 });
      setMomento("tocando");
    },
    [aula],
  );

  // A voz segue o momento: muda a fala, muda a voz; saiu de cena, ela para.
  const lido = momento === "tocando" ? fala.texto : momento === "fim" ? aula.fim : (clique?.pedido ?? null);
  const gravado = momento === "tocando" ? fala.audio : momento === "fim" ? aula.audioDoFim : clique?.audio;
  const audio = comVoz ? gravado : undefined;
  // Com gravação, a lista de vozes do navegador chegar atrasada não recomeça a fala.
  const vozUsada = comVoz && !audio ? voz : null;
  const temClique = passo.clique !== null;
  const ultimaFala = indice.fala === passo.falas.length - 1;
  useEffect(() => {
    if (lido === null) return;
    const leitura = {
      texto: lido,
      velocidade,
      aoTerminar: () => {
        if (momento !== "tocando") return;
        if (!ultimaFala) setIndice((i) => ({ ...i, fala: i.fala + 1 }));
        else if (temClique) setMomento("sua-vez");
        else irPara(indice.passo + 1);
      },
    };
    return audio ? tocar({ ...leitura, audio }) : falar({ ...leitura, voz: vozUsada });
  }, [lido, audio, vozUsada, velocidade, momento, ultimaFala, temClique, irPara, indice.passo]);

  useEffect(() => {
    if (suaVez) alvoRef.current?.focus({ preventScroll: true });
  }, [suaVez]);

  // A próxima foto já carregada evita a tela piscar na troca de passo.
  const proxima = aula.passos[indice.passo + 1]?.foto;
  useEffect(() => {
    if (proxima) new Image().src = proxima;
  }, [proxima]);

  const tocando = momento === "tocando";
  const emAula = momento !== "capa" && momento !== "fim";
  return (
    <div
      ref={caixaRef}
      data-testid="aula"
      data-tela-cheia={cheia || undefined}
      className={cn("flex flex-col gap-3", cheia && "fixed inset-0 z-[60] overflow-y-auto bg-background p-3 sm:px-6")}
    >
      <div
        ref={medirPalco}
        data-testid="palco-da-aula"
        className={cn(
          "relative w-full overflow-hidden rounded-lg border bg-muted",
          cheia ? "min-h-40 flex-1" : "aspect-square sm:aspect-[16/10]",
        )}
        onClick={() => suaVez && setErrou(true)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- foto local, a câmera precisa do tamanho original */}
        <img
          src={passo.foto}
          alt=""
          draggable={false}
          width={aula.foto.w}
          height={aula.foto.h}
          className={cn("absolute top-0 left-0 max-w-none origin-top-left transition-transform select-none", DURACAO)}
          style={{
            width: aula.foto.w,
            height: aula.foto.h,
            transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.escala})`,
          }}
        />
        {destaque && (
          <Destaque caixa={destaque} palco={palco} piscando={suaVez}>
            {clique && (
              <button
                ref={alvoRef}
                type="button"
                aria-label={clique.pedido}
                className="absolute inset-0 cursor-pointer rounded-md focus-visible:outline-hidden"
                onClick={(e) => {
                  e.stopPropagation();
                  irPara(indice.passo + 1);
                }}
              />
            )}
          </Destaque>
        )}
        {!emAula && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 p-4 text-center text-white">
            {momento === "fim" ? (
              <>
                <CheckCircle size={44} weight="fill" aria-hidden />
                <p className="text-lg font-semibold">{t("Aula concluída")}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="secondary" onClick={() => irPara(0)}>
                    {t("Ver de novo")}
                  </Button>
                  <Button asChild>
                    <Link href={aula.abrir.href}>{aula.abrir.rotulo}</Link>
                  </Button>
                </div>
              </>
            ) : (
              <>
                <Button size="lg" onClick={() => irPara(0)}>
                  <Play size={20} weight="fill" aria-hidden /> {t("Começar a aula")}
                </Button>
                {!cheia && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      abrirCheia();
                      irPara(0);
                    }}
                  >
                    <ArrowsOutSimple size={16} aria-hidden /> {t("Começar em tela cheia")}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex gap-1" aria-hidden>
        {aula.passos.map((p, i) => (
          <span
            key={p.id}
            className={cn(
              "h-1 flex-1 rounded-full",
              momento === "fim" || (emAula && i <= indice.passo) ? "bg-primary" : "bg-border",
            )}
          />
        ))}
      </div>

      {/* Altura mínima: a legenda troca de tamanho e os botões não podem pular. */}
      <p
        data-testid="legenda-da-aula"
        lang={errou ? undefined : "pt-BR"}
        aria-live={audio || vozUsada ? "off" : "polite"}
        className={cn(
          "min-h-20 text-base leading-relaxed sm:min-h-8 sm:text-lg",
          cheia && "lg:text-2xl",
          suaVez && "font-semibold",
        )}
      >
        {momento === "capa" ? aula.resumo : legenda}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          disabled={!emAula || indice.passo === 0}
          onClick={() => irPara(indice.passo - 1)}
        >
          <CaretLeft size={16} aria-hidden /> {t("Voltar")}
        </Button>
        <Button
          variant="outline"
          disabled={!tocando && momento !== "pausado"}
          onClick={() => setMomento(tocando ? "pausado" : "tocando")}
        >
          {momento === "pausado" ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}
          {momento === "pausado" ? t("Continuar") : t("Pausar")}
        </Button>
        <Button variant="outline" disabled={!emAula} onClick={() => irPara(indice.passo + 1)}>
          {t("Avançar")} <CaretRight size={16} aria-hidden />
        </Button>
        <Button variant="outline" disabled={!emAula} onClick={() => irPara(indice.passo)}>
          <ArrowsClockwise size={16} aria-hidden /> {t("Repetir")}
        </Button>
        <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <Button variant="outline" onClick={cheia ? fecharCheia : abrirCheia}>
            {cheia ? <ArrowsInSimple size={16} aria-hidden /> : <ArrowsOutSimple size={16} aria-hidden />}
            {cheia ? t("Sair da tela cheia") : t("Tela cheia")}
          </Button>
          <Button variant="ghost" aria-pressed={comVoz} onClick={() => setComVoz((v) => !v)}>
            {comVoz ? <SpeakerHigh size={16} aria-hidden /> : <SpeakerSlash size={16} aria-hidden />}
            {comVoz ? t("Com voz") : t("Sem voz")}
          </Button>
          <Button
            variant="ghost"
            aria-label={t("Velocidade da voz")}
            onClick={() =>
              setVelocidade((v) => VELOCIDADES[(VELOCIDADES.indexOf(v as 1) + 1) % VELOCIDADES.length]!)
            }
          >
            {String(velocidade).replace(".", ",")}×
          </Button>
        </span>
      </div>
      {comVoz && !fala.audio && !voz && emAula && (
        <p className="text-sm text-muted-foreground">
          {t("Este navegador não tem voz em português. A aula segue pelas legendas.")}
        </p>
      )}
    </div>
  );
}

function Destaque({
  caixa,
  palco,
  piscando,
  children,
}: {
  caixa: { x: number; y: number; w: number; h: number };
  palco: Tamanho;
  piscando: boolean;
  children?: React.ReactNode;
}) {
  const FOLGA = 6;
  const estilo: CSSProperties = {
    left: caixa.x - FOLGA,
    top: caixa.y - FOLGA,
    width: caixa.w + FOLGA * 2,
    height: caixa.h + FOLGA * 2,
    // o "holofote": escurece tudo que não é o destaque
    boxShadow: "0 0 0 200vmax rgb(0 0 0 / 0.45)",
  };
  const t = useT();
  const embaixo = caixa.y + caixa.h + 44 < palco.h;
  // etiqueta sempre dentro do palco, mesmo com o alvo colado na borda
  const meio = Math.min(palco.w - 60, Math.max(60, caixa.x + caixa.w / 2)) - (caixa.x - FOLGA);
  return (
    <div
      data-testid="destaque-da-aula"
      style={estilo}
      className={cn("absolute rounded-md outline-3 outline-primary transition-all", DURACAO)}
    >
      {piscando && (
        <>
          <span
            aria-hidden
            className="absolute inset-0 animate-ping rounded-md outline-3 outline-primary motion-reduce:animate-none"
          />
          <span
            aria-hidden
            style={{ left: meio }}
            className={cn(
              "pointer-events-none absolute -translate-x-1/2 rounded-full bg-primary px-3 py-1 text-sm font-semibold whitespace-nowrap text-primary-foreground shadow-sm",
              embaixo ? "top-full mt-2" : "bottom-full mb-2",
            )}
          >
            {t("Clique aqui")}
          </span>
        </>
      )}
      {children}
    </div>
  );
}

/**
 * A aula ocupando a tela toda. Onde o navegador não tem tela cheia (iPhone), a aula
 * cobre a página mesmo assim: o tamanho vem do CSS, a tela cheia só tira as barras.
 */
function useTelaCheia() {
  const caixaRef = useRef<HTMLDivElement>(null);
  const [cheia, setCheia] = useState(false);
  const abrirCheia = useCallback(() => {
    setCheia(true);
    void caixaRef.current?.requestFullscreen?.().catch(() => undefined);
  }, []);
  const fecharCheia = useCallback(() => {
    setCheia(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!cheia) return;
    // O Esc da tela cheia de verdade não chega como tecla: chega como esta mudança.
    const aoMudar = () => {
      if (!document.fullscreenElement) setCheia(false);
    };
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") fecharCheia();
    };
    document.addEventListener("fullscreenchange", aoMudar);
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("fullscreenchange", aoMudar);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [cheia, fecharCheia]);
  return { cheia, caixaRef, abrirCheia, fecharCheia };
}

/** O tamanho do palco na tela, que muda com a janela e com o celular virado. */
function useTamanho(): [Tamanho, (el: HTMLDivElement | null) => void] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [tamanho, setTamanho] = useState<Tamanho>({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const medir = () => setTamanho({ w: el.clientWidth, h: el.clientHeight });
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const olheiro = new ResizeObserver(medir);
    olheiro.observe(el);
    return () => olheiro.disconnect();
  }, [el]);
  return [tamanho, setEl];
}
