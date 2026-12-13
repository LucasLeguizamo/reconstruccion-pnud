#!/usr/bin/env bash
# Ingesta ordenes de la Tienda Virtual del Estado Colombiano (datos abiertos rgxm-mmea, 0 creditos de Croma) en
# tvec_ordenes: solo las que mencionan un item del catalogo de emergencia (palabras de precio_item_regla.filtro_fuente)
# desde el ano TVEC_DESDE (por defecto 2022). Idempotente: ReplacingMergeTree por orden. docs/HISTORICO.md §3.
# Con TVEC_FILTRO=amp lee en cambio las ordenes desde hist_crisis_desde que mencionan un producto del Acuerdo Marco de
# Ayudas Humanitarias 2026 (palabras de amp_producto.filtro_fuente): son las lineas que evalua A14 (ADR 0015).
# Uso: db/ingesta_tvec.sh [base]      TVEC_FILTRO=amp db/ingesta_tvec.sh [base]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
DESDE="${TVEC_DESDE:-2022}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
ch() { curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0" "$@"; }
# Filtro del lado del servidor (SoQL): una palabra por item del catalogo, leida de precio_item_regla.
if [[ "${TVEC_FILTRO:-}" == amp ]]; then
  PALABRAS=$(ch --data-binary "SELECT arrayStringConcat(groupUniqArray(arrayJoin(filtro_fuente)), '|') FROM amp_producto FINAL WHERE activo = 1")
  F=$(ch --data-binary "SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'")
  [[ "$F" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "falta hist_crisis_desde: aplicar db/schema.sql" >&2; exit 1; }
  W="fecha>='$F' AND ("
else
  PALABRAS=$(ch --data-binary "SELECT arrayStringConcat(groupUniqArray(arrayJoin(filtro_fuente)), '|') FROM precio_item_regla FINAL WHERE activo = 1")
  W="a_o>='$DESDE' AND ("
fi
[[ -n "$PALABRAS" ]] || { echo "reglas de precio vacias: aplicar db/schema.sql" >&2; exit 1; }
sep=""; IFS='|' read -ra P <<< "$PALABRAS"
for p in "${P[@]}"; do W="$W${sep}lower(items_solicitud_inicial) like '%$p%'"; sep=" OR "; done
W="$W)"
SRC='https://www.datos.gov.co/resource/rgxm-mmea.csv'
COLS='identificador_de_la_orden,fecha,a_o,entidad,nit_entidad,departamento,ciudad,proveedor,nit_proveedor,estado,agregacion,items_solicitud_inicial,total,total_solicitud_inicial'
SQL="INSERT INTO tvec_ordenes (orden_id, fecha, anio, entidad, nit_entidad, departamento, ciudad, proveedor, nit_proveedor, estado,
  agregacion, items_inicial, total, total_inicial)
SELECT identificador_de_la_orden, toDate(parseDateTime64BestEffort(fecha)), toUInt16OrZero(a_o), entidad, nit_entidad, departamento, ciudad,
  proveedor, nit_proveedor, estado, agregacion, items_solicitud_inicial, toInt64(toFloat64OrZero(total)), toInt64(toFloat64OrZero(total_solicitud_inicial))
FROM input('identificador_de_la_orden String, fecha String, a_o String, entidad String, nit_entidad String, departamento String,
  ciudad String, proveedor String, nit_proveedor String, estado String, agregacion String, items_solicitud_inicial String,
  total String, total_solicitud_inicial String')
FORMAT CSVWithNames"
curl -sS --fail-with-body --max-time 300 -G "$SRC" \
  --data-urlencode "\$select=$COLS" --data-urlencode "\$where=$W" \
  --data-urlencode '$limit=200000' --data-urlencode '$order=identificador_de_la_orden' \
| ch --url-query "input_format_csv_empty_as_default=1" --url-query "query=$SQL" --data-binary @-
echo "OK: $(ch --data-binary 'SELECT count() FROM tvec_ordenes FINAL') ordenes en $DB.tvec_ordenes"
