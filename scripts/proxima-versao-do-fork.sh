#!/usr/bin/env bash
# Próxima versão publicada por `.github/workflows/versao-do-fork.yml`.
#
#   git tag -l 'v*' | bash scripts/proxima-versao-do-fork.sh "$(versão do CHANGELOG)"
#
# Sobe o último número da maior versão já publicada. Quando uma atualização do
# projeto original traz no CHANGELOG uma versão maior que todas, sai ela mesma.
set -euo pipefail
changelog="${1:-}"
regra='^[0-9]+\.[0-9]+\.[0-9]+$'
[[ "$changelog" =~ $regra ]] || { echo "versão do CHANGELOG inválida: '${changelog}'" >&2; exit 1; }
maior="$(sed 's/^v//' | tr -d '\r' | { grep -E "$regra" || true; } | sort -V | tail -1)"
if [ -z "$maior" ] || { [ "$maior" != "$changelog" ] && [ "$(printf '%s\n%s\n' "$maior" "$changelog" | sort -V | tail -1)" = "$changelog" ]; }; then
  echo "$changelog"
else
  echo "${maior%.*}.$(( ${maior##*.} + 1 ))"
fi
