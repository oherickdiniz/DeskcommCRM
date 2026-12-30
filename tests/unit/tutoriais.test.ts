import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roteiro from "@/lib/tutoriais/aulas/assumir-e-responder.json";
import medidas from "@/lib/tutoriais/aulas/assumir-e-responder.medidas.json";
import vozes from "@/lib/tutoriais/aulas/assumir-e-responder.vozes.json";
import type { AuthUser } from "@/lib/auth/types";
import { NAV_CATALOG } from "@/lib/navigation/catalogo";
import { enquadrar, noPalco } from "@/lib/tutoriais/camera";
import {
  AULAS,
  aulaPara,
  guiasDe,
  montarAula,
  trilhasDe,
  tutoriaisPorTela,
} from "@/lib/tutoriais/catalogo";
import { escolherVoz, falar, tempoDeLeitura, tocar } from "@/lib/tutoriais/narracao";

const pessoa = (plataforma: boolean) =>
  ({
    is_platform_admin: plataforma,
    platform_admin_scope: plataforma ? "full" : null,
    support: null,
  }) as unknown as AuthUser;

describe("quem vê cada tutorial", () => {
  it("cada login vê o próprio e os de baixo, nunca os de cima", () => {
    expect(trilhasDe(pessoa(true), "admin")).toEqual(["administrador", "dono", "atendente"]);
    expect(trilhasDe(pessoa(false), "admin")).toEqual(["dono", "atendente"]);
    expect(trilhasDe(pessoa(false), "manager")).toEqual(["dono", "atendente"]);
    expect(trilhasDe(pessoa(false), "agent")).toEqual(["atendente"]);
    expect(trilhasDe(pessoa(false), null)).toEqual(["atendente"]);
  });

  it("a aula de um login acima não abre nem pelo endereço", () => {
    expect(aulaPara(["atendente"], "assumir-e-responder")?.id).toBe("assumir-e-responder");
    expect(aulaPara(["dono", "atendente"], "conectar-o-whatsapp")?.trilha).toBe("dono");
    expect(aulaPara(["atendente"], "conectar-o-whatsapp")).toBeNull();
    expect(aulaPara(["atendente"], "nao-existe")).toBeNull();
  });

  it("guia sem aula pronta não aparece", () => {
    const soDoAtendente = AULAS.filter((a) => a.trilha === "atendente");
    expect(guiasDe(["dono", "atendente"]).map((g) => g.trilha)).toEqual(["dono", "atendente"]);
    expect(guiasDe(["dono", "atendente"], soDoAtendente).map((g) => g.trilha)).toEqual(["atendente"]);
    expect(guiasDe(["atendente"]).map((g) => g.trilha)).toEqual(["atendente"]);
  });
});

describe("o botão Tutorial de cada tela", () => {
  const ids = (tela: string, trilhas: Parameters<typeof tutoriaisPorTela>[0]) =>
    (tutoriaisPorTela(trilhas)[tela] ?? []).map((a) => a.id);

  it("oferece só o que o login pode ver, e nada onde não há aula", () => {
    expect(ids("/app/contacts", ["atendente"])).toEqual(["achar-e-cadastrar-contato"]);
    expect(ids("/app/contacts", ["dono", "atendente"])).toContain("importar-contatos");
    expect(ids("/app/campaigns", ["atendente"])).toEqual([]);
    expect(ids("/app/audit", ["dono", "atendente"])).toEqual([]);
  });

  it("mostra primeiro a aula da própria tela, depois a que só passa por ela", () => {
    expect(ids("/app/inbox", ["dono", "atendente"])[0]).toBe("assumir-e-responder");
    expect(ids("/app/inbox", ["dono", "atendente"]).at(-1)).toBe("respostas-prontas");
  });

  it("a aula para todos aparece em qualquer guia e abre para qualquer login", () => {
    for (const guia of guiasDe(["dono", "atendente"]))
      expect(guia.aulas.map((a) => a.id)).toContain("instalar-o-aplicativo");
    expect(aulaPara(["dono"], "instalar-o-aplicativo")?.paraTodos).toBe(true);
  });
});

describe("as aulas publicadas", () => {
  it.each(AULAS)("$id: toda foto existe e a saída leva a uma tela do menu", (aula) => {
    for (const p of aula.passos) expect(existsSync(path.join("public", p.foto)), p.foto).toBe(true);
    expect(NAV_CATALOG.map((d) => d.href as string)).toContain(aula.telas[0]);
  });

  it.each(AULAS)("$id: toda gravação existe, e nenhuma sobra", (aula) => {
    const usados = [
      ...aula.passos.flatMap((p) => [...p.falas.map((f) => f.audio), p.clique?.audio]),
      aula.audioDoFim,
    ].filter((a) => a !== undefined);
    for (const a of usados) expect(existsSync(path.join("public", a)), a).toBe(true);
    // Sem gravação, a pasta não existe. Existindo, o catálogo tem de usá-la: gravar e
    // esquecer de ligar deixa a aula na voz do navegador, sem erro nenhum.
    const pasta = path.join("public/tutoriais", aula.id, "voz");
    const naPasta = existsSync(pasta) ? readdirSync(pasta) : [];
    expect(naPasta.sort()).toEqual(usados.map((a) => path.posix.basename(a)).sort());
  });

  it("frase mudada sem regravar é recusada; sem gravação nenhuma, vale a voz do navegador", () => {
    const outra = structuredClone(roteiro);
    outra.passos[1]!.falas[0]!.texto = "Frase nova.";
    expect(() => montarAula(outra, medidas, vozes)).toThrow(/grave a voz de "Frase nova\."/);
    expect(montarAula(outra, medidas).passos[1]!.falas[0]!.audio).toBeUndefined();
  });

  it("roteiro mudado sem refazer as fotos é recusado", () => {
    const semFoco = structuredClone(roteiro) as { passos: Array<{ falas: Array<{ foco?: unknown }> }> };
    delete semFoco.passos[1]!.falas[0]!.foco;
    expect(() => montarAula(semFoco, medidas)).toThrow(/refaça as fotos, o passo p2 mudou/);
  });
});

