/**
 * O que o chat pode ensinar a ESTA pessoa. A régua das telas é a mesma do menu
 * (`destinosDaInterface`): o chat nunca manda alguém para uma tela que ela não abre.
 */
import { menuDePlataforma, telaSoDaPlataforma } from "@/lib/auth/niveis";
import type { AuthUser, Role } from "@/lib/auth/types";
import type { ModuloOpcional } from "@/lib/instalacao/modulos";
import { canSee, destinosDaInterface, permitidos } from "@/lib/navigation/interface";
import type { CapacidadeDaOrganizacao } from "@/lib/organizacao/capacidades";
import { trilhasDe, type Trilha } from "@/lib/tutoriais/catalogo";

import type { Guia } from "./base";

export type Alcance = {
  nivel: Trilha;
  trilhas: readonly Trilha[];
  telas: ReadonlySet<string>;
  /** Existem no sistema, mas esta pessoa não abre. Só o nome e com quem falar. */
  fora: ReadonlyArray<{ nome: string; quem: string }>;
  plataforma: boolean;
};

export function alcanceDe(p: {
  user: AuthUser;
  papel: Role;
  interfaceDaOrganizacao: unknown;
  modulos: readonly ModuloOpcional[];
  capacidades: readonly CapacidadeDaOrganizacao[];
}): Alcance {
  const plataforma = menuDePlataforma(p.user);
  const trilhas = trilhasDe(p.user, p.papel);
  const telas = new Set<string>(
    destinosDaInterface(
      p.interfaceDaOrganizacao,
      plataforma,
      p.papel,
      p.modulos,
      p.capacidades,
    ).map((d) => d.href),
  );
  const fora = permitidos(true, p.papel, p.modulos, p.capacidades)
    .filter((d) => !telas.has(d.href))
    .map((d) => ({
      nome: d.label,
      quem: telaSoDaPlataforma(d.href)
        ? "administrador do sistema"
        : canSee(d, plataforma, p.papel)
          ? "dono da empresa (a tela foi tirada do menu)"
          : "dono da empresa",
    }));
  return { nivel: trilhas[0]!, trilhas, telas, fora, plataforma };
}

export function guiasAoAlcance(guias: readonly Guia[], a: Alcance): Guia[] {
  return guias.filter((g) => {
    if (g.aula && !g.aula.paraTodos && !a.trilhas.includes(g.aula.trilha)) return false;
    // Fora do catálogo do menu (o Admin e a atualização do sistema): só a plataforma.
    return a.telas.has(g.tela) || (a.plataforma && !telaDoMenu(g.tela));
  });
}

const DO_MENU = new Set<string>(permitidos(true, "admin").map((d) => d.href));
const telaDoMenu = (href: string) => DO_MENU.has(href);
