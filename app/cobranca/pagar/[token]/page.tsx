import { notFound } from "next/navigation";

import { EscolherPagamento } from "@/components/cobranca/EscolherPagamento";
import { Card } from "@/components/ui/card";
import { marcaDaSaida } from "@/lib/branding/saida";
import { chavePublicaDoMercadoPago } from "@/lib/cobranca/configuracao";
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
 * A página de pagamento do Mercado Pago: Pix pelo preço do plano, ou o cartão com a
 * taxa, cobrado sozinho a cada período (no ajuste do upgrade, uma vez só). Tudo se paga
 * aqui, sem conta no Mercado Pago. Pública (quem paga pode não ter login) e só LÊ: abrir
 * a página, ou um programa de mensagens pré-visualizar o link, não chama o provedor nem
 * grava nada.
 */
export default async function PagarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = createAdminClient();
  if (!(await moduloLigado(admin, "cobranca"))) notFound();
  const cobranca = await lerCobrancaDoLink(admin, token, new Date());
  if (cobranca === null) notFound();
  const [marca, idioma, chavePublica] = await Promise.all([marcaDaSaida(null), idiomaDoVisitante(cobranca.idioma), chavePublicaDoMercadoPago()]);
  const t = (texto: string) => traduzir(texto, idioma);
  const dia = (d: Date) => formatadorDeData(idioma, null, { dateStyle: "short" }).format(d);
  const precos = cobranca.tipo === "nada_a_pagar" ? null : cobranca;
  const mensal = cobranca.tipo === "mensalidade" ? cobranca : null;
  const cartao = mensal?.assinatura.cartao?.estado ?? null;
  const situacao =
    precos === null ? t("Não há nada a pagar neste link agora.")
    : cartao === "ativo"
      ? mensal!.inicioNoCartao
        ? t("Cartão cadastrado: a próxima cobrança sai sozinha em {data}.").replace("{data}", dia(mensal!.inicioNoCartao))
        : t("Cartão cadastrado: a cobrança está sendo processada.")
    : cartao === "recusado" ? t("A cobrança no cartão ainda não foi aprovada. Cadastre outro cartão ou pague com Pix.")
    : mensal && !mensal.aPagar && mensal.pagoAte ? t("Está tudo em dia: pago até {data}.").replace("{data}", dia(mensal.pagoAte))
    : null;

  return (
    <IdiomaProvider locale={idioma}>
      <main className="flex min-h-screen flex-col items-center p-4 sm:p-8">
        <Card className="w-full max-w-md space-y-5 p-6 sm:p-8">
          <header className="space-y-1">
            <p className="text-sm text-muted-foreground">{marca.nome}</p>
            <h1 className="text-2xl font-semibold">{t("Pagamento")}</h1>
            <p>{cobranca.empresa}</p>
          </header>
          {precos && (
            <p className="text-sm">
              {precos.tipo === "ajuste" ? `${t("Ajuste do upgrade")}: ` : ""}
              {precos.plano}
              {precos.tipo === "mensalidade" && ` · ${t(precos.intervalo === "ano" ? "Plano anual" : "Plano mensal")}`}
            </p>
          )}
          {situacao && <p className="text-sm">{situacao}</p>}
          <EscolherPagamento
            token={token}
            chavePublica={chavePublica}
            pix={precos && (!mensal || mensal.aPagar) ? formatCents(precos.pixCents, "BRL") : null}
            cartao={precos && formatCents(precos.cartaoCents, "BRL")}
            automatico={mensal && {
              cobrando: cartao === "ativo" || cartao === "recusado",
              intervalo: mensal.intervalo,
              inicio: mensal.inicioNoCartao && dia(mensal.inicioNoCartao),
            }}
          />
        </Card>
      </main>
    </IdiomaProvider>
  );
}
