import type { Metadata } from "next";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { guiasDe, trilhasDe } from "@/lib/tutoriais/catalogo";

import { ListaDeTutoriais } from "./_client";

export const metadata: Metadata = { title: "Tutoriais" };
export const dynamic = "force-dynamic";

export default async function TutoriaisPage() {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  const guias = guiasDe(trilhasDe(user, org?.role ?? null));
  return (
    <ListaDeTutoriais
      guias={guias.map((g) => ({
        trilha: g.trilha,
        aulas: g.aulas.map((a) => ({
          id: a.id,
          titulo: a.titulo,
          resumo: a.resumo,
          minutos: a.minutos,
          capa: a.passos[0]!.foto,
        })),
      }))}
    />
  );
}
