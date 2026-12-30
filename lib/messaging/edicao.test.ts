import { describe, expect, it } from "vitest";

import {
  dentroDaJanelaDeEdicao, JANELA_EDICAO_MS, podeEditarTextoDe, textoEnviadoEditavel, type MensagemEditavel,
} from "./edicao";

const base: MensagemEditavel = {
  direction: "outbound", type: "text", status: "delivered", sent_via: "external_device",
  sent_by_user_id: null, external_id: "ABC", revoked_at: null, sent_at: "2026-12-30T12:00:00Z", body: "oi",
};
const atendente = { userId: "eu", gestor: false };
const gestor = { userId: "eu", gestor: true };

describe("textoEnviadoEditavel", () => {
  it("vale para texto nosso que o canal recebeu, de qualquer origem do número", () => {
    for (const sent_via of ["user", "crm", "external_device", "ai", "automation"]) {
      expect(textoEnviadoEditavel({ ...base, sent_via }), sent_via).toBe(true);
    }
  });

  it.each([
    ["recebida", { direction: "inbound" }],
    ["foto", { type: "image" }],
    ["na fila", { status: "queued" }],
    ["falhou", { status: "failed" }],
    ["sem id do canal", { external_id: null }],
    ["apagada", { revoked_at: "2026-12-30T12:01:00Z" }],
    ["sem texto", { body: null }],
    ["aviso do sistema", { sent_via: "system" }],
  ])("não vale: %s", (_, troca) => {
    expect(textoEnviadoEditavel({ ...base, ...troca })).toBe(false);
  });
});

describe("podeEditarTextoDe", () => {
  it("celular, IA e automação: qualquer atendente", () => {
    for (const sent_via of ["external_device", "ai", "automation"]) {
      expect(podeEditarTextoDe({ sent_via, sent_by_user_id: null }, atendente), sent_via).toBe(true);
    }
  });

  it("digitada no CRM: quem escreveu, ou o gestor", () => {
    expect(podeEditarTextoDe({ sent_via: "user", sent_by_user_id: "eu" }, atendente)).toBe(true);
    expect(podeEditarTextoDe({ sent_via: "user", sent_by_user_id: "colega" }, atendente)).toBe(false);
    expect(podeEditarTextoDe({ sent_via: "user", sent_by_user_id: "colega" }, gestor)).toBe(true);
    expect(podeEditarTextoDe({ sent_via: "user", sent_by_user_id: null }, atendente)).toBe(false);
  });

  it("origem desconhecida não ganha o gesto", () => {
    expect(podeEditarTextoDe({ sent_via: "system" }, gestor)).toBe(false);
  });
});

it("a janela fecha depois dos 15 minutos", () => {
  const saiu = new Date(base.sent_at).getTime();
  expect(dentroDaJanelaDeEdicao(base, saiu + JANELA_EDICAO_MS)).toBe(true);
  expect(dentroDaJanelaDeEdicao(base, saiu + JANELA_EDICAO_MS + 1)).toBe(false);
});
