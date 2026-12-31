// @vitest-environment node
/**
 * Quem pode receber o endereço do repositório do produto (a regra pura em
 * `lib/branding.ts`). O quadro que pedia a estrela saiu das telas; a regra fica
 * porque é a única saída do endereço, usada para conferir os links dos recados.
 */
import { describe, expect, it } from "vitest";

import { DEFAULT_APP_NAME, enderecoDoPedidoDeEstrela } from "@/lib/branding";

const PRODUTO = { name: DEFAULT_APP_NAME, logoUrl: null };
const NOME_DO_REVENDEDOR = { name: "Acme CRM", logoUrl: null };
const LOGO_DO_REVENDEDOR = { name: DEFAULT_APP_NAME, logoUrl: "https://cdn.acme.test/logo.png" };

describe("quem vê o pedido de estrela", () => {
  it("o dono da instalação, com a marca do produto na instalação e na organização", () => {
    expect(
      enderecoDoPedidoDeEstrela({
        adminDaPlataforma: true,
        marcaDaInstalacao: PRODUTO,
        marcaDaOrganizacao: PRODUTO,
      }),
    ).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+$/);
  });

  it("quem não é dono da instalação nunca vê, mesmo com a marca do produto", () => {
    expect(
      enderecoDoPedidoDeEstrela({
        adminDaPlataforma: false,
        marcaDaInstalacao: PRODUTO,
        marcaDaOrganizacao: PRODUTO,
      }),
    ).toBeNull();
  });

  it.each([
    ["nome trocado na instalação", NOME_DO_REVENDEDOR, PRODUTO],
    ["logo trocado na instalação", LOGO_DO_REVENDEDOR, PRODUTO],
    ["nome trocado na organização", PRODUTO, NOME_DO_REVENDEDOR],
    ["logo trocado na organização", PRODUTO, LOGO_DO_REVENDEDOR],
  ])("%s → não aparece", (_caso, marcaDaInstalacao, marcaDaOrganizacao) => {
    expect(
      enderecoDoPedidoDeEstrela({ adminDaPlataforma: true, marcaDaInstalacao, marcaDaOrganizacao }),
    ).toBeNull();
  });
});
