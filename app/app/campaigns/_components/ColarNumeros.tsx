"use client";

/**
 * COLAR OS NÚMEROS, um por linha — o atalho para quem não tem planilha.
 *
 * Entra pela MESMA importação de Contatos da planilha: mesma validação, sem
 * repetir quem já existe, com a etiqueta da leva. Quem já é contato também entra
 * na lista (só ganha a etiqueta; nada da ficha muda) — colar um número e ele não
 * receber porque já era cliente seria o contrário do que se pediu.
 */
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useImportContacts } from "@/hooks/contacts/useImportContacts";
import { useTelefoneExemplo } from "@/hooks/contacts/useTelefoneExemplo";
import { useT } from "@/hooks/i18n/useT";
import { lerNumerosColados } from "@/lib/campanhas/leva-da-planilha";
import { CSV_MAX_DATA_ROWS } from "@/lib/csv/texto";

export function ColarNumeros({
  etiqueta,
  aoAdicionar,
}: {
  /** A etiqueta da leva desta tela; nasce na primeira vez que alguém a pede. */
  etiqueta: () => string;
  aoAdicionar: (entraram: number, etiqueta: string) => void;
}) {
  const t = useT();
  const telefoneExemplo = useTelefoneExemplo();
  const { enviarLote, aoTerminar } = useImportContacts();
  const [bruto, setBruto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [falhou, setFalhou] = useState(false);
  const [resultado, setResultado] = useState<{ entraram: number; ja: number } | null>(null);
  const { validos, invalidos } = useMemo(() => lerNumerosColados(bruto), [bruto]);

  async function adicionar() {
    const tag = etiqueta();
    let entraram = 0;
    let feitos = 0;
    setEnviando(true);
    setFalhou(false);
    setResultado(null);
    try {
      while (feitos < validos.length) {
        const lote = validos.slice(feitos, feitos + CSV_MAX_DATA_ROWS);
        const r = await enviarLote(`telefone\n${lote.join("\n")}\n`, tag, true);
        entraram += r.entraram_na_lista ?? 0;
        feitos += lote.length;
      }
    } catch {
      setFalhou(true);
    }
    // O que ainda não foi (e o que não deu para ler) fica no campo, para corrigir.
    setBruto([...validos.slice(feitos), ...invalidos].join("\n"));
    if (feitos > 0) {
      setResultado({ entraram, ja: feitos - entraram });
      aoAdicionar(entraram, tag);
      aoTerminar();
    }
    setEnviando(false);
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="numeros-colados">{t("Cole os números")}</Label>
      <Textarea
        id="numeros-colados"
        rows={5}
        inputMode="tel"
        className="font-mono"
        placeholder={telefoneExemplo}
        aria-describedby="numeros-ajuda"
        value={bruto}
        disabled={enviando}
        onChange={(e) => setBruto(e.target.value)}
      />
      <p id="numeros-ajuda" className="text-xs text-muted-foreground">
        {t("Um por linha, com ou sem o 55 na frente. Quem ainda não é contato é cadastrado.")}
      </p>
      <Button
        type="button"
        variant="outline"
        disabled={validos.length === 0 || enviando}
        onClick={() => void adicionar()}
      >
        {enviando ? t("Adicionando…") : t("Adicionar à lista")}
        {validos.length > 0 && !enviando ? ` (${validos.length})` : ""}
      </Button>
      <div role="status" className="space-y-1 text-sm">
        {resultado && (
          <p>
            <strong>{resultado.entraram}</strong> {t("números entraram na lista")}
            {resultado.ja > 0
              ? ` · ${resultado.ja} ${t("já estavam nela ou não puderam entrar")}`
              : ""}
          </p>
        )}
        {falhou && (
          <p className="text-error-fg">
            {t("Não foi possível adicionar os números. Tente de novo.")}
          </p>
        )}
        {invalidos.length > 0 && (
          <p className="text-warning-fg">
            {t("Números que não reconheci:")} {invalidos.slice(0, 5).join(", ")}
            {invalidos.length > 5 ? "…" : ""}
          </p>
        )}
      </div>
    </div>
  );
}
