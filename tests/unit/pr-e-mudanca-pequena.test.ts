import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// scripts/pr-e-mudanca-pequena.sh decide se um PR pula e2e, banco e imagens.
// Errar para "sim" deixa mudança sensível entrar na main sem ter sido medida.
function responde(caminhos: string[]): string {
  return execFileSync("bash", ["scripts/pr-e-mudanca-pequena.sh"], {
    input: caminhos.join("\n") + "\n",
    encoding: "utf-8",
  }).trim();
}

const TELA = "app/app/ai/agents/[id]/_components/TestPanel.tsx";

describe("pr-e-mudanca-pequena", () => {
  it("ajuste de tela com teste, tradução, documentação e fragmento é pequeno", () => {
    expect(
      responde([
        TELA,
        "components/inbox/Composer.tsx",
        "tests/unit/x.test.tsx",
        "lib/i18n/dicionario.ts",
        "lib/i18n/traducoes/en.json",
        "docs/custo-da-ia.md",
        ".changes/x.md",
        "README.md",
      ]),
    ).toBe("sim");
  });

  it.each([
    ["lib/auth/niveis.ts"],
    ["app/api/v1/contacts/route.ts"],
    ["app/actions/onboarding/chaveDaIa.ts"],
    ["app/app/metrics/page.tsx"],
    ["app/app/metrics/layout.tsx"],
    ["app/app/ai/credentials/_components/X.tsx"],
    ["app/app/ai/providers/_components/X.tsx"],
    ["app/app/team/_components/X.tsx"],
    ["app/app/settings/api-tokens/_components/X.tsx"],
    ["app/app/webhooks/_components/X.tsx"],
    ["components/ui/button.tsx"],
    ["components/shell/Sidebar.tsx"],
    ["components/auth/X.tsx"],
    ["components/cobranca/X.tsx"],
    ["components/connections/X.tsx"],
    ["components/pasta-nova/X.tsx"],
    ["components/inbox/regra.ts"],
    ["app/globals.css"],
    ["proxy.ts"],
    ["package.json"],
    ["supabase/baseline.sql"],
    ["tests/e2e/x.spec.ts"],
    ["tests/invariants/x.test.ts"],
    ["tests/setup/vitest.setup.ts"],
    [".github/workflows/ci.yml"],
    ["scripts/pr-e-mudanca-pequena.sh"],
    ["hostgator-setup-kit/install.sh"],
    ["Dockerfile"],
  ])("%s, mesmo junto de um ajuste de tela, roda tudo", (caminho) => {
    expect(responde([TELA, caminho])).toBe("nao");
  });

  it("entrada vazia roda tudo", () => {
    expect(responde([])).toBe("nao");
  });

  it("até 10 telas é pequena; 11 não é", () => {
    const telas = Array.from({ length: 11 }, (_, i) => `components/inbox/T${i}.tsx`);
    expect(responde(telas.slice(0, 10))).toBe("sim");
    expect(responde(telas)).toBe("nao");
  });

  it.each([["e2e.yml"], ["ci.yml"], ["publish-image.yml"]])(
    "%s baixa o script, vê o nome antigo de arquivo renomeado e não pergunta fora de PR",
    (arquivo) => {
      const yml = readFileSync(`.github/workflows/${arquivo}`, "utf-8");
      expect(yml).toMatch(/sparse-checkout: \|\n.*\n\s+scripts\/pr-e-mudanca-pequena\.sh/);
      expect(yml).toContain(".previous_filename // empty");
      const foraDePr = yml.indexOf('if [ "${GITHUB_EVENT_NAME}" != "pull_request" ]; then');
      expect(foraDePr).toBeGreaterThan(0);
      expect(yml.indexOf("bash scripts/pr-e-mudanca-pequena.sh")).toBeGreaterThan(foraDePr);
    },
  );
});
