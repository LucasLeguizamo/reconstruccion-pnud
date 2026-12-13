#!/usr/bin/env bash
# Carga la plata del FNGRD para el sismo (ADR 0018, docs/HISTORICO.md §11):
#   1. transferencias_fngrd: los actos de la UNGRD (db/fuentes/fngrd_sismo_transferencias.csv, leidos de cada resolucion);
#   2. operadores_fngrd: los procesos de SECOP II del operador de pago de cada FIC (vinculo en db/fuentes/fngrd_sismo_operadores.csv),
#      releidos de p6dx-8zbt (datos abiertos, 0 creditos de Croma) para tener su estado del dia. Avisa si SECOP tiene un proceso
#      de dispersion del apoyo economico temporal que el CSV no vincula.
# Idempotente: ReplacingMergeTree por (resolucion, tipo) y (fic, id_proceso). FNGRD_SIN_RED=1 salta el paso 2 (pruebas).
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
[[ "${FNGRD_SIN_RED:-0}" == 1 ]] && exit 0
MAPA="$ROOT/db/fuentes/fngrd_sismo_operadores.csv"
IDS=$(tail -n +2 "$MAPA" | cut -d, -f4 | paste -sd, - | sed "s/,/','/g")
# id_proceso -> 'fic|territorio|operador', para ponerle a cada fila de SECOP su FIC
M=$(tail -n +2 "$MAPA" | awk -F, '{printf "%s\x27%s\x27,\x27%s|%s|%s\x27", (NR>1?",":""), $4, $1, $2, $3}')
P6='https://www.datos.gov.co/resource/p6dx-8zbt.csv'
ESPERADOS=$(tail -n +2 "$MAPA" | grep -c .)
INICIO=$(ch --data-binary 'SELECT now64(3)')
curl -sS --fail-with-body --max-time 120 -G "$P6" \
  --data-urlencode '$select=id_del_proceso,id_del_portafolio,nit_entidad,entidad,estado_del_procedimiento,adjudicado,precio_base,valor_total_adjudicacion,fecha_de_publicacion_del,urlproceso' \
  --data-urlencode "\$where=id_del_proceso in ('$IDS')" \
| ch --url-query "query=INSERT INTO operadores_fngrd (fic, territorio, operador, id_proceso, id_portafolio, nit_entidad, entidad, estado,
    adjudicado, precio_base, valor_adjudicado, fecha_publicacion, url)
  WITH map($M) AS m, splitByChar('|', m[id_del_proceso]) AS v
  SELECT v[1], v[2], v[3], id_del_proceso, id_del_portafolio, nit_entidad, entidad, estado_del_procedimiento, adjudicado,
    toInt64(round(toDecimal128OrZero(precio_base, 4))), toInt64(round(toDecimal128OrZero(valor_total_adjudicacion, 4))),
    parseDateTime64BestEffortOrNull(fecha_de_publicacion_del, 3, 'UTC'), extract(urlproceso, 'https?://[^\" ]+')
  FROM input('id_del_proceso String, id_del_portafolio String, nit_entidad String, entidad String, estado_del_procedimiento String,
    adjudicado String, precio_base String, valor_total_adjudicacion String, fecha_de_publicacion_del String, urlproceso String')
  FORMAT CSVWithNames" --data-binary @-
# cada proceso del CSV tiene que volver de p6dx en esta corrida; si no, su estado seria el de una corrida vieja
FRESCOS=$(ch --data-binary "SELECT count() FROM operadores_fngrd FINAL WHERE ingestado_ts >= '$INICIO' AND id_proceso IN ('$IDS')")
[[ "$FRESCOS" == "$ESPERADOS" ]] || { echo "ERROR: p6dx devolvio $FRESCOS de $ESPERADOS procesos de $MAPA" >&2; exit 1; }
echo "OK: $FRESCOS procesos de operadores de pago en $DB.operadores_fngrd"
DESDE=$(ch --data-binary "SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'")
[[ -n "$DESDE" ]] || { echo "ERROR: falta hist_crisis_desde en parametros" >&2; exit 1; }
# ponytail: el patron de descubrimiento es texto fijo y solo mira SECOP II; pasa a PARAMETROS si hay que ajustarlo por emergencia.
# Busqueda amplia del 12-dic-2026 (SECOP I y II, Choco y Cauca, operadores por nombre y objeto): docs/HISTORICO.md §11.
NUEVOS=$(curl -sS --fail-with-body --max-time 120 -G "$P6" --data-urlencode '$select=id_del_proceso,entidad' \
  --data-urlencode "\$where=fecha_de_publicacion_del >= '$DESDE' AND upper(descripci_n_del_procedimiento) like '%DISPERSI%'
    AND upper(descripci_n_del_procedimiento) like '%APOYO ECON_MICO TEMPORAL%' AND id_del_proceso not in ('$IDS')" | tail -n +2)
[[ -z "$NUEVOS" ]] || { echo "AVISO: procesos de dispersion del apoyo sin vincular a un FIC en $MAPA:"; echo "$NUEVOS"; }
