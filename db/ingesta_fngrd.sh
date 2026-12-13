#!/usr/bin/env bash
# Carga las transferencias del FNGRD para el sismo (db/fuentes/fngrd_sismo_transferencias.csv, leidas de las resoluciones
# de la UNGRD) en transferencias_fngrd. Idempotente: ReplacingMergeTree por (resolucion, tipo). ADR 0018.
# Uso: db/ingesta_fngrd.sh [base]
# ponytail: CSV curado a mano (19 actos). Raspar el repositorio de la UNGRD cuando pase de ~50 o se publique como datos abiertos.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
ch() { curl -sS --fail-with-body --max-time 120 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0&input_format_csv_empty_as_default=1" "$@"; }
ch --url-query "query=INSERT INTO transferencias_fngrd (resolucion, tipo, fecha, modifica, territorio, departamento, fic, valor,
  acumulado_declarado, hogares, cdp, rubro, fuente_url) FORMAT CSVWithNames" \
  --data-binary @"$ROOT/db/fuentes/fngrd_sismo_transferencias.csv"
echo "OK: $(ch --data-binary 'SELECT count() FROM transferencias_fngrd FINAL') actos en $DB.transferencias_fngrd"
