"use client";

/**
 * O CELULAR DE QUEM RECEBE — a mensagem como ela chega, enquanto se escreve.
 *
 * As cores são fixas (não seguem o tema nem a marca): isto imita o aplicativo do
 * destinatário, não uma parte do CRM. O texto passa pelo mesmo resolvedor da
 * prévia de variáveis, com o contato de exemplo.
 */
import { useState } from "react";

import { PreviaDoModelo } from "@/components/channels/PreviaDoModelo";
import { useT } from "@/hooks/i18n/useT";
import type { PreviaDaMensagem } from "@/lib/channels/meta/render-template";
import type { TipoDeMidiaDaAbordagem } from "@/lib/prospecting/midia-da-abordagem";
import {
  ArrowLeft,
  Checks,
  FileText,
  ImageIcon,
  Microphone,
  Paperclip,
  Phone,
  Smiley,
  VideoCamera,
} from "@/lib/ui/icons";
import { previaDoTexto } from "@/lib/variaveis/previa";

export interface ArquivoNaPrevia {
  tipo: TipoDeMidiaDaAbordagem;
  url: string | null;
  nome: string | null;
}

/** `*negrito*`, `_itálico_` e `~riscado~`, como o aplicativo mostra. */
function Formatado({ texto }: { texto: string }) {
  return (
    <>
      {texto.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g).map((parte, i) => {
        const dentro = parte.slice(1, -1);
        if (/^\*[^*\n]+\*$/.test(parte)) return <strong key={i}>{dentro}</strong>;
        if (/^_[^_\n]+_$/.test(parte)) return <em key={i}>{dentro}</em>;
        if (/^~[^~\n]+~$/.test(parte)) return <s key={i}>{dentro}</s>;
        return <span key={i}>{parte}</span>;
      })}
    </>
  );
}

function Arquivo({ arquivo }: { arquivo: ArquivoNaPrevia }) {
  const t = useT();
  const [quebrada, setQuebrada] = useState<string | null>(null);
  const url = arquivo.url && arquivo.url !== quebrada ? arquivo.url : null;
  if (url && arquivo.tipo === "image") {
    return (
      <img
        src={url}
        alt={t("Imagem")}
        onError={() => setQuebrada(url)}
        className="max-h-56 w-full rounded-md object-cover"
      />
    );
  }
  if (url && arquivo.tipo === "video") {
    return (
      <video
        src={url}
        controls
        preload="metadata"
        onError={() => setQuebrada(url)}
        className="max-h-56 w-full rounded-md"
      />
    );
  }
  const Icone =
    arquivo.tipo === "video" ? VideoCamera : arquivo.tipo === "document" ? FileText : ImageIcon;
  return (
    <div className="flex items-center gap-2 rounded-md bg-black/5 p-3 text-xs">
      <Icone className="size-6 shrink-0" aria-hidden />
      <span className="truncate">{arquivo.nome ?? t("Arquivo configurado")}</span>
    </div>
  );
}

export function PreviaNoCelular({
  texto,
  arquivo = null,
  modelo = null,
}: {
  texto: string;
  arquivo?: ArquivoNaPrevia | null;
  /** Número oficial: a prévia do modelo aprovado, no lugar do texto livre. */
  modelo?: PreviaDaMensagem | null;
}) {
  const t = useT();
  const mensagem = previaDoTexto(texto, "campanha").trim();
  const vazia = !modelo && !arquivo && mensagem === "";

  return (
    <section
      aria-label={t("Prévia no celular")}
      data-testid="previa-no-celular"
      className="space-y-3"
    >
      <div className="mx-auto w-full max-w-[19rem] overflow-hidden rounded-[2.25rem] border-8 border-neutral-800 bg-neutral-800 shadow-lg">
        <div className="flex items-center gap-2 bg-emerald-800 px-3 py-2.5 text-white">
          <ArrowLeft size={16} aria-hidden />
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/20 text-xs font-medium"
          >
            A
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-sm font-medium">Ana Souza</p>
            <p className="text-[11px] text-white/80">{t("contato de exemplo")}</p>
          </div>
          <VideoCamera size={16} aria-hidden />
          <Phone size={16} aria-hidden />
        </div>

        <div className="flex h-[24rem] flex-col justify-end overflow-hidden bg-stone-200 p-3 text-neutral-900">
          <div
            className="max-h-full overflow-y-auto"
            tabIndex={0}
            role="group"
            aria-label={t("Mensagem")}
          >
            {vazia ? (
              <p className="rounded-lg bg-white/70 p-3 text-center text-xs text-neutral-700">
                {t("Escreva a mensagem para ver aqui como ela chega.")}
              </p>
            ) : modelo ? (
              <PreviaDoModelo previa={modelo} tom="neutro" />
            ) : (
              <div className="ml-auto w-fit max-w-[88%] space-y-1 rounded-lg rounded-tr-none bg-emerald-100 p-2 shadow-sm">
                {arquivo && <Arquivo arquivo={arquivo} />}
                {mensagem !== "" && (
                  <p className="text-sm leading-snug wrap-anywhere whitespace-pre-wrap">
                    <Formatado texto={mensagem} />
                  </p>
                )}
                <p className="flex items-center justify-end gap-1 text-[10px] text-neutral-600">
                  12:00 <Checks size={12} aria-hidden />
                </p>
              </div>
            )}
          </div>
        </div>

        <div
          aria-hidden
          className="flex items-center gap-2 bg-stone-200 px-2 pb-3 text-neutral-600"
        >
          <div className="flex flex-1 items-center gap-2 rounded-full bg-white px-3 py-2 text-xs">
            <Smiley size={16} />
            <span className="flex-1">{t("Mensagem")}</span>
            <Paperclip size={16} />
          </div>
          <span className="flex size-9 items-center justify-center rounded-full bg-emerald-700 text-white">
            <Microphone size={16} />
          </span>
        </div>
      </div>
      <p className="text-center text-xs text-muted-foreground">
        {t("Prévia com dados de exemplo: cada pessoa recebe com os dados dela.")}
      </p>
    </section>
  );
}
