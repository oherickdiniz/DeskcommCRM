import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AulaNarrada } from "@/components/tutoriais/AulaNarrada";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { traduzir } from "@/lib/i18n/dicionario";
import { aulaPara, trilhasDe } from "@/lib/tutoriais/catalogo";
import { CaretLeft } from "@/lib/ui/icons";

export const metadata: Metadata = { title: "Tutoriais" };
export const dynamic = "force-dynamic";

export default async function AulaPage({
  params,
  searchParams,
}: {
  params: Promise<{ aula: string }>;
  searchParams: Promise<{ de?: string | string[] }>;
}) {
  const { aula: id } = await params;
  const { de } = await searchParams;
  // Só volta para dentro do sistema: o endereço vem da barra do navegador.
  const volta = typeof de === "string" && de.startsWith("/app/") ? de : null;
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  // Aula de um login acima do seu não existe para esta pessoa.
  const aula = aulaPara(trilhasDe(user, org?.role ?? null), id);
  if (!aula) notFound();
  return (
    // A largura segue a altura da janela: foto, legenda e botões cabem sem rolar.
    <div className="mx-auto flex w-full max-w-[max(36rem,min(96rem,calc((100dvh-17rem)*1.6)))] flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h1 lang="pt-BR" className="text-xl font-semibold sm:text-2xl tracking-tight">
          {aula.titulo}
        </h1>
        <Link
          href={volta ?? "/app/tutoriais"}
          className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <CaretLeft size={14} aria-hidden /> {" "}
          {traduzir(volta ? "Voltar para a tela" : "Todos os tutoriais", user.idioma)}
        </Link>
      </div>
      <AulaNarrada aula={aula} />
    </div>
  );
}
