/**
 * Os três níveis de acesso, pela tela: Secretária < Dono < administrador da
 * plataforma (`lib/auth/niveis.ts`).
 *
 * O resto da suíte roda com `NIVEIS_DE_ACESSO=original` (scripts/gerar-env-e2e.sh),
 * porque as jornadas do projeto de origem mexem em telas técnicas como admin da
 * empresa. Esta spec sobe um SEGUNDO `next start`, do mesmo build, com os três
 * níveis ligados: é a única prova deles no navegador.
 */
import { spawn, type ChildProcess } from "node:child_process";
import * as path from "node:path";

import { createClient } from "@supabase/supabase-js";

import { credenciaisSupabaseDeTeste } from "../../scripts/lib/env-de-teste";
import { lerCreds, loginComoAdmin, loginComoDono } from "./helpers/login-admin";
import { expect, test, type Page } from "./helpers/test";

const PORTA = 3011;
const BASE = `http://localhost:${PORTA}`;
const CONTATO = `Contato Niveis ${Date.now()}`;
const SEM_PERMISSAO = /403 — Sem permissão/;

const { url, serviceRole } = credenciaisSupabaseDeTeste();
const admin = createClient(url, serviceRole, { auth: { persistSession: false } });

let servidor: ChildProcess | undefined;
let contatoId: string | undefined;

test.use({ baseURL: BASE });
test.setTimeout(180_000);

test.beforeAll(async () => {
  const creds = lerCreds() as ReturnType<typeof lerCreds> & { org_id: string };
  const { data, error } = await admin
    .from("contacts")
    .insert({ organization_id: creds.org_id, name: CONTATO })
    .select("id")
    .single();
  if (error) throw new Error(`contato de teste: ${error.message}`);
  contatoId = data.id as string;

  servidor = spawn(
    process.execPath,
    [path.join("node_modules", "next", "dist", "bin", "next"), "start", "--port", String(PORTA)],
    { env: { ...process.env, NODE_ENV: "production", NIVEIS_DE_ACESSO: "" }, stdio: "inherit" },
  );
  await expect
    .poll(async () => (await fetch(`${BASE}/login`).catch(() => null))?.status ?? 0, {
      timeout: 60_000,
      message: "o servidor com os três níveis não subiu",
    })
    .toBe(200);
});

test.afterAll(async () => {
  servidor?.kill("SIGTERM");
  if (contatoId) await admin.from("contacts").delete().eq("id", contatoId);
});

async function recusada(page: Page, tela: string): Promise<void> {
  await page.goto(tela);
  await page.waitForURL(/\/403/);
  await expect(page.getByRole("heading", { name: SEM_PERMISSAO }), tela).toBeVisible();
}

async function abreContato(page: Page): Promise<void> {
  await page.goto("/app/contacts");
  await page.getByPlaceholder("Buscar por nome, email ou telefone…").fill(CONTATO);
  // O botão de editar é o controle: a linha carregou com as ações dela.
  await expect(page.getByRole("button", { name: `Editar contato ${CONTATO}` })).toBeVisible({ timeout: 30_000 });
}

const excluir = (page: Page) => page.getByRole("button", { name: `Excluir contato ${CONTATO}` });

test("Secretária: usa os contatos, sem excluir, sem relatórios e sem telas técnicas", async ({ page }, info) => {
  const creds = lerCreds();
  await page.goto("/login");
  await page.locator("#email").fill(creds.users.agent!.email);
  await page.locator("#password").fill(creds.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(/\/app\//);

  await abreContato(page);
  await expect(excluir(page)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("secretaria-contatos.png") });

  // O servidor recusa, não só a tela.
  const apagar = await page.request.delete(`/api/v1/contacts/${contatoId}`);
  expect(apagar.status()).toBe(403);
  const { data } = await admin.from("contacts").select("id").eq("id", contatoId!);
  expect(data).toHaveLength(1);

  for (const tela of ["/app/metrics", "/app/activities", "/app/ai/credentials", "/app/settings/api-tokens"]) {
    await recusada(page, tela);
  }
});

test("Dono: vê relatórios e exclui contatos, mas não alcança as telas técnicas", async ({ page }, info) => {
  await loginComoAdmin(page, lerCreds());

  await abreContato(page);
  await expect(excluir(page)).toBeVisible();

  await page.goto("/app/metrics");
  await expect(page.getByRole("heading", { name: "Desempenho", exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("dono-desempenho.png") });

  // As automações continuam dele; receber dados de fora, não.
  await page.goto("/app/webhooks");
  await expect(page.getByRole("tab", { name: "Automações" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Receber dados" })).toHaveCount(0);

  for (const tela of ["/app/ai/credentials", "/app/ai/providers", "/app/settings/api-tokens"]) {
    await recusada(page, tela);
  }
});

test("Administrador da plataforma: alcança as telas técnicas", async ({ page }, info) => {
  await loginComoDono(page, lerCreds());

  await page.goto("/app/ai/credentials");
  await expect(page.getByRole("heading", { name: "Chaves de acesso à IA" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("plataforma-chaves.png") });

  await page.goto("/app/settings/api-tokens");
  await expect(page.getByRole("heading", { name: "API Tokens" })).toBeVisible();
});
