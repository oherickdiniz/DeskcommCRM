"use client";

import { useSyncExternalStore } from "react";

/** As aulas já terminadas, neste navegador. É conveniência: apagar não perde nada. */
const CHAVE = "tutoriais.assistidas";
const AVISO = "tutoriais:assistidas";

function ler(): string {
  try {
    return window.localStorage.getItem(CHAVE) ?? "";
  } catch {
    return ""; // aba privada: a aula funciona, só não fica marcada
  }
}

export function marcarAssistida(id: string): void {
  const ids = new Set(ler().split(",").filter(Boolean)).add(id);
  try {
    window.localStorage.setItem(CHAVE, [...ids].join(","));
    window.dispatchEvent(new Event(AVISO));
  } catch {
    // idem
  }
}

export function useAssistidas(): ReadonlySet<string> {
  const lido = useSyncExternalStore(
    (avisar) => {
      window.addEventListener(AVISO, avisar);
      window.addEventListener("storage", avisar);
      return () => {
        window.removeEventListener(AVISO, avisar);
        window.removeEventListener("storage", avisar);
      };
    },
    ler,
    () => "",
  );
  return new Set(lido.split(",").filter(Boolean));
}
