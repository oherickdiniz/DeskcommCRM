/**
 * DE ONDE O CHAT DA AJUDA TIRA AS RESPOSTAS: os passo a passo de `curso/licoes`,
 * as aulas narradas e os complementos. Nenhum dado de cliente entra aqui.
 *
 * As lições são lidas do disco, e não importadas: são 2 MB de JSON com os
 * seletores da captura, e importá-las poria tudo no pacote e no typecheck.
 * `next.config.ts` as leva para a imagem (`outputFileTracingIncludes`).
 */
import "server-only";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { Modulo } from "@/curso/licao";
import { logger } from "@/lib/logger";
import { AULAS, type Aula, type Trilha } from "@/lib/tutoriais/catalogo";

import { COMPLEMENTOS } from "./complementos";

export type Guia = {
  titulo: string;
  tela: string;
  nomeDaTela: string;
  texto: string;
  /** Preenchido só quando o guia é uma aula narrada, que a pessoa pode assistir. */
  aula?: { id: string; trilha: Trilha; paraTodos: boolean };
};

const PASTA = path.join(process.cwd(), "curso", "licoes");

export function guiasDoModulo(cru: unknown): Guia[] {
  const modulo = Modulo.parse(cru);
  return modulo.licoes.map((licao) => ({
    titulo: licao.titulo,
    tela: modulo.tela,
    nomeDaTela: modulo.titulo,
    texto: [
      licao.objetivo,
      ...licao.passos.map((p, i) => `${i + 1}. ${p.texto}${p.dica ? ` (${p.dica})` : ""}`),
    ].join("\n"),
  }));
}

export function guiaDaAula(aula: Aula, nomes: ReadonlyMap<string, string>): Guia {
  const tela = aula.abrir.href.split("?")[0]!;
  return {
    titulo: aula.titulo,
    tela,
    nomeDaTela: nomes.get(tela) ?? aula.abrir.rotulo.replace(/^Abrir (o |a |os |as )?/, ""),
    texto: [
      aula.resumo,
      ...aula.passos.map((p) => [...p.falas.map((f) => f.texto), p.clique?.pedido ?? ""].join(" ")),
    ].join("\n"),
    aula: { id: aula.id, trilha: aula.trilha, paraTodos: aula.paraTodos === true },
  };
}

async function carregar(): Promise<Guia[]> {
  const doCurso: Guia[] = [];
  try {
    const arquivos = (await readdir(PASTA)).filter((f) => f.endsWith(".json")).sort();
    for (const arquivo of arquivos)
      doCurso.push(...guiasDoModulo(JSON.parse(await readFile(path.join(PASTA, arquivo), "utf8"))));
  } catch (erro) {
    // Sem os passo a passo o chat ainda responde pelas aulas; o registro diz por que piorou.
    logger.error("[ajuda] passo a passo do curso indisponível", {
      erro: erro instanceof Error ? erro.message : String(erro),
    });
  }
  const nomes = new Map(doCurso.map((g) => [g.tela, g.nomeDaTela]));
  return [...COMPLEMENTOS, ...doCurso, ...AULAS.map((a) => guiaDaAula(a, nomes))];
}

let guardado: Promise<Guia[]> | undefined;
/** O conteúdo só muda com uma versão nova: lê uma vez por processo. */
export function guiasDaAjuda(): Promise<Guia[]> {
  return (guardado ??= carregar());
}
