#!/usr/bin/env bash
# Crea la emergencia real del sismo con los contratos publicados en SECOP II (web/scripts/emergencia_secop.ts).
# Cada asignación pasa por la compuerta (web/lib/libro.ts). Uso: db/emergencia_secop.sh. Lee .env (o $ENV_FILE).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT/web"
export ENV_FILE="${ENV_FILE:-$ROOT/.env}"
exec node scripts/emergencia_secop.ts "$@"
