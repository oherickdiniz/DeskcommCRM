import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const proxima = (changelog: string, tags: string[]) =>
  execFileSync("bash", ["scripts/proxima-versao-do-fork.sh", changelog], {
    input: tags.join("\n"),
    encoding: "utf8",
    stdio: "pipe",
  }).trim();

describe("a versão que o merge publica no fork", () => {
  it("sobe o último número da maior já publicada, em ordem numérica", () => {
    expect(proxima("1.178.0", ["v1.178.9", "v1.178.10", "v1.178.0"])).toBe("1.178.11");
  });

  it("usa a versão do projeto original quando ela é maior que todas", () => {
    expect(proxima("1.180.0", ["v1.178.4"])).toBe("1.180.0");
  });

  it("nunca repete um número já publicado", () => {
    expect(proxima("1.178.4", ["v1.178.4"])).toBe("1.178.5");
  });

  it("ignora tag que não é versão, e aceita repositório sem tag", () => {
    expect(proxima("1.178.0", ["v9.0.0-rc1", "jmpo/v2.0.0"])).toBe("1.178.0");
    expect(proxima("1.178.0", [])).toBe("1.178.0");
  });

  it("recusa CHANGELOG sem versão legível", () => {
    expect(() => proxima("", ["v1.178.4"])).toThrow();
  });
});
