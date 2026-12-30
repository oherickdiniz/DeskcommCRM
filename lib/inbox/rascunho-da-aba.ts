/**
 * O texto que a pessoa está escrevendo, guardado na ABA a cada tecla.
 *
 * O campo de resposta pode sair da tela no meio da frase: a página recarrega, uma
 * versão nova entra no ar, a conversa muda de lista. Guardar só ao trocar de
 * conversa perdia o texto em todos esses casos.
 *
 * `sessionStorage` e não `localStorage`: vale para esta aba e some com ela. A chave
 * leva pessoa e organização, e `esquecerRascunhos` roda na saída e na sessão
 * expirada: quem entra depois no mesmo computador não encontra texto de outra pessoa.
 */
const PREFIXO = "inbox.rascunho:";

export type RascunhoDaAba = { texto: string; modo: "reply" | "note" };

const chave = (dono: string, conversa: string) => `${PREFIXO}${dono}:${conversa}`;

export function guardarRascunho(dono: string, conversa: string, rascunho: RascunhoDaAba): void {
  try {
    if (rascunho.texto) window.sessionStorage.setItem(chave(dono, conversa), JSON.stringify(rascunho));
    else window.sessionStorage.removeItem(chave(dono, conversa));
  } catch {
    // armazenamento bloqueado ou cheio: o rascunho segue só na memória da tela
  }
}

export function lerRascunho(dono: string, conversa: string): RascunhoDaAba | null {
  try {
    const lido: unknown = JSON.parse(window.sessionStorage.getItem(chave(dono, conversa)) ?? "null");
    if (typeof lido !== "object" || lido === null) return null;
    const { texto, modo } = lido as Partial<RascunhoDaAba>;
    if (typeof texto !== "string" || !texto) return null;
    return { texto, modo: modo === "note" ? "note" : "reply" };
  } catch {
    return null;
  }
}

export function esquecerRascunhos(): void {
  try {
    for (const nome of Object.keys(window.sessionStorage)) {
      if (nome.startsWith(PREFIXO)) window.sessionStorage.removeItem(nome);
    }
  } catch {
    // armazenamento bloqueado: não há o que apagar
  }
}
