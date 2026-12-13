#!/usr/bin/env bash
# Referencia de precio unitario del Acuerdo Marco de Ayudas Humanitarias 2026 de Colombia Compra Eficiente (A14, ADR 0015):
#   1. carga los 108 techos (27 productos x 4 regiones; minimo de los precios 2026 sin IVA de la region) de
#      db/precios/cce_amp_ayudas_2026_techos.json en precios_referencia, fuente 'CCE_AMP_2026', una fila por producto y
#      departamento de la region (amp_region_departamento): region = codigo DANE, como el resto de la tabla;
#   2. lee de la TVEC (datos abiertos rgxm-mmea) las ordenes desde hist_crisis_desde que mencionan esos productos
#      (TVEC_FILTRO=amp db/ingesta_tvec.sh): son las lineas que A14 compara.
# 0 creditos de Croma. Idempotente: precios_referencia y tvec_ordenes son ReplacingMergeTree por su clave natural.
# Uso: db/ingesta_amp.sh [base]   (aplicar antes db/schema.sql)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
ch() { curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0" "$@"; }
SRC="$ROOT/db/precios/cce_amp_ayudas_2026_techos.json"
# Producto del catalogo CCE -> amp_producto por nombre normalizado (minusculas, sin tildes). Un producto sin regla = error.
SQL="INSERT INTO precios_referencia (item_catalogo, region, fecha, fuente_id, precio_unitario, unspsc_code, fuente, as_of)
WITH (x -> trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(x), '\\\\p{Mn}', '')), '\\\\s+', ' '))) AS norm
SELECT p.codigo, d.departamento, toDate('2026-01-01'), concat('CCE_AMP_2026:', t.region, ':', t.presentacion), t.min, '', 'CCE_AMP_2026', now64(3)
FROM (SELECT arrayJoin(techos) AS t FROM input('techos Array(Tuple(region String, producto String, presentacion String, n_prov UInt8, min Int64, mediana Int64, max Int64))')) AS x
INNER JOIN (SELECT codigo, nombre FROM amp_producto FINAL) AS p ON norm(p.nombre) = norm(x.t.producto)
INNER JOIN (SELECT region, departamento FROM amp_region_departamento FINAL WHERE acuerdo = 'CCE_AMP_2026') AS d ON d.region = x.t.region
FORMAT JSONEachRow"
python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(json.dumps({"techos": d["techos"]}, ensure_ascii=False))' "$SRC" \
| ch --url-query "query=$SQL" --url-query "input_format_skip_unknown_fields=1" --data-binary @-
n=$(ch --data-binary "SELECT uniqExact(item_catalogo, fuente_id) FROM precios_referencia FINAL WHERE fuente = 'CCE_AMP_2026'")
[[ "$n" == 108 ]] || { echo "se esperaban 108 techos (producto x region) y hay $n: revisar amp_producto.nombre" >&2; exit 1; }
echo "OK: $n techos del AMP de Ayudas Humanitarias 2026 en $DB.precios_referencia ($(ch --data-binary "SELECT count() FROM precios_referencia FINAL WHERE fuente = 'CCE_AMP_2026'") filas por departamento)"
TVEC_FILTRO=amp "$ROOT/db/ingesta_tvec.sh" "$DB"
