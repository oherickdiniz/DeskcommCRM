"use client";

import Link from "next/link";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useT } from "@/hooks/i18n/useT";
import { useMarcaDaInstalacao } from "@/lib/branding/contexto";
import { useAssistidas } from "@/lib/tutoriais/assistidas";
import type { Trilha } from "@/lib/tutoriais/catalogo";
import { CheckCircle, Play } from "@/lib/ui/icons";

type Cartao = { id: string; titulo: string; resumo: string; minutos: number; capa: string };

export function ListaDeTutoriais({ guias }: { guias: Array<{ trilha: Trilha; aulas: Cartao[] }> }) {
  const t = useT();
  const { activeOrg } = useAuth();
  const marca = useMarcaDaInstalacao();
  const nome = activeOrg?.marca?.nome ?? marca.name;
  const rotulos: Record<Trilha, string> = {
    administrador: t("Tutorial do administrador"),
    dono: t("Tutorial do dono"),
    atendente: t("Tutorial do atendente"),
  };

  return (
    <div className="flex h-full flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("Aprenda {nome} tela por tela").replace("{nome}", nome)}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t("Aulas curtas e narradas: a tela mostra o caminho e você clica junto.")}
        </p>
      </header>

      {guias.length === 1 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">{rotulos[guias[0]!.trilha]}</h2>
          <Aulas aulas={guias[0]!.aulas} />
        </section>
      )}
      {guias.length > 1 && (
        <Tabs defaultValue={guias[0]!.trilha}>
          <TabsList>
            {guias.map((g) => (
              <TabsTrigger key={g.trilha} value={g.trilha}>
                {rotulos[g.trilha]}
              </TabsTrigger>
            ))}
          </TabsList>
          {guias.map((g) => (
            <TabsContent key={g.trilha} value={g.trilha} className="pt-2">
              <Aulas aulas={g.aulas} />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}

function Aulas({ aulas }: { aulas: Cartao[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {aulas.map((a) => (
        <li key={a.id}>
          <CartaoDaAula aula={a} />
        </li>
      ))}
    </ul>
  );
}

function CartaoDaAula({ aula }: { aula: Cartao }) {
  const t = useT();
  const vista = useAssistidas().has(aula.id);
  return (
    <Link
      href={`/app/tutoriais/${aula.id}`}
      className="flex h-full flex-col overflow-hidden rounded-lg border bg-card hover:border-primary"
    >
      <span className="relative block aspect-[16/10] border-b bg-muted">
        {/* eslint-disable-next-line @next/next/no-img-element -- foto local já no tamanho certo */}
        <img src={aula.capa} alt="" loading="lazy" className="size-full object-cover" />
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid size-12 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm">
            <Play size={22} weight="fill" aria-hidden />
          </span>
        </span>
      </span>
      <span className="flex flex-1 flex-col gap-1 p-4">
        <span lang="pt-BR" className="font-medium">
          {aula.titulo}
        </span>
        <span lang="pt-BR" className="text-sm text-muted-foreground">
          {aula.resumo}
        </span>
        <span className="mt-auto flex items-center gap-3 pt-2 text-xs text-muted-foreground">
          {t("Cerca de {n} min").replace("{n}", String(aula.minutos))}
          {vista && (
            <span className="flex items-center gap-1 text-success-fg">
              <CheckCircle size={14} weight="fill" aria-hidden /> {t("Aula concluída")}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}
