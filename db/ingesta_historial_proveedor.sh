#!/usr/bin/env bash
# Experiencia previa de los contratistas (A15 y A22, ADR 0015) con datos abiertos, 0 creditos de Croma: para cada NIT de
# los contratos de la crisis (v_contratos_std.es_crisis, proveedores con NIT) lee de SECOP Integrado (datos.gov.co
# rpmr-utcd, SECOP I y SECOP II) los contratos firmados ANTES de hist_crisis_desde y deja una fila por NIT en
# proveedor_historial: contratos previos, acumulado, mayor contrato previo (con su id, fecha y URL) y primer contrato.
#   - SECOP publica el NIT con y sin digito de verificacion, con guion o con puntos: db/nit_variantes.py arma las variantes.
#   - Un contrato con valor >= hist_valor_absurdo_cop no entra al mayor ni al acumulado (n_descartados, max_descartado).
#   - Los estados de hist_estados_sin_experiencia (borrador, cancelado...) no cuentan como experiencia.
#   - Un NIT sin contratos previos queda con n_previos = 0 (consultado, sin historial).
# Idempotente: ReplacingMergeTree(version) por (nit, corte); reingestar reemplaza la lectura anterior.
# Con HIST_SOLO_NUEVOS=1 solo consulta los NIT que todavia no tienen fila para el corte (db/ciclo.sh, ADR 0022): los
# contratos previos a la crisis no cambian, asi que un NIT ya leido no se vuelve a pedir.
# Uso: db/ingesta_historial_proveedor.sh [base]   (aplicar antes db/schema.sql)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
LOTE="${HIST_LOTE:-40}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
ch() { curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0&input_format_csv_empty_as_default=1" "$@"; }
prm() { ch --data-binary "SELECT if(valor_txt != '', valor_txt, toString(valor_num)) FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = '$1'"; }
CORTE=$(prm hist_crisis_desde); ABSURDO=$(prm hist_valor_absurdo_cop); ESTADOS=$(prm hist_estados_sin_experiencia)
[[ "$CORTE" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ && "$ABSURDO" =~ ^[0-9.]+$ && -n "$ESTADOS" ]] || { echo "faltan parametros de §20: aplicar db/schema.sql" >&2; exit 1; }
ESTADOS_SQL=${ESTADOS//\\/\\\\}; ESTADOS_SQL=${ESTADOS_SQL//\'/\\\'}
V=$(python3 -c 'import time;print(int(time.time()*1000))')
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
# NIT sin DV: un NIT de persona juridica publicado con 10 digitos (8 o 9 + 8 digitos + DV) pierde el ultimo.
ch --data-binary "SELECT DISTINCT if(match(proveedor_id, '^[89][0-9]{9}\$'), substring(proveedor_id, 1, 9), proveedor_id) AS nit
  FROM v_contratos_std WHERE es_crisis AND persona_natural = 0 AND match(proveedor_id, '^[0-9]{5,10}\$')
  $([[ "${HIST_SOLO_NUEVOS:-0}" == 1 ]] && echo "AND nit NOT IN (SELECT nit FROM proveedor_historial FINAL WHERE corte = toDate('$CORTE'))")
  ORDER BY nit" > "$TMP/nits.txt"
echo "NIT de la crisis a consultar: $(wc -l < "$TMP/nits.txt" | tr -d ' ')"
[[ -s "$TMP/nits.txt" ]] || { echo "OK: ningun NIT nuevo de la crisis sin historial (corte $CORTE)"; exit 0; }
SRC='https://www.datos.gov.co/resource/rpmr-utcd.csv'
COLS='documento_proveedor,origen,numero_del_contrato,fecha_de_firma_del_contrato,valor_contrato,url_contrato,estado_del_proceso'
LIM=50000
python3 -I "$ROOT/db/nit_variantes.py" "$LOTE" < "$TMP/nits.txt" > "$TMP/lotes.tsv"
i=0
while IFS=$'\t' read -r SOQL VARS NITS; do
  i=$((i+1))
  curl -sS --fail-with-body --max-time 300 -G "$SRC" --data-urlencode "\$select=$COLS" \
    --data-urlencode "\$where=documento_proveedor in ($SOQL) AND fecha_de_firma_del_contrato < '${CORTE}T00:00:00'" \
    --data-urlencode "\$limit=$LIM" --data-urlencode '$order=documento_proveedor,numero_del_contrato' > "$TMP/lote.csv"
  filas=$(($(wc -l < "$TMP/lote.csv") - 1))
  (( filas < LIM )) || { echo "lote $i: $filas filas = limite $LIM; bajar HIST_LOTE" >&2; exit 1; }
  # Un contrato = (origen, numero o URL); el NIT sale de la variante publicada (transform). Se agrega por NIT en el servidor.
  SQL="INSERT INTO proveedor_historial (nit, corte, n_previos, n_secop_i, n_secop_ii, valor_previo_total, mayor_previo, mayor_previo_id,
    mayor_previo_fecha, primer_contrato, ultimo_previo, n_descartados, max_descartado, url, version)
  SELECT nit, toDate('$CORTE'), count(), countIf(origen = 'SECOPI'), countIf(origen = 'SECOPII'),
         sumIf(valor, valido), maxIf(valor, valido), argMaxIf(id, valor, valido), argMaxIf(fecha, valor, valido),
         min(fecha), max(fecha), countIf(NOT valido), maxIf(valor, NOT valido), argMaxIf(url, valor, valido), $V
  FROM (
    SELECT transform(documento_proveedor, $VARS, $NITS, '') AS nit, origen, if(numero_del_contrato != '', numero_del_contrato, url_contrato) AS id,
           max(toInt64(toFloat64OrZero(valor_contrato))) AS valor, min(toDate(parseDateTime64BestEffort(fecha_de_firma_del_contrato))) AS fecha,
           any(url_contrato) AS url, valor < toInt64(toFloat64('$ABSURDO')) AS valido
    FROM input('documento_proveedor String, origen String, numero_del_contrato String, fecha_de_firma_del_contrato String,
                valor_contrato String, url_contrato String, estado_del_proceso String')
    WHERE NOT match(estado_del_proceso, '$ESTADOS_SQL') AND fecha_de_firma_del_contrato != ''
    GROUP BY nit, origen, id
  ) WHERE nit != '' GROUP BY nit
  FORMAT CSVWithNames"
  ch --url-query "query=$SQL" --data-binary @"$TMP/lote.csv"
  echo "lote $i: $filas contratos previos leidos"
done < "$TMP/lotes.tsv"
# Consultados sin ningun contrato previo: fila con n_previos = 0.
TODOS=$(python3 -I -c 'import sys;print("[" + ",".join("'"'"'%s'"'"'" % l.strip() for l in open(sys.argv[1]) if l.strip().isdigit()) + "]")' "$TMP/nits.txt")
ch --data-binary "INSERT INTO proveedor_historial (nit, corte, n_previos, n_secop_i, n_secop_ii, valor_previo_total, mayor_previo, version)
  SELECT arrayJoin($TODOS) AS nit, toDate('$CORTE'), 0, 0, 0, 0, 0, $V
  WHERE nit NOT IN (SELECT nit FROM proveedor_historial WHERE version = $V)"
ch --data-binary "SELECT concat('OK: ', toString(count()), ' NIT en $DB.proveedor_historial (corte $CORTE): ', toString(countIf(n_previos > 0)), ' con contratos previos, ',
  toString(countIf(n_previos = 0)), ' sin historial, ', toString(countIf(n_descartados > 0)), ' con valores atipicos descartados')
  FROM proveedor_historial FINAL WHERE version = $V"
