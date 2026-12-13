#!/usr/bin/env bash
# Corrida completa de la auditoria de contratos (ADR 0010, PARAMETROS §21): evalua TODOS los contratos de
# contratos_observados con db/queries/30_auditoria_reglas.sql y guarda una fila por contrato x regla incumplida en
# hallazgos_contrato, mas la ficha de la corrida en auditoria_corridas. Append-only: cada corrida agrega filas con su
# corrida_id y nunca borra ni actualiza; v_score_contrato lee la ultima. Reintentar la misma corrida no duplica
# (insert_deduplication_token = corrida_id). Las reglas A11, A12, A15-A17 usan lo que dejo web/scripts/auditoria.ts; A15 y A22
# de los proveedores sin perfil de Croma, proveedor_historial (db/ingesta_historial_proveedor.sh). A14 (precio unitario contra
# el AMP de CCE, db/queries/41) va a hallazgos_precio con el mismo corrida_id: su grano es la linea de compra (ADR 0015).
# Uso: db/auditoria/correr.sh [base] [corrida_id]   (por defecto pnud y aud-<epoch ms>)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${1:-pnud}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
V=$(python3 -c 'import time;print(int(time.time()*1000))')
C="${2:-aud-$V}"
[[ "$C" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "corrida_id invalido: $C" >&2; exit 2; }
ch() { curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0&insert_deduplication_token=$C-$2" --data-binary "$1"; }
# Version de los parametros usados: hash de las claves aud_*, oc_*, hist_*, amp_*, sobreprecio_* y prima_emergencia vigentes para la pseudo-emergencia 'auditoria'.
VP=$(ch "SELECT lower(hex(cityHash64(arrayStringConcat(arraySort(groupArray(concat(clave, '=', toString(valor_num), '/', valor_txt, '@v', toString(version)))), ';'))))
         FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE match(clave, '^(aud|oc|hist|amp|sobreprecio)_|^prima_emergencia$')" h)
ch "INSERT INTO hallazgos_contrato (corrida_id, ts, id_contrato, regla, tipo_regla, aplicacion, regimen, condicion, valor_observado, umbral, unidad, severidad, puntos, puntos_ordinario, fuente, url, version_parametros)
    SELECT '$C', now64(3), id_contrato, regla, tipo_regla, aplicacion, regimen, condicion, valor_observado, umbral, unidad, severidad, puntos, puntos_ordinario, fuente, url, '$VP'
    FROM ($(cat "$ROOT/db/queries/30_auditoria_reglas.sql")) AS r" h
ch "INSERT INTO hallazgos_precio (corrida_id, ts, regla, origen, documento_id, linea, emergencia_id, fecha, region, nit, descripcion, producto, precio_unitario, precio_presentacion, referencia, referencia_ajustada, razon, nivel, severidad, condicion, fuente, version_parametros)
    SELECT '$C', now64(3), regla, origen, documento_id, linea, emergencia_id, fecha, region, nit, descripcion, producto, precio_unitario, precio_presentacion, referencia, referencia_ajustada, razon, nivel, severidad, condicion, fuente, '$VP'
    FROM ($(cat "$ROOT/db/queries/41_a14_precio_unitario.sql")) AS r" p
ch "INSERT INTO auditoria_corridas (corrida_id, ts, contratos, hallazgos, version_parametros)
    SELECT '$C', now64(3), (SELECT count() FROM contratos_observados FINAL), (SELECT count() FROM hallazgos_contrato WHERE corrida_id = '$C'), '$VP'" c
echo "corrida $C (parametros $VP):"
ch "SELECT concat(nivel, ': ', toString(count())) FROM v_score_contrato GROUP BY nivel ORDER BY min(score) DESC FORMAT TSVRaw" q
ch "SELECT concat('A14 (lineas de compra): ', toString(count()), ' (', toString(countIf(nivel = 'RETENCION')), ' sobre el umbral de retencion)') FROM hallazgos_precio WHERE corrida_id = '$C' FORMAT TSVRaw" q
