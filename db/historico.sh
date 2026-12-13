#!/usr/bin/env bash
# Reconstruye el historico (docs/HISTORICO.md): relee SECOP (urgencia manifiesta) y la TVEC, y publica los precios
# unitarios de la TVEC en precios_referencia (fuente 'TVEC'). 0 creditos de Croma: todo es datos abiertos.
# Idempotente: las tablas son ReplacingMergeTree por su clave natural (reingestar no duplica).
# Uso: db/historico.sh [base]      (aplicar antes db/schema.sql)      HISTORICO_SIN_INGESTA=1 db/historico.sh [base]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
# Con HISTORICO_SIN_INGESTA=1 no relee FNGRD, SECOP ni la TVEC: db/ciclo.sh ya las corrio en el mismo ciclo (ADR 0022).
if [[ "${HISTORICO_SIN_INGESTA:-0}" != 1 ]]; then
  "$ROOT/db/ingesta_fngrd.sh" "$DB"   # antes que SECOP: le dice que contratos de operadores de pago traer
  "$ROOT/db/ingesta_secop.sh" "$DB"
  "$ROOT/db/ingesta_procesos_secop.sh" "$DB"
  "$ROOT/db/ingesta_tvec.sh" "$DB"
fi
# Lineas de la TVEC reconocidas por precio_item_regla -> precios_referencia (db/ingesta/historico_precios.sql, el mismo SQL
# que corre el cron de Vercel, ADR 0032).
"$ROOT/db/sql.sh" "$DB" "$ROOT/db/ingesta/historico_precios.sql"
