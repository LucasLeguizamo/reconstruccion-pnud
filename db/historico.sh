#!/usr/bin/env bash
# Reconstruye el historico (docs/HISTORICO.md): relee SECOP (urgencia manifiesta) y la TVEC, y publica los precios
# unitarios de la TVEC en precios_referencia (fuente 'TVEC'). 0 creditos de Croma: todo es datos abiertos.
# Idempotente: las tablas son ReplacingMergeTree por su clave natural (reingestar no duplica).
# Uso: db/historico.sh [base]      (aplicar antes db/schema.sql)      HISTORICO_SIN_INGESTA=1 db/historico.sh [base]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
ch() { curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0" --data-binary "$1"; }
# Con HISTORICO_SIN_INGESTA=1 no relee FNGRD, SECOP ni la TVEC: db/ciclo.sh ya las corrio en el mismo ciclo (ADR 0022).
if [[ "${HISTORICO_SIN_INGESTA:-0}" != 1 ]]; then
  "$ROOT/db/ingesta_fngrd.sh" "$DB"   # antes que SECOP: le dice que contratos de operadores de pago traer
  "$ROOT/db/ingesta_secop.sh" "$DB"
  "$ROOT/db/ingesta_procesos_secop.sh" "$DB"
  "$ROOT/db/ingesta_tvec.sh" "$DB"
fi
# Lineas de la TVEC reconocidas por precio_item_regla -> precios_referencia. fuente_id = TVEC:orden:linea.
ch "INSERT INTO precios_referencia (item_catalogo, region, fecha, fuente_id, precio_unitario, unspsc_code, fuente, as_of)
    SELECT l.item_catalogo, l.region, l.fecha, concat('TVEC:', l.orden_id, ':', toString(l.linea)), l.precio_unitario,
           c.unspsc_code, 'TVEC', now64(3)
    FROM v_tvec_lineas AS l
    LEFT JOIN (SELECT codigo, unspsc_code FROM catalogo_items FINAL) AS c ON c.codigo = l.item_catalogo
    WHERE l.item_catalogo != ''"
echo "OK: $(ch "SELECT count() FROM precios_referencia FINAL WHERE fuente = 'TVEC'") precios unitarios de la TVEC en $DB.precios_referencia"
