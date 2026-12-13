#!/usr/bin/env bash
# Ingesta en contratos_observados (SECOP II, datos abiertos jbjy-vk9h, sin creditos de Croma):
#   1. todos los contratos de urgencia manifiesta;
#   2. los del Sistema Nacional de Gestion del Riesgo que contratan por otro regimen (NORMATIVA §7, Ley 1523 art. 66):
#      entidades con NIT en hist_sngrd_nits (FNGRD, UNGRD, Fiduprevisora como vocera del FNGRD) o con «gestion del
#      riesgo» en el nombre (fondos, unidades y secretarias territoriales), firmados desde hist_linea_base_desde o sin fecha.
#      La vista v_contratos_std les pone el regimen (PARAMETROS §20). Tambien el fondo del sismo por nombre
#      (hist_fondo_sismo_patron: Patrimonio Autonomo Fondo Milagro, DL 1379, cuyo NIT es el de Fiducoldex; ADR 0018);
#   3. los de regimen especial (modalidad «Contratacion regimen especial», con o sin ofertas) de cualquier entidad, firmados
#      desde hist_crisis_desde, cuyo objeto menciona el sismo (hist_crisis_patron): gobernaciones, alcaldias y empresas de
#      desarrollo del ambito que contratan por el art. 66 sin llamarse «gestion del riesgo» (HISTORICO §12, ADR 0016).
#      Es un superconjunto: la vista decide si es art. 66 (ESPECIAL_DESASTRE) o el regimen propio de la entidad.
#   4. los de los operadores de pago de los FIC del FNGRD (operadores_fngrd, que carga antes db/ingesta_fngrd.sh), ADR 0018.
# El proveedor que SECOP llama persona natural (tipo de documento distinto de NIT) se guarda como PN-<hash> salvo que pn_entidad_motivo
# pruebe que es una entidad (ADR 0029): entonces conserva NIT y razon social y va por la ruta de empresa.
# Valores en pesos (ADR 0030): SECOP los publica con decimales («2997526019.11»); toInt64OrZero daba 0 con ellos. Se lee como Decimal128 y se redondea al peso.
# Idempotente: ReplacingMergeTree por id_contrato, reingestar no duplica (un contrato que cae en varios pasos queda una vez).
# Uso: db/ingesta_secop.sh [base]   (por defecto pnud)
# Columnas extra (modalidad, inicio, dias adicionados, orden, sector, recursos...) para el historico: docs/HISTORICO.md §1.
# ponytail: relee todo el indice (~9.300 filas, segundos). Incremental por fecha con solape (SPEC 1.2) cuando pase de ~100.000.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
SRC='https://www.datos.gov.co/resource/jbjy-vk9h.csv'
COLS='id_contrato,proceso_de_compra,nit_entidad,nombre_entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion_modalidad_de,codigo_de_categoria_principal,objeto_del_contrato,fecha_de_firma,fecha_de_fin_del_contrato,tipodocproveedor,documento_proveedor,proveedor_adjudicado,es_grupo,valor_del_contrato,valor_facturado,valor_pagado,urlproceso,modalidad_de_contratacion,fecha_de_inicio_del_contrato,dias_adicionados,orden,sector,origen_de_los_recursos,destino_gasto,es_pyme,valor_pendiente_de_ejecucion,duraci_n_del_contrato,localizaci_n,ultima_actualizacion'
SQL="INSERT INTO contratos_observados (id_contrato, proceso_de_compra, nit_entidad, entidad, departamento, ciudad, estado_contrato,
  tipo_de_contrato, justificacion, unspsc, objeto, fecha_firma, fecha_fin, persona_natural, proveedor_id, proveedor,
  valor, valor_facturado, valor_pagado, url, modalidad, fecha_inicio, dias_adicionados, orden_entidad, sector, origen_recursos,
  destino_gasto, es_pyme, valor_pendiente_ejecucion, duracion, localizacion, ultima_actualizacion,
  tipo_doc_proveedor, es_grupo, proveedor_entidad_motivo)
