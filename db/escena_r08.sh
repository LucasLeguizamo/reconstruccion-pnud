#!/usr/bin/env bash
# Crea la escena de la spec v2 (rubros R01-R08, ADR 0009) sin tocar otras emergencias. Uso: db/escena_r08.sh [id]
# Lee .env (o $ENV_FILE). Imprime las URL de los paneles.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/web"
export ENV_FILE="${ENV_FILE:-$ROOT/.env}"
exec node scripts/escena_r08.ts "$@"
