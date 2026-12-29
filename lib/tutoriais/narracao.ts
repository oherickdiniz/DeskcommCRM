/**
 * A voz da aula. Primeiro a GRAVADA, que vai junto com o CRM: tocar não custa
 * nada, não usa chave e não manda nada para fora. Sem gravação, ou se o áudio
 * não tocar, a voz do próprio navegador (`speechSynthesis`). Sem voz em
 * português, a aula segue pelas legendas, no tempo de leitura.
 */
const PALAVRAS_POR_SEGUNDO = 2.4;
/** As vozes dos sistemas leem devagar no ritmo 1: medido, 1,8 palavra por segundo. */
const RITMO = 1.2;

/** Quanto tempo a legenda fica na tela quando não há voz, em ms. */
export function tempoDeLeitura(texto: string, velocidade = 1): number {
  const palavras = texto.trim().split(/\s+/).length;
  return Math.max(2_000, ((palavras / PALAVRAS_POR_SEGUNDO) * 1000 + 600) / velocidade);
}

type Voz = Pick<SpeechSynthesisVoice, "lang" | "name" | "localService">;

/** As vozes "naturais" soam bem melhor; português do Brasil vem antes do de Portugal. */
export function escolherVoz<V extends Voz>(vozes: readonly V[]): V | null {
  const nota = (v: V) => {
    const idioma = v.lang.toLowerCase().replace("_", "-");
    if (!idioma.startsWith("pt")) return 0;
    return (idioma === "pt-br" ? 10 : 1) + (/natural|neural/i.test(v.name) ? 3 : /google/i.test(v.name) ? 2 : 0);
  };
  return vozes.reduce<V | null>((melhor, v) => (nota(v) > (melhor ? nota(melhor) : 0) ? v : melhor), null);
}

export function vozDoNavegador(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  return escolherVoz(window.speechSynthesis.getVoices());
}

/** Avisa quando as vozes carregam: no Chrome a lista chega vazia primeiro. */
export function aoMudarAsVozes(aviso: () => void): () => void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return () => {};
  const sintese = window.speechSynthesis;
  sintese.addEventListener?.("voiceschanged", aviso);
  return () => sintese.removeEventListener?.("voiceschanged", aviso);
}

type Leitura = {
  texto: string;
  voz: SpeechSynthesisVoice | null;
  velocidade: number;
  aoTerminar: () => void;
};

/**
 * UM tocador para a aula inteira: o iPhone só deixa tocar sozinho o elemento que
 * já tocou uma vez a partir de um toque da pessoa (o "Começar a aula").
 */
let tocador: HTMLAudioElement | null = null;

/** Toca a fala gravada, com o mesmo contrato de `falar`. Falhou, a voz do navegador assume. */
export function tocar(fala: Omit<Leitura, "voz"> & { audio: string }): () => void {
  const som = (tocador ??= new Audio());
  let calar = () => {};
  let acabou = false;
  const soltar = () => {
    acabou = true;
    clearTimeout(relogio);
    som.onended = null;
    som.onerror = null;
    som.pause();
  };
  const reserva = () => {
    if (acabou) return;
    soltar();
    calar = falar({ ...fala, voz: vozDoNavegador() });
  };
  // Rede parada não avisa nada: sem este relógio a aula ficaria muda para sempre.
  const relogio = setTimeout(reserva, tempoDeLeitura(fala.texto, fala.velocidade) * 2 + 4_000);
  som.onended = () => {
    if (acabou) return;
    soltar();
    fala.aoTerminar();
  };
  som.onerror = reserva;
  som.src = fala.audio;
  som.playbackRate = fala.velocidade;
  som.play().catch(reserva);
  return () => {
    soltar();
    calar();
  };
}

/**
 * Lê a fala em voz alta (ou só conta o tempo, sem `voz`) e chama `aoTerminar`
 * uma única vez. Devolve quem interrompe; interrompida, não chama nada.
 */
export function falar(fala: Leitura): () => void {
  let acabou = false;
  const terminar = () => {
    if (acabou) return;
    acabou = true;
    clearTimeout(relogio);
    fala.aoTerminar();
  };
  const leitura = tempoDeLeitura(fala.texto, fala.velocidade);
  // Com voz, o relógio é rede de segurança: há navegador que nunca avisa que acabou.
  const relogio = setTimeout(terminar, fala.voz ? leitura * 2 + 4_000 : leitura);
  if (fala.voz) {
    const u = new SpeechSynthesisUtterance(fala.texto);
    u.voice = fala.voz;
    u.lang = fala.voz.lang;
    u.rate = fala.velocidade * RITMO;
    u.onend = terminar;
    u.onerror = () => {
      if (acabou) return;
      // A voz falhou: a legenda ainda precisa do tempo de ser lida.
      clearTimeout(relogio);
      setTimeout(terminar, leitura);
    };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }
  return () => {
    acabou = true;
    clearTimeout(relogio);
    if (fala.voz) window.speechSynthesis.cancel();
  };
}