SELECT id_contrato, proceso_de_compra, nit_entidad, nombre_entidad, departamento, ciudad, estado_contrato,
  tipo_de_contrato, justificacion_modalidad_de, replaceRegexpOne(codigo_de_categoria_principal, '^V1\\\\.', ''),
  objeto_del_contrato, parseDateTime64BestEffortOrNull(fecha_de_firma, 3, 'UTC'), parseDateTime64BestEffortOrNull(fecha_de_fin_del_contrato, 3, 'UTC'),
  tipodocproveedor != 'NIT' AND motivo = '' AS pn,
  if(pn, concat('PN-', substring(hex(SHA256(documento_proveedor)), 1, 16)), documento_proveedor),
  if(pn, 'Persona natural', proveedor_adjudicado),
  toInt64(round(toDecimal128OrZero(valor_del_contrato, 4))), toInt64(round(toDecimal128OrZero(valor_facturado, 4))), toInt64(round(toDecimal128OrZero(valor_pagado, 4))), urlproceso,
  modalidad_de_contratacion, parseDateTime64BestEffortOrNull(fecha_de_inicio_del_contrato, 3, 'UTC'), toInt32OrZero(dias_adicionados),
  orden, sector, origen_de_los_recursos, destino_gasto, es_pyme, toInt64(round(toDecimal128OrZero(valor_pendiente_de_ejecucion, 4))), duraci_n_del_contrato,
  trimBoth(replaceRegexpAll(localizaci_n, '\\\\s+', ' ')), parseDateTime64BestEffortOrNull(ultima_actualizacion, 3, 'UTC'),
  tipodocproveedor, toUInt8(es_grupo = 'Si'),
  -- ADR 0029: SECOP llama persona natural a todo proveedor sin tipo NIT. pn_entidad_motivo (db/schema.sql) devuelve la senal de
  -- que es una entidad (grupo, forma de sociedad, NIT de sociedad, convenio del Decreto 092); con senal queda como empresa.
  if(tipodocproveedor != 'NIT', pn_entidad_motivo(tipodocproveedor, documento_proveedor, proveedor_adjudicado, toUInt8(es_grupo = 'Si'),
    tipo_de_contrato, justificacion_modalidad_de,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_razon_social_patron'),
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_nit_sociedad_patron'),
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_regimen_esal_justificacion')), '') AS motivo
FROM input('id_contrato String, proceso_de_compra String, nit_entidad String, nombre_entidad String, departamento String, ciudad String,
  estado_contrato String, tipo_de_contrato String, justificacion_modalidad_de String, codigo_de_categoria_principal String,
  objeto_del_contrato String, fecha_de_firma String, fecha_de_fin_del_contrato String, tipodocproveedor String,
  documento_proveedor String, proveedor_adjudicado String, es_grupo String, valor_del_contrato String, valor_facturado String,
  valor_pagado String, urlproceso String, modalidad_de_contratacion String, fecha_de_inicio_del_contrato String,
  dias_adicionados String, orden String, sector String, origen_de_los_recursos String, destino_gasto String, es_pyme String,
  valor_pendiente_de_ejecucion String, duraci_n_del_contrato String, localizaci_n String, ultima_actualizacion String')
FORMAT CSVWithNames"
ch() { curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0&input_format_csv_empty_as_default=1" "$@"; }
prm() { ch --data-binary "SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = '$1'"; }
RAW=$(mktemp -d); trap 'rm -rf "$RAW"' EXIT
ingesta() {
  curl -sS --fail-with-body --max-time 300 -G "$SRC" \
    --data-urlencode "\$select=$COLS" --data-urlencode "\$where=$1" \
    --data-urlencode '$limit=200000' --data-urlencode '$order=id_contrato' \
  | tee "$(mktemp "$RAW/lote.XXXXXX")" | ch --url-query "query=$SQL" --data-binary @-
}
# Control (ADR 0030): ningun contrato con valor crudo de 1 peso o mas en SECOP puede quedar guardado como 0. Lee los CSV de esta
# corrida (valor_del_contrato, con o sin decimales), y cuenta en contratos_observados los que quedaron en 0. Sale con error si hay alguno.
control_valores() {
  python3 -I - "$RAW" > "$RAW/ids.tsv" <<'PY'
import csv, glob, sys
from decimal import Decimal, InvalidOperation
for f in sorted(glob.glob(sys.argv[1] + "/lote.*")):
    for r in csv.DictReader(open(f, newline="", encoding="utf-8")):
        try:
            if Decimal(r["valor_del_contrato"]).quantize(Decimal(1)) >= 1: print(r["id_contrato"])
        except (InvalidOperation, KeyError): pass
PY
  local esperados malos
  esperados=$(sort -u "$RAW/ids.tsv" | wc -l | tr -d ' ')
  malos=$(curl -sS --fail-with-body --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
    -F "ids=@$RAW/ids.tsv" "$CLICKHOUSE_URL/?database=$DB&ids_structure=id+String&ids_format=TSV" \
    --form-string "query=SELECT count() FROM contratos_observados FINAL WHERE valor = 0 AND id_contrato IN (SELECT id FROM ids)")
  [[ "$malos" == 0 ]] || { echo "ERROR: $malos de $esperados contratos con valor crudo >= \$1 quedaron guardados como 0" >&2; exit 1; }
  echo "OK: $esperados contratos con valor crudo >= \$1, 0 guardados como 0"
}
# Prueba (db/test/verificar.sh): SECOP_SOLO_IDS='id1,id2' trae solo esos contratos y corre el control.
if [[ -n "${SECOP_SOLO_IDS:-}" ]]; then
  ingesta "id_contrato in ('$(sed "s/,/','/g" <<< "$SECOP_SOLO_IDS")')"
  control_valores; exit 0
fi
ingesta "justificacion_modalidad_de='Urgencia manifiesta'"
DESDE=$(prm hist_linea_base_desde)
CRISIS=$(prm hist_crisis_desde)
NITS=$(prm hist_sngrd_nits | grep -oE '[0-9]+' | paste -sd, - | sed "s/,/','/g")
EJEC=""; IFS='|' read -ra ALT <<< "$(prm hist_fondo_sismo_patron)"
for a in "${ALT[@]}"; do EJEC="${EJEC:+$EJEC OR }upper(nombre_entidad) like '%$(tr '[:lower:]' '[:upper:]' <<< "$a")%'"; done
[[ -n "$DESDE" && -n "$CRISIS" && -n "$NITS" && -n "$EJEC" ]] || { echo "faltan hist_linea_base_desde / hist_crisis_desde / hist_sngrd_nits / hist_fondo_sismo_patron: aplicar db/schema.sql" >&2; exit 1; }
# ponytail: el filtro por nombre en SoQL es un superconjunto; la regla exacta es hist_sngrd_entidad_patron en la vista.
ingesta "justificacion_modalidad_de != 'Urgencia manifiesta'
  AND (nit_entidad in ('$NITS') OR upper(nombre_entidad) like '%GESTION DEL RIESGO%' OR upper(nombre_entidad) like '%GESTIÓN DEL RIESGO%'
       OR upper(nombre_entidad) like '%GESTIÓN DE RIESGOS%' OR upper(nombre_entidad) like '%GESTION DE RIESGOS%' OR $EJEC)
  AND (fecha_de_firma >= '$DESDE' OR (fecha_de_firma IS NULL AND (fecha_de_inicio_del_contrato >= '$DESDE' OR fecha_de_inicio_del_contrato IS NULL)))"
# 3. Regimen especial que menciona el sismo. SoQL no tiene regex: LIKE por cada raiz de hist_crisis_patron (superconjunto;
# la vista aplica el patron exacto).
ingesta "justificacion_modalidad_de != 'Urgencia manifiesta' AND modalidad_de_contratacion like 'Contratación régimen especial%'
  AND fecha_de_firma >= '$CRISIS'
  AND (upper(objeto_del_contrato) like '%SISMO%' OR upper(objeto_del_contrato) like '%TERREMOTO%' OR upper(objeto_del_contrato) like '%SÍSMIC%'
       OR upper(objeto_del_contrato) like '%SISMIC%' OR upper(objeto_del_contrato) like '%TELÚRIC%' OR upper(objeto_del_contrato) like '%TELURIC%'
       OR upper(objeto_del_contrato) like '%10 DE AGOSTO DE 2026%')"
# 4. contratos de los operadores de pago de los FIC del FNGRD (operadores_fngrd, ADR 0018), sea cual sea su modalidad.
PORT=$(ch --data-binary "SELECT arrayStringConcat(groupUniqArray(id_portafolio), ',') FROM operadores_fngrd FINAL WHERE id_portafolio != '' FORMAT TSVRaw" | sed "s/,/','/g") \
  || { echo "ERROR: no se pudo leer operadores_fngrd (corre antes db/ingesta_fngrd.sh)" >&2; exit 1; }
[[ -n "$PORT" ]] || echo "AVISO: operadores_fngrd vacia; no se traen contratos de operadores de pago (consulta 23 los vera como sin contrato)" >&2
[[ -z "$PORT" ]] || ingesta "proceso_de_compra in ('$PORT')"
control_valores
echo "OK: $(ch --data-binary 'SELECT count() FROM contratos_observados FINAL') contratos en $DB.contratos_observados"
