import { describe, expect, it } from "vitest";

import { lerNumerosColados } from "./leva-da-planilha";

describe("lerNumerosColados", () => {
  it("aceita um por linha, com ou sem o 55, e não repete o mesmo número", () => {
    expect(lerNumerosColados("5511988887777\n11988887777\n+55 (11) 98888-7777\n21 97777-6666")).toEqual({
      validos: ["+5511988887777", "+5521977776666"],
      invalidos: [],
    });
  });

  it("aceita vírgula, ponto e vírgula e linhas vazias do Windows", () => {
    expect(lerNumerosColados("11988887777, 21977776666;\r\n\r\n31966665555\r\n").validos).toHaveLength(3);
  });

  it("devolve como foi digitado o que não é telefone", () => {
    expect(lerNumerosColados("Maria\n123\n11988887777")).toEqual({
      validos: ["+5511988887777"],
      invalidos: ["Maria", "123"],
    });
  });
});
