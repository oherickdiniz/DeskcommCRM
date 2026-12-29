/**
 * Fotografa as aulas narradas da tela Tutoriais (`lib/tutoriais/aulas/*.json`):
 * executa cada passo no app REAL, com o login da trilha, e mede cada destaque.
 *
 * Mesma bancada e mesmas ferramentas do curso (docs/runbooks/atualizar-curso.md):
 *   pnpm exec tsx --env-file=.env.e2e curso/capturar-tutoriais.ts [aula]
 *
 * Semeie com CURSO_MARCA=curso/marca-dos-tutoriais.json: a foto vai para o cliente de
 * qualquer revenda, então a tela fotografada leva uma marca fictícia.
 *
 * CURSO_ANTES_DA_LICAO (opcional): comando rodado antes de cada aula, em geral a
 * semente, porque as aulas mudam o estado (assumir, fechar).
 *
 * Saída: public/tutoriais/<aula>/<passo>.jpg e lib/tutoriais/aulas/<aula>.medidas.json.
 * Sai com 1 se algum alvo não foi achado, sem tocar na aula que falhou.
 */
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { type Medidas, Roteiro } from "@/lib/tutoriais/roteiro";

import {
  CSS_DE_FOTO,
  entrar,
  esperarCarregar,
  executar,
  localizar,
  medir,
  tirarFocoDeClique,
} from "./capturar";
import { commitDaFoto } from "./configuracao";
import { exigirHttpLocal } from "./seguranca";

const RAIZ = process.cwd();
const AULAS = path.join(RAIZ, "lib", "tutoriais", "aulas");
const URL_BASE = exigirHttpLocal(process.env.CURSO_URL ?? "http://127.0.0.1:3460");
/**
 * Fora da foto: o botão da ferramenta de desenvolvimento (só existe em `next dev`)
 * e o aviso de instalação sem Google, que não é assunto de quem atende.
 */
const SEM_FERRAMENTAS =
  ".tsqd-parent-container,[data-testid='google-nao-configurado']{display:none!important}";
// o mesmo tamanho em que `medir` recorta as caixas (curso/capturar.ts)
/** O sistema lê as medidas para mostrar o botão Tutorial: trocá-las com ele aberto muda a tela no
 *  meio da foto. Fotografando várias aulas, junte-as numa pasta à parte e copie no fim. */
const MEDIDAS = process.env.CURSO_PASTA_DAS_MEDIDAS || AULAS;
const FOTO = { width: 1440, height: 900 };
/** A conta de demonstração de cada trilha (curso/saida/contas.json). */
const CONTA = { administrador: "admin", dono: "manager", atendente: "agent" } as const;

async function main() {
  const { chromium } = await import("@playwright/test");
  const filtro = process.argv[2];
  const roteiros = readdirSync(AULAS)
    .filter((f) => /^[a-z0-9-]+\.json$/.test(f)) // sem os .medidas.json e .vozes.json
    .filter((f) => !filtro || f === `${filtro}.json`)
    .map((f) => Roteiro.parse(JSON.parse(readFileSync(path.join(AULAS, f), "utf8"))));
  if (!roteiros.length) throw new Error("nenhuma aula com esse nome");

  const browser = await chromium.launch({
    channel: process.env.CURSO_BROWSER_CHANNEL || undefined,
    args: ["--lang=pt-BR"],
  });
  const falhas: string[] = [];
  for (const aula of roteiros) {
    if (process.env.CURSO_ANTES_DA_LICAO)
      execSync(process.env.CURSO_ANTES_DA_LICAO, { stdio: "inherit" });
    const ctx = await browser.newContext({
      viewport: FOTO,
      deviceScaleFactor: 1.5,
      locale: "pt-BR",
      timezoneId: "America/Sao_Paulo",
    });
    const page = await ctx.newPage();
    const fotos: Array<[string, Buffer]> = [];
    const passos: Medidas["passos"] = {};
    let onde = "login";
    try {
      await entrar(page, CONTA[aula.trilha], URL_BASE);
      for (const passo of aula.passos) {
        onde = passo.id;
        if (passo.rota) await page.goto(URL_BASE + passo.rota);
        await esperarCarregar(page);
        await page.addStyleTag({ content: CSS_DE_FOTO + SEM_FERRAMENTAS });
        for (const acao of passo.antes) await executar(page, acao);
        await esperarCarregar(page);
        const alvos = [...passo.falas.map((f) => f.foco), passo.clicar];
        for (const alvo of alvos)
          if (alvo) await localizar(page, alvo).scrollIntoViewIfNeeded({ timeout: 8_000 });
        await page.mouse.move(0, FOTO.height - 1);
        await tirarFocoDeClique(page);
        await page.waitForTimeout(400);
        const falas = [];
        for (const f of passo.falas) falas.push(f.foco ? await medir(page, f.foco) : null);
        passos[passo.id] = { falas, clicar: passo.clicar ? await medir(page, passo.clicar) : null };
        fotos.push([passo.id, await page.screenshot({ type: "jpeg", quality: 72 })]);
        console.info(`ok   ${aula.id}/${passo.id}`);
      }
      // Só grava a aula inteira: foto nova com medida velha destacaria o lugar errado.
      const pasta = path.join(RAIZ, "public", "tutoriais", aula.id);
      mkdirSync(pasta, { recursive: true });
      for (const [id, foto] of fotos) writeFileSync(path.join(pasta, `${id}.jpg`), foto);
      const medidas: Medidas = {
        largura: FOTO.width,
        altura: FOTO.height,
        capturado_em: new Date().toISOString(),
        commit_fonte: commitDaFoto(),
        passos,
      };
      writeFileSync(
        path.join(MEDIDAS, `${aula.id}.medidas.json`),
        JSON.stringify(medidas, null, 2) + "\n",
      );
    } catch (e) {
      falhas.push(`${aula.id}/${onde}`);
      console.info(`FALHA ${aula.id}/${onde}: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
      const saida = path.join(RAIZ, "curso", "saida");
      mkdirSync(saida, { recursive: true });
      await page
        .screenshot({ path: path.join(saida, `falha-tutorial-${aula.id}-${onde}.jpg`), type: "jpeg", quality: 60 })
        .catch(() => {});
    } finally {
      await ctx.close();
    }
  }
  await browser.close();
  if (falhas.length) process.exit(1);
}

void main();
