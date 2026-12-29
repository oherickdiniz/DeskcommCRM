/**
 * O ROTEIRO de uma aula narrada (`lib/tutoriais/aulas/<id>.json`): o que a voz
 * diz, o que fica em destaque e onde a pessoa clica. Roteiro é DADO.
 *
 * `curso/capturar-tutoriais.ts` executa cada passo no app real, fotografa e mede
 * os destaques em `<id>.medidas.json`. Alvo que sumiu da tela falha na captura,
 * em vez de virar um destaque apontando para o nada.
 */
import { z } from "zod";

import { Acao, Alvo } from "@/curso/licao";

export const TRILHAS = ["administrador", "dono", "atendente"] as const;

export const Fala = z
  .object({
    /** Curta: o Chrome corta falas longas no meio. */
    texto: z.string().min(1).max(160),
    /** O que fica em destaque enquanto a voz fala. Ausente = a tela inteira. */
    foco: Alvo.optional(),
  })
  .strict();

export const PassoNarrado = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    /** Rota a abrir antes do passo. Ausente = continua na tela do passo anterior. */
    rota: z.string().startsWith("/").optional(),
    antes: z.array(Acao).default([]),
    falas: z.array(Fala).min(1),
    /** Onde a pessoa clica para seguir. Ausente = a aula segue sozinha. */
    clicar: Alvo.optional(),
    pedido: z.string().min(1).max(160).optional(),
  })
  .strict()
  .refine((p) => (p.clicar === undefined) === (p.pedido === undefined), {
    message: "`clicar` e `pedido` andam juntos",
  });

export const Roteiro = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    trilha: z.enum(TRILHAS),
    /** Aparece em todo guia, não só no da própria trilha (ex.: instalar o aplicativo). */
    paraTodos: z.literal(true).optional(),
    titulo: z.string().min(1),
    resumo: z.string().min(1),
    fim: z.string().min(1).max(160),
    /** A tela que a aula ensina: a saída depois do fim. */
    abrir: z.object({ href: z.string().startsWith("/"), rotulo: z.string().min(1) }).strict(),
    passos: z.array(PassoNarrado).min(1),
  })
  .strict()
  .refine((r) => r.passos[0]?.rota !== undefined, { message: "o primeiro passo precisa de rota" })
  .refine((r) => new Set(r.passos.map((p) => p.id)).size === r.passos.length, {
    message: "ids de passo repetidos",
  });
export type Roteiro = z.infer<typeof Roteiro>;

const CaixaMedida = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).strict();

export const Medidas = z
  .object({
    largura: z.number().int().positive(),
    altura: z.number().int().positive(),
    capturado_em: z.string(),
    commit_fonte: z.string(),
    passos: z.record(
      z.string(),
      z.object({ falas: z.array(CaixaMedida.nullable()), clicar: CaixaMedida.nullable() }).strict(),
    ),
  })
  .strict();
export type Medidas = z.infer<typeof Medidas>;

/**
 * A narração gravada (`<id>.vozes.json`): cada texto do roteiro e o arquivo que o
 * diz, em `public/tutoriais/<id>/voz/`. A chave é o TEXTO de propósito: mudou a
 * frase, a gravação antiga deixa de valer e a aula não abre até regravar.
 */
export const Vozes = z
  .object({
    modelo: z.string().min(1),
    arquivos: z.record(z.string(), z.string().regex(/^[a-z0-9-]+\.mp3$/)),
  })
  .strict();
