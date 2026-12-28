import { notFound } from "next/navigation";

import { EscolherPagamento } from "@/components/cobranca/EscolherPagamento";
import { Card } from "@/components/ui/card";
import { marcaDaSaida } from "@/lib/branding/saida";
import { formatadorDeData } from "@/lib/cobranca/fuso";
import { lerCobrancaDoLink } from "@/lib/cobranca/pagar-pelo-link";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import { traduzir } from "@/lib/i18n/dicionario";
import { idiomaDoVisitante } from "@/lib/i18n/idiomaAnonimo";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { formatCents } from "@/lib/money";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pagamento", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

/**
 * A página de pagamento do Mercado Pago: Pix pelo preço do plano, cartão em 1x com a
 * taxa. Pública (quem paga pode não ter login) e só LÊ: abrir a página, ou um
 * programa de mensagens pré-visualizar o link, não chama o provedor nem grava nada.
 */
export default async function PagarPage({ params, searchParams }: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ voltou?: string | string[] }>;
}) {
  const [{ token }, { voltou }] = await Promise.all([params, searchParams]);
  const admin = createAdminClient();
  if (!(await moduloLigado(admin, "cobranca"))) notFound();
  const cobranca = await lerCobrancaDoLink(admin, token, new Date());
  if (cobranca === null) notFound();
  const [marca, idioma] = await Promise.all([marcaDaSaida(null), idiomaDoVisitante(cobranca.idioma)]);
  const t = (texto: string) => traduzir(texto, idioma);
  const aPagar = cobranca.tipo === "a_pagar" ? cobranca : null;

  return (
    <IdiomaProvider locale={idioma}>
      <main className="flex min-h-screen flex-col items-center p-4 sm:p-8">
        <Card className="w-full max-w-md space-y-5 p-6 sm:p-8">
          <header className="space-y-1">
            <p className="text-sm text-muted-foreground">{marca.nome}</p>
            <h1 className="text-2xl font-semibold">{t("Pagamento")}</h1>
            <p>{cobranca.empresa}</p>
          </header>
          {aPagar && (
            <p className="text-sm">
              {aPagar.pagina === "ajuste" ? `${t("Ajuste do upgrade")}: ` : ""}
              {aPagar.plano}
              {aPagar.pagina === "mensalidade" && ` · ${t(aPagar.intervalo === "ano" ? "Plano anual" : "Plano mensal")}`}
            </p>
          )}
          {cobranca.tipo === "nada_a_pagar" && (
            <p className="text-sm">
              {cobranca.pagoAte
                ? t("Está tudo em dia: pago até {data}.").replace("{data}", formatadorDeData(idioma, null, { dateStyle: "short" }).format(cobranca.pagoAte))
                : t("Não há nada a pagar neste link agora.")}
            </p>
          )}
          <EscolherPagamento
            token={token}
            voltouDe={typeof voltou === "string" ? voltou : null}
            pix={aPagar && formatCents(aPagar.pixCents, "BRL")}
            cartao={aPagar && formatCents(aPagar.cartaoCents, "BRL")}
            taxa={aPagar && aPagar.percentual > 0 ? new Intl.NumberFormat(idioma, { maximumFractionDigits: 2 }).format(aPagar.percentual) : null}
          />
        </Card>
      </main>
    </IdiomaProvider>
  );
}
