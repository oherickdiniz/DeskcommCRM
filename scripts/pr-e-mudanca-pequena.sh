#!/usr/bin/env bash
# Lê caminhos (um por linha) e responde `sim` só quando TODOS são de mudança
# pequena; qualquer outra coisa, e entrada vazia, responde `nao` (roda tudo).
#
# Decisão do dono deste repositório (28/12/2026): um ajuste de tela esperava 49
# min por testes de banco, de tela e de imagem que ele não alcança. Com `sim`, o
# PR roda `verify` e `build-and-size`; `e2e`, `invariants` e as imagens pulam.
# O push na `main` NÃO passa por aqui: lá a bateria completa roda sempre, e
# versão para a VPS só sai de um commit da `main` com ela verde.
#
# A lista é de quem É pequeno, de propósito: pasta nova nasce rodando tudo.
# Fora dela, e por isso medidos por inteiro no PR: login, permissões, equipe,
# cobrança, conexões/WhatsApp, webhooks, integrações, chaves de IA, configurações,
# `page.tsx`/`layout.tsx` (é onde a permissão da tela é cobrada), `components/ui`
# e `components/shell` (valem para todas as telas), rotas, `lib/` (menos a
# tradução), banco, workflows, scripts e instalador.
set -euo pipefail

# Acima disto deixou de ser pequena, mesmo só com telas.
TETO_DE_TELAS=10

algum=nao
telas=0
while IFS= read -r caminho || [ -n "$caminho" ]; do
  [ -z "$caminho" ] && continue
  algum=sim
  case "$caminho" in
    docs/* | tasks/* | .changes/* | evidence/* | tests/unit/*) ;;
    lib/i18n/dicionario.ts | lib/i18n/traducoes/*.json) ;;
    app/app/activities/*_components/*.tsx | app/app/agenda/*_components/*.tsx \
      | app/app/ai/agents/*_components/*.tsx | app/app/ai/cases/*_components/*.tsx \
      | app/app/ai/followups/*_components/*.tsx | app/app/ai/inbox/*_components/*.tsx \
      | app/app/ai/proposals/*_components/*.tsx | app/app/ai/runs/*_components/*.tsx \
      | app/app/ai/skills/*_components/*.tsx | app/app/cadencias/*_components/*.tsx \
      | app/app/kanban/*_components/*.tsx | app/app/metrics/*_components/*.tsx \
      | app/app/operacao/*_components/*.tsx | app/app/painel/*_components/*.tsx \
      | app/app/proposals/*_components/*.tsx | app/app/radar/*_components/*.tsx \
      | app/app/tasks/*_components/*.tsx | app/app/templates/*_components/*.tsx \
      | components/agenda/*.tsx | components/ai/*.tsx | components/contacts/*.tsx \
      | components/empty/*.tsx | components/funil/*.tsx | components/inbox/*.tsx \
      | components/kanban/*.tsx | components/operacao/*.tsx | components/relatorios/*.tsx \
      | components/tags/*.tsx | components/vendas/*.tsx)
      case "$caminho" in *.test.tsx) ;; *) telas=$((telas + 1)) ;; esac ;;
    */*) echo nao; exit 0 ;;
    *.md) ;;
    *) echo nao; exit 0 ;;
  esac
done

if [ "$algum" = sim ] && [ "$telas" -le "$TETO_DE_TELAS" ]; then echo sim; else echo nao; fi
