"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";

import { AssistenteMensagem } from "@/components/assistente-gerencial/AssistenteMensagem";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import type { RespostaDaAjuda } from "@/lib/ajuda/chat/conversa";
import type { Trilha } from "@/lib/tutoriais/catalogo";
import { ArrowSquareOut, PaperPlaneTilt } from "@/lib/ui/icons";

type Mensagem = {
  role: "user" | "assistant";
  content: string;
  telas?: RespostaDaAjuda["telas"];
  aula?: RespostaDaAjuda["aula"];
};

/** Ímpar: a conversa enviada começa e termina com uma pergunta da pessoa. */
const FALAS_ENVIADAS = 7;

const SUGESTOES: Record<Trilha, ReadonlyArray<{ texto: string }>> = {
  administrador: [
    { texto: "Como crio uma empresa nova?" },
    { texto: "Como conecto o WhatsApp?" },
    { texto: "Como cadastro uma atendente?" },
  ],
  dono: [
    { texto: "Como cadastro uma atendente?" },
    { texto: "Como ensino a IA sobre os meus preços?" },
    { texto: "Como mando mensagem para vários clientes?" },
  ],
  atendente: [
    { texto: "Como inicio uma conversa com quem não está nos meus contatos?" },
    { texto: "Como corrijo uma mensagem que já enviei?" },
    { texto: "Como marco um horário para o cliente?" },
  ],
};

export function ChatDaAjuda({ nivel }: { nivel: Trilha }) {
  const t = useT();
  const [texto, escrever] = useState("");
  const [mensagens, conversar] = useState<Mensagem[]>([]);
  const [pendente, esperar] = useState<string | null>(null);
  const [aviso, avisar] = useState("");
  const pedido = useRef<AbortController | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => () => pedido.current?.abort(), []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [mensagens, pendente]);

  async function perguntar(dito: string) {
    const pergunta = dito.trim();
    if (!pergunta || pedido.current) return;
    const controller = new AbortController();
    pedido.current = controller;
    const nova: Mensagem = { role: "user", content: pergunta };
    escrever("");
    avisar("");
    esperar(pergunta);
    try {
      const { data } = await apiClient.post<{ data: RespostaDaAjuda }>(
        "/api/v1/ajuda/conversa",
        {
          mensagens: [...mensagens, nova]
            .slice(-FALAS_ENVIADAS)
            .map(({ role, content }) => ({ role, content })),
        },
        { signal: controller.signal, timeoutMs: 90_000 },
      );
      conversar((antes) => [
        ...antes,
        nova,
        { role: "assistant", content: data.resposta, telas: data.telas, aula: data.aula },
      ]);
    } catch (erro) {
      if (controller.signal.aborted) return;
      escrever(pergunta); // a pergunta volta ao campo: ninguém digita de novo
      avisar(
        erro instanceof Error ? erro.message : t("Não consegui responder agora. Tente de novo."),
      );
    } finally {
      pedido.current = null;
      if (!controller.signal.aborted) {
        esperar(null);
        campo.current?.focus({ preventScroll: true });
      }
    }
  }

  const vazia = mensagens.length === 0 && pendente === null;
  return (
    <section
      aria-labelledby="ajuda-chat-titulo"
      data-testid="chat-da-ajuda"
      className="flex flex-col gap-3 rounded-lg border p-4"
    >
      <div>
        <h2 id="ajuda-chat-titulo" className="text-base font-semibold">
          {t("Pergunte como fazer")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(
            "Escreva sua dúvida e a IA explica o passo a passo. Ela não vê os dados dos seus clientes: não escreva nomes nem telefones aqui.",
          )}
        </p>
      </div>

      {vazia ? (
        <div className="flex flex-wrap gap-2">
          {SUGESTOES[nivel].map((sugestao) => (
            <Button
              key={sugestao.texto}
              type="button"
              variant="secondary"
              size="sm"
              className="h-auto min-h-11 max-w-full py-2 text-left break-words whitespace-normal"
              onClick={() => void perguntar(t(sugestao.texto))}
            >
              {t(sugestao.texto)}
            </Button>
          ))}
        </div>
      ) : (
        <div
          ref={log}
          role="log"
          aria-live="polite"
          className="max-h-[60vh] space-y-4 overflow-y-auto rounded-md bg-surface-elevated p-3"
        >
          {mensagens.map((m, i) => (
            <AssistenteMensagem
              key={i}
              role={m.role}
              content={m.content}
              emJanela
              rodape={<Atalhos telas={m.telas ?? []} aula={m.aula ?? null} />}
            />
          ))}
          {pendente !== null && (
            <>
              <AssistenteMensagem role="user" content={pendente} emJanela />
              <p className="text-sm text-muted-foreground">{t("Procurando nos guias…")}</p>
            </>
          )}
        </div>
      )}

      {aviso && (
        <p role="alert" className="text-sm text-destructive">
          {aviso}
        </p>
      )}

      <form
        className="flex items-end gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void perguntar(texto);
        }}
      >
        <Textarea
          ref={campo}
          value={texto}
          rows={2}
          maxLength={1500}
          aria-label={t("Sua dúvida")}
          placeholder={t("Ex.: como marco um horário?")}
          className="min-h-11 flex-1 resize-none"
          onChange={(e) => escrever(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void perguntar(texto);
            }
          }}
        />
        <Button type="submit" className="min-h-11" disabled={pendente !== null || !texto.trim()}>
          <PaperPlaneTilt size={16} aria-hidden />
          {t("Perguntar")}
        </Button>
      </form>
    </section>
  );
}

function Atalhos({ telas, aula }: Pick<RespostaDaAjuda, "telas" | "aula">) {
  const t = useT();
  if (!telas.length && !aula) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {telas.map((tela) => (
        <Button key={tela.href} asChild variant="outline" size="sm" className="min-h-11">
          <Link href={tela.href}>
            <ArrowSquareOut size={16} aria-hidden />
            {t("Abrir {tela}").replace("{tela}", t(tela.nome))}
          </Link>
        </Button>
      ))}
      {aula && (
        <Button
          asChild
          variant="outline"
          size="sm"
          className="h-auto min-h-11 py-2 whitespace-normal"
        >
          <Link href={`/app/tutoriais/${aula.id}`}>
            {t("Assistir: {aula}").replace("{aula}", t(aula.titulo))}
          </Link>
        </Button>
      )}
    </div>
  );
}