describe("a câmera", () => {
  const foto = { w: 1440, h: 900 };
  it("sem foco mostra a tela inteira, centralizada", () => {
    expect(enquadrar({ w: 720, h: 720 }, foto)).toEqual({ escala: 0.5, x: 0, y: 135 });
  });
  it("com foco aproxima até o tamanho real, sem passar dele nem sair da foto", () => {
    const camera = enquadrar({ w: 720, h: 450 }, foto, { x: 0, y: 0, w: 40, h: 30 });
    expect(camera).toEqual({ escala: 1, x: 0, y: 0 });
    const canto = enquadrar({ w: 720, h: 450 }, foto, { x: 1400, y: 870, w: 40, h: 30 });
    expect(canto).toEqual({ escala: 1, x: -720, y: -450 });
  });
  it("em tela cheia a letra passa do tamanho real", () => {
    expect(enquadrar({ w: 1920, h: 900 }, foto, { x: 600, y: 400, w: 40, h: 30 }).escala).toBeGreaterThan(1.4);
  });
  it("alvo largo cabe inteiro no celular", () => {
    const palco = { w: 311, h: 311 };
    const alvo = { x: 548, y: 800, w: 560, h: 26 };
    const caixa = noPalco(enquadrar(palco, foto, alvo), alvo);
    expect(caixa.x).toBeGreaterThanOrEqual(0);
    expect(caixa.x + caixa.w).toBeLessThanOrEqual(palco.w);
  });
});

describe("a voz", () => {
  const voz = (lang: string, name: string) => ({ lang, name, localService: true });
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("prefere a natural do Brasil e nunca lê português com voz de outro idioma", () => {
    const maria = voz("pt-BR", "Microsoft Maria");
    const natural = voz("pt-BR", "Microsoft Francisca Online (Natural)");
    const portugal = voz("pt_PT", "Google português");
    expect(escolherVoz([voz("en-US", "Google US"), portugal, maria, natural])).toBe(natural);
    expect(escolherVoz([portugal, maria])).toBe(maria);
    expect(escolherVoz([portugal])).toBe(portugal);
    expect(escolherVoz([voz("en-US", "Natural")])).toBeNull();
  });

  it("sem voz, a legenda fica o tempo de leitura e avisa uma vez", () => {
    const aoTerminar = vi.fn();
    falar({ texto: "uma frase curta de teste", voz: null, velocidade: 1, aoTerminar });
    vi.advanceTimersByTime(tempoDeLeitura("uma frase curta de teste") - 1);
    expect(aoTerminar).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(aoTerminar).toHaveBeenCalledTimes(1);
  });

  it("navegador que nunca avisa o fim da fala não trava a aula; interrompida, ela se cala", () => {
    const sintese = { speak: vi.fn(), cancel: vi.fn() };
    vi.stubGlobal("window", { speechSynthesis: sintese });
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    const v = voz("pt-BR", "Maria") as unknown as SpeechSynthesisVoice;
    const aoTerminar = vi.fn();
    falar({ texto: "oi", voz: v, velocidade: 1, aoTerminar });
    vi.advanceTimersByTime(60_000);
    expect(aoTerminar).toHaveBeenCalledTimes(1);

    const parar = falar({ texto: "oi", voz: v, velocidade: 1, aoTerminar });
    parar();
    vi.advanceTimersByTime(60_000);
    expect(aoTerminar).toHaveBeenCalledTimes(1);
    expect(sintese.cancel).toHaveBeenCalled();
  });
});

describe("a voz gravada", () => {
  class Som {
    static unico: Som;
    static instancias = 0;
    src = "";
    playbackRate = 1;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    play = vi.fn(() => Promise.resolve());
    pause = vi.fn();
    constructor() {
      Som.unico = this;
      Som.instancias++;
    }
  }
  const fala = { texto: "uma frase curta de teste", audio: "/a.mp3", velocidade: 1.25 };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("Audio", Som);
    vi.stubGlobal("window", {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("segue quando o áudio acaba, e o tocador é sempre o mesmo (exigência do iPhone)", () => {
    const aoTerminar = vi.fn();
    tocar({ ...fala, aoTerminar });
    expect([Som.unico.src, Som.unico.playbackRate]).toEqual(["/a.mp3", 1.25]);
    Som.unico.onended!();
    expect(aoTerminar).toHaveBeenCalledTimes(1);
    tocar({ ...fala, audio: "/b.mp3", aoTerminar })();
    expect(Som.instancias).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(aoTerminar).toHaveBeenCalledTimes(1); // interrompida, não segue
  });

  it.each([
    ["o arquivo falha", () => Som.unico.onerror!()],
    ["a rede para", () => vi.advanceTimersByTime(20_000)],
  ])("quando %s, a aula segue sem travar", (_caso, falhar) => {
    const aoTerminar = vi.fn();
    tocar({ ...fala, aoTerminar });
    falhar();
    vi.advanceTimersByTime(20_000);
    expect(aoTerminar).toHaveBeenCalledTimes(1);
  });
});
