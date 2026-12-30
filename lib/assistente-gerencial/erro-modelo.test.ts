import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

import { tratarErroDoModelo } from "./erro-modelo";

const recusa = (mensagem: string) => Object.assign(new Error(mensagem), { statusCode: 400 });

describe("tratarErroDoModelo", () => {
  it("modelo que só escolhe ferramenta: diz o que trocar, e não manda tentar de novo", async () => {
    // O 503 fazia a tela repetir a chamada três vezes e apontar para os logs.
    const r = tratarErroDoModelo(
      recusa("The toolcall model requires a non-empty 'tools' array; it can only respond with a tool choice"),
      { requestId: "r1" },
    );
    expect(r.status).toBe(422);
    const { error } = await r.json();
    expect(error.code).toBe("ai_invalid_model");
    expect(error.message).toContain("Provedores de IA");
  });

  it("falha que ninguém reconhece continua indisponível", async () => {
    const r = tratarErroDoModelo(recusa("Bad Request"), { requestId: "r2" });
    expect(r.status).toBe(503);
    expect((await r.json()).error.code).toBe("ai_unavailable");
  });
});
