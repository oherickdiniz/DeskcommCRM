"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useMemo, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/hooks/i18n/useT";
import type { TutoriaisPorTela } from "@/lib/tutoriais/catalogo";
import { GraduationCap } from "@/lib/ui/icons";
import { cn } from "@/lib/utils";

const Contexto = createContext<{ tutoriais: TutoriaisPorTela; atual: string }>({ tutoriais: {}, atual: "" });

/** O layout entrega só as aulas que esta pessoa pode ver, já separadas por tela. */
export function TutoriaisPorTelaProvider({
  tutoriais,
  children,
}: {
  tutoriais: TutoriaisPorTela;
  children: ReactNode;
}) {
  const atual = usePathname() ?? "";
  const valor = useMemo(() => ({ tutoriais, atual }), [tutoriais, atual]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

interface Props {
  tela?: string;
  /** Distingue um cartão do outro para quem usa leitor de tela. */
  nomeDaTela?: string;
  soIcone?: boolean;
  className?: string;
}

/**
 * O tutorial da tela, ao lado do título. Tela sem aula não mostra nada.
 * `tela` é para o cartão que aponta para outra tela; sem ela, vale a atual.
 */
export function BotaoTutorial(props: Props) {
  const { tutoriais, atual } = useContext(Contexto);
  const aulas = tutoriais[props.tela ?? atual] ?? [];
  return aulas.length === 0 ? null : <BotaoComAulas {...props} aulas={aulas} />;
}

function BotaoComAulas({
  tela,
  nomeDaTela,
  soIcone = false,
  className,
  aulas,
}: Props & { aulas: TutoriaisPorTela[string] }) {
  const t = useT();
  const router = useRouter();

  // `de` traz a pessoa de volta para onde ela estava, com a conversa ou o filtro abertos.
  const abrir = (id: string) =>
    router.push(
      `/app/tutoriais/${id}?de=${encodeURIComponent(window.location.pathname + window.location.search)}`,
    );
  const rotulo = nomeDaTela ? `${t("Tutorial")}: ${nomeDaTela}` : t("Tutorial");
  const unica = aulas.length === 1 ? aulas[0]! : null;
  const botao = (
    <Button
      type="button"
      variant={soIcone && !tela ? "outline" : "ghost"}
      size={soIcone ? "icon" : "sm"}
      className={cn("shrink-0", !soIcone && "-my-2 text-muted-foreground lg:my-0", className)}
      aria-label={rotulo}
      title={rotulo}
      data-testid="botao-tutorial"
      onClick={unica ? () => abrir(unica.id) : undefined}
    >
      <GraduationCap size={16} aria-hidden />
      {!soIcone && t("Tutorial")}
    </Button>
  );
  if (unica) return botao;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{botao}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-[calc(100vw-1.5rem)]">
        <DropdownMenuLabel>{t("O que você quer aprender?")}</DropdownMenuLabel>
        {aulas.map((a) => (
          <DropdownMenuItem key={a.id} lang="pt-BR" onSelect={() => abrir(a.id)}>
            {a.titulo}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
