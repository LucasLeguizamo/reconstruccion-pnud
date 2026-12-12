#!/usr/bin/env bash
# Crea una escena de demo nueva (emergencia escena-<fecha-hora> o el id dado), sin tocar sismo-demo.
# Cada asignacion y adicion pasa por la compuerta (web/lib/libro.ts). Uso: db/escena.sh [id]
# Lee .env (o $ENV_FILE). Imprime la URL del cuadre.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/web"
export ENV_FILE="${ENV_FILE:-$ROOT/.env}"
exec node scripts/escena.ts "$@"
