#!/usr/bin/env bash
# Ingesta el indice de contratos de urgencia manifiesta de SECOP II (datos abiertos, sin creditos de Croma)
# en contratos_observados. Idempotente: ReplacingMergeTree por id_contrato, reingestar no duplica.
# Uso: db/ingesta_secop.sh [base]   (por defecto pnud)
# Columnas extra (modalidad, inicio, dias adicionados, orden, sector, recursos...) para el historico: docs/HISTORICO.md §1.
# ponytail: relee todo el indice (~9.300 filas, segundos). Incremental por fecha con solape (SPEC 1.2) cuando pase de ~100.000.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
SRC='https://www.datos.gov.co/resource/jbjy-vk9h.csv'
COLS='id_contrato,proceso_de_compra,nit_entidad,nombre_entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion_modalidad_de,codigo_de_categoria_principal,objeto_del_contrato,fecha_de_firma,fecha_de_fin_del_contrato,tipodocproveedor,documento_proveedor,proveedor_adjudicado,valor_del_contrato,valor_facturado,valor_pagado,urlproceso,modalidad_de_contratacion,fecha_de_inicio_del_contrato,dias_adicionados,orden,sector,origen_de_los_recursos,destino_gasto,es_pyme,valor_pendiente_de_ejecucion,duraci_n_del_contrato,localizaci_n,ultima_actualizacion'
SQL="INSERT INTO contratos_observados (id_contrato, proceso_de_compra, nit_entidad, entidad, departamento, ciudad, estado_contrato,
  tipo_de_contrato, justificacion, unspsc, objeto, fecha_firma, fecha_fin, persona_natural, proveedor_id, proveedor,
  valor, valor_facturado, valor_pagado, url, modalidad, fecha_inicio, dias_adicionados, orden_entidad, sector, origen_recursos,
  destino_gasto, es_pyme, valor_pendiente_ejecucion, duracion, localizacion, ultima_actualizacion)
SELECT id_contrato, proceso_de_compra, nit_entidad, nombre_entidad, departamento, ciudad, estado_contrato,
  tipo_de_contrato, justificacion_modalidad_de, replaceRegexpOne(codigo_de_categoria_principal, '^V1\\\\.', ''),
  objeto_del_contrato, parseDateTime64BestEffortOrNull(fecha_de_firma, 3, 'UTC'), parseDateTime64BestEffortOrNull(fecha_de_fin_del_contrato, 3, 'UTC'),
  tipodocproveedor != 'NIT' AS pn,
  if(pn, concat('PN-', substring(hex(SHA256(documento_proveedor)), 1, 16)), documento_proveedor),
  if(pn, 'Persona natural', proveedor_adjudicado),
  toInt64OrZero(valor_del_contrato), toInt64OrZero(valor_facturado), toInt64OrZero(valor_pagado), urlproceso,
  modalidad_de_contratacion, parseDateTime64BestEffortOrNull(fecha_de_inicio_del_contrato, 3, 'UTC'), toInt32OrZero(dias_adicionados),
  orden, sector, origen_de_los_recursos, destino_gasto, es_pyme, toInt64OrZero(valor_pendiente_de_ejecucion), duraci_n_del_contrato,
  trimBoth(replaceRegexpAll(localizaci_n, '\\\\s+', ' ')), parseDateTime64BestEffortOrNull(ultima_actualizacion, 3, 'UTC')
FROM input('id_contrato String, proceso_de_compra String, nit_entidad String, nombre_entidad String, departamento String, ciudad String,
  estado_contrato String, tipo_de_contrato String, justificacion_modalidad_de String, codigo_de_categoria_principal String,
  objeto_del_contrato String, fecha_de_firma String, fecha_de_fin_del_contrato String, tipodocproveedor String,
  documento_proveedor String, proveedor_adjudicado String, valor_del_contrato String, valor_facturado String,
  valor_pagado String, urlproceso String, modalidad_de_contratacion String, fecha_de_inicio_del_contrato String,
  dias_adicionados String, orden String, sector String, origen_de_los_recursos String, destino_gasto String, es_pyme String,
  valor_pendiente_de_ejecucion String, duraci_n_del_contrato String, localizaci_n String, ultima_actualizacion String')
FORMAT CSVWithNames"
curl -sS --fail-with-body --max-time 300 -G "$SRC" \
  --data-urlencode "\$select=$COLS" \
  --data-urlencode "\$where=justificacion_modalidad_de='Urgencia manifiesta'" \
  --data-urlencode '$limit=200000' --data-urlencode '$order=id_contrato' \
| curl -sS --fail-with-body --max-time 300 \
  --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0&input_format_csv_empty_as_default=1" \
  --url-query "query=$SQL" --data-binary @-
echo "OK: $(curl -sS --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB" --data-binary 'SELECT count() FROM contratos_observados FINAL') contratos en $DB.contratos_observados"
