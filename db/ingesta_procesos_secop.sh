#!/usr/bin/env bash
# Ingesta en procesos_observados (SECOP II, datos abiertos p6dx-8zbt, sin creditos de Croma; HISTORICO §12, ADR 0016):
# procesos de las entidades del SNGRD y del fondo del sismo desde hist_linea_base_desde. El SQL esta en
# db/ingesta/secop_procesos.sql, el mismo que corre el cron de Vercel (ADR 0032): ClickHouse lee la URL directo.
# Idempotente: ReplacingMergeTree por id_proceso, reingestar no duplica.
# Uso: db/ingesta_procesos_secop.sh [base]   (por defecto pnud; aplicar antes db/schema.sql)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/db/sql.sh" "${1:-pnud}" "$ROOT/db/ingesta/secop_procesos.sql"
