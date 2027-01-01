#!/usr/bin/env bash
# Contratos de las entidades del Distrito (Bogota) desde SECOP II para /bogota (ADR 0038, PARAMETROS §28). Sin creditos de Croma.
# Uso: db/ingesta_bogota.sh [base]   (por defecto pnud)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/db/sql.sh" "${1:-pnud}" "$ROOT/db/ingesta/bogota_contratos.sql"
