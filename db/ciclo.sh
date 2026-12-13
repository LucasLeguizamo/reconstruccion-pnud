#!/usr/bin/env bash
# Ciclo de auditoria (ADR 0022, PARAMETROS §21 «Ciclo de auditoria»): los agentes auditan solos con el historico y los
# parametros vigentes. Corre en orden:
#    1 schema               db/apply.sh (CICLO_SCHEMA, por defecto db/schema.sql tal cual)
#    2 fngrd                db/ingesta_fngrd.sh                 (transferencias y operadores de pago; ANTES de SECOP: su paso 4 lee operadores_fngrd)
#    3 secop_contratos      db/ingesta_secop.sh                 (datos abiertos jbjy-vk9h)
#    4 secop_procesos       db/ingesta_procesos_secop.sh        (p6dx-8zbt, ADR 0016; se omite si el script no existe)
#    5 tvec                 db/ingesta_tvec.sh                  (rgxm-mmea)
#    6 amp                  db/ingesta_amp.sh                   (techos del Acuerdo Marco + ordenes de la TVEC de la crisis)
#    7 historico            HISTORICO_SIN_INGESTA=1 db/historico.sh, solo si la TVEC trajo ordenes nuevas o no hay precios TVEC
#    8 historial_proveedor  HIST_SOLO_NUEVOS=1 db/ingesta_historial_proveedor.sh (solo NIT nuevos de la crisis)
#    9 agentes              db/agentes/correr.sh                (C1-C5)
#   10 croma_contratistas   node web/scripts/auditoria.ts nuevos --presupuesto ciclo_croma_presupuesto
#   11 reputacion           db/reputacion.sh <base> <creditos que quedan del ciclo> (si existe; REPUTACION_PRESUPUESTO igual)
#   12 auditoria            db/auditoria/correr.sh              (corrida <ciclo_id>-aud)
# Cada paso deja en ciclo_corridas una fila INICIADO y otra OK / ERROR / OMITIDO con inicio, fin, filas nuevas y error.
# Si un paso falla se registra y el ciclo sigue con los que no dependen de el (secop_contratos <- fngrd; historico <- tvec;
# historial, croma y reputacion <- secop_contratos); al final sale con 1. ciclo_croma_presupuesto es UNO por ciclo: lo que
# gasta croma_contratistas (croma_llamadas) se descuenta antes de darle el resto a reputacion. Idempotente: todas las ingestas son ReplacingMergeTree por su clave natural y la
# corrida de auditoria es append-only con su propio id. Croma: nunca gasta sin presupuesto (0 = paso OMITIDO).
# Los datasets de datos.gov.co se recargan enteros cada dia (:updated_at igual en todas las filas), asi que no hay fecha
# confiable para leer incremental: SECOP, procesos y TVEC se releen completos (segundos); el historial, solo NIT nuevos.
#
# Uso: db/ciclo.sh [base]   (por defecto pnud)
#   CICLO_SCHEMA=archivo.sql        schema a aplicar (local: copia sin el ALTER de roles_asignados, ver ADR 0022)
#   CICLO_PASOS=agentes,auditoria   corre solo esos pasos (el resto no se registra)
#   CICLO_CROMA_PRESUPUESTO=N       reemplaza ciclo_croma_presupuesto en este ciclo (0 = no consulta Croma)
#   CICLO_RESUMEN=archivo.md        agrega el resumen en markdown (GITHUB_STEP_SUMMARY en Actions)
#   CICLO_ORIGEN=github-actions     origen que queda en ciclo_corridas (por defecto manual)
# Lee CLICKHOUSE_URL, CLICKHOUSE_USER y CLICKHOUSE_PASSWORD (y CROMA_API_KEY) de .env, de $ENV_FILE o del entorno.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
[[ "$DB" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || { echo "nombre de base invalido: $DB" >&2; exit 2; }
ENV_FILE="${ENV_FILE:-$ROOT/.env}"; [[ -f "$ENV_FILE" ]] || ENV_FILE=/dev/null; export ENV_FILE
set -a; . "$ENV_FILE"; set +a
: "${CLICKHOUSE_URL:?falta CLICKHOUSE_URL}" "${CLICKHOUSE_USER:?falta CLICKHOUSE_USER}" "${CLICKHOUSE_PASSWORD:?falta CLICKHOUSE_PASSWORD}"
ms() { python3 -c 'import time;print(int(time.time()*1000))'; }
T0=$(ms)
CICLO="ciclo-$T0"
ORIGEN="${CICLO_ORIGEN:-manual}"
LOGS=$(mktemp -d); trap 'rm -rf "$LOGS"' EXIT

ch() { curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0" "$@"; }
cuenta() { [[ -n "$1" ]] || { echo 0; return; }; local n; n=$(ch --data-binary "$1" 2>/dev/null) && [[ "$n" =~ ^[0-9]+$ ]] && echo "$n" || echo 0; }
prm() { ch --data-binary "SELECT toString(valor_num) FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = '$1'" 2>/dev/null; }
iso() { python3 -c 'import sys,datetime;print(datetime.datetime.fromtimestamp(int(sys.argv[1])/1000,datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3])' "$1"; }
# Una fila en ciclo_corridas. Si la tabla no existe (schema viejo), avisa y sigue: el ciclo no depende de su bitacora.
registrar() { # orden paso estado inicio_ms fin_ms tabla antes despues detalle error corrida
  local fila
  fila=$(python3 -I -c 'import json,sys
a=sys.argv[1:]
print(json.dumps({"ciclo_id":a[0],"orden":int(a[1]),"paso":a[2],"estado":a[3],"inicio":a[4],"fin":a[5] or None,
  "duracion_ms":int(a[6]),"tabla":a[7],"filas_antes":int(a[8]),"filas_despues":int(a[9]),"filas_nuevas":int(a[9])-int(a[8]),
  "detalle":a[10][:1000],"error":a[11][:1000],"corrida_id":a[12],"origen":a[13]},ensure_ascii=False))' \
    "$CICLO" "$1" "$2" "$3" "$(iso "$4")" "$([[ -n "$5" ]] && iso "$5")" "$(( ${5:-$4} - $4 ))" "$6" "$7" "$8" "$9" "${10}" "${11}" "$ORIGEN")
  ch --url-query "query=INSERT INTO ciclo_corridas FORMAT JSONEachRow" --data-binary "$fila" >/dev/null 2>"$LOGS/registro.err" \
    || echo "  aviso: no se pudo registrar en ciclo_corridas ($(head -c 200 "$LOGS/registro.err"))" >&2
}

declare -a RES=()          # «orden|paso|estado|seg|filas|detalle» para el resumen
FALLOS=0; ORDEN=0
ESTADO_secop_contratos=""; ESTADO_tvec=""; NUEVAS_tvec=0; CORRIDA=""
quiere() { [[ -z "${CICLO_PASOS:-}" || ",$CICLO_PASOS," == *",$1,"* ]]; }
omitir() { # paso motivo
  ORDEN=$((ORDEN+1)); local t; t=$(ms)
  registrar "$ORDEN" "$1" OMITIDO "$t" "$t" "" 0 0 "$2" "" ""
  RES+=("$ORDEN|$1|OMITIDO|0|0|$2"); printf -v "ESTADO_$1" '%s' OMITIDO
  echo "== $ORDEN $1: OMITIDO ($2)"
}
# paso <nombre> <sql que cuenta filas de la tabla, o ''> <tabla> <comando...>
paso() {
  local nombre="$1" conteo="$2" tabla="$3"; shift 3
  ORDEN=$((ORDEN+1))
  local antes despues ini fin rc log="$LOGS/$nombre.log"
  antes=$(cuenta "$conteo"); ini=$(ms)
  echo "== $ORDEN $nombre"
  registrar "$ORDEN" "$nombre" INICIADO "$ini" "" "$tabla" "$antes" "$antes" "" "" ""
  "$@" > "$log" 2>&1; rc=$?
  fin=$(ms); despues=$(cuenta "$conteo")
  sed 's/^/   /' "$log" | tail -n 15
  local seg; seg=$(python3 -c "print(round(($fin-$ini)/1000,1))")
  local resumen; resumen=$(grep -v '^\s*$' "$log" | tail -n 1 | head -c 300)
  if (( rc == 0 )); then
    registrar "$ORDEN" "$nombre" OK "$ini" "$fin" "$tabla" "$antes" "$despues" "$resumen" "" "${CORRIDA_PASO:-}"
    RES+=("$ORDEN|$nombre|OK|$seg|$((despues-antes))|$resumen"); printf -v "ESTADO_$nombre" '%s' OK
  else
    local err; err="rc=$rc: $(tail -n 5 "$log" | tr '\n' ' ' | head -c 900)"
    registrar "$ORDEN" "$nombre" ERROR "$ini" "$fin" "$tabla" "$antes" "$despues" "" "$err" "${CORRIDA_PASO:-}"
    RES+=("$ORDEN|$nombre|ERROR|$seg|$((despues-antes))|$err"); printf -v "ESTADO_$nombre" '%s' ERROR
    FALLOS=$((FALLOS+1))
  fi
  echo "   -> $(echo "${RES[${#RES[@]}-1]}" | cut -d'|' -f3-5 | sed 's/|/ · /g') (estado · segundos · filas nuevas)"
  CORRIDA_PASO=""
  if [[ "$nombre" == tvec ]]; then NUEVAS_tvec=$((despues-antes)); fi
}
depende() { # paso requisito -> 0 si se puede correr
  local e="ESTADO_$2"; [[ "${!e:-}" != ERROR ]] && return 0
  omitir "$1" "depende de $2, que fallo en este ciclo"; return 1
}

echo "ciclo $CICLO en $DB ($ORIGEN)"
aplicar() { [[ -f "$2" ]] || { echo "no existe el schema $2" >&2; return 1; }; "$ROOT/db/apply.sh" "$1" "$2"; }
quiere schema && paso schema "" "" aplicar "$DB" "${CICLO_SCHEMA:-$ROOT/db/schema.sql}"
quiere fngrd && paso fngrd "SELECT count() FROM operadores_fngrd FINAL" operadores_fngrd "$ROOT/db/ingesta_fngrd.sh" "$DB"
quiere secop_contratos && depende secop_contratos fngrd && paso secop_contratos "SELECT count() FROM contratos_observados FINAL" contratos_observados "$ROOT/db/ingesta_secop.sh" "$DB"
if quiere secop_procesos; then
  if [[ -f "$ROOT/db/ingesta_procesos_secop.sh" ]]; then
    paso secop_procesos "SELECT count() FROM procesos_observados FINAL" procesos_observados bash "$ROOT/db/ingesta_procesos_secop.sh" "$DB"
  else omitir secop_procesos "db/ingesta_procesos_secop.sh no existe en esta rama (ADR 0016)"; fi
fi
quiere tvec && paso tvec "SELECT count() FROM tvec_ordenes FINAL" tvec_ordenes "$ROOT/db/ingesta_tvec.sh" "$DB"
quiere amp && paso amp "SELECT count() FROM precios_referencia FINAL WHERE fuente = 'CCE_AMP_2026'" precios_referencia "$ROOT/db/ingesta_amp.sh" "$DB"
if quiere historico && depende historico tvec; then
  PT=$(cuenta "SELECT count() FROM precios_referencia FINAL WHERE fuente = 'TVEC'")
  if (( NUEVAS_tvec > 0 || PT == 0 )); then
    paso historico "SELECT count() FROM precios_referencia FINAL WHERE fuente = 'TVEC'" precios_referencia env HISTORICO_SIN_INGESTA=1 "$ROOT/db/historico.sh" "$DB"
  else omitir historico "sin ordenes nuevas de la TVEC: los $PT precios unitarios TVEC siguen vigentes"; fi
fi
quiere historial_proveedor && depende historial_proveedor secop_contratos && \
  paso historial_proveedor "SELECT count() FROM proveedor_historial FINAL" proveedor_historial env HIST_SOLO_NUEVOS=1 "$ROOT/db/ingesta_historial_proveedor.sh" "$DB"
quiere agentes && paso agentes "SELECT count() FROM alertas FINAL WHERE emergencia_id = 'observacion' AND estado = 'ABIERTA'" alertas "$ROOT/db/agentes/correr.sh" "$DB"
CREDITOS="SELECT toUInt64(sum(creditos)) FROM croma_llamadas"
P="${CICLO_CROMA_PRESUPUESTO:-$(prm ciclo_croma_presupuesto)}"; P="${P%%.*}"
C0=$(cuenta "$CREDITOS")
if quiere croma_contratistas && depende croma_contratistas secop_contratos; then
  PEND=$(ch --data-binary "SELECT concat(toString(uniqExact(proveedor_id)), ' contratistas de la crisis por \$', toString(round(sum(valor) / 1e6)), ' M')
    FROM v_contratos_std WHERE es_crisis AND persona_natural = 0 AND apto_linea_base
      AND proveedor_id NOT IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = 'auditoria')" 2>/dev/null) || PEND="los contratistas de la crisis sin verificar"
  if ! [[ "$P" =~ ^[0-9]+$ ]]; then omitir croma_contratistas "sin ciclo_croma_presupuesto en parametros: no se gasta sin presupuesto"
  elif (( P == 0 )); then omitir croma_contratistas "presupuesto 0: $PEND quedan NO_AUDITADO"
  elif [[ -z "${CROMA_API_KEY:-}" ]]; then omitir croma_contratistas "sin CROMA_API_KEY: $PEND quedan NO_AUDITADO"
  elif [[ ! -d "$ROOT/web/node_modules" ]]; then omitir croma_contratistas "sin dependencias de web/ (pnpm install): $PEND quedan NO_AUDITADO"
  else
    paso croma_contratistas "SELECT count() FROM proveedores FINAL WHERE emergencia_id = 'auditoria'" proveedores \
      bash -c 'cd "$1/web" && node scripts/auditoria.ts nuevos --presupuesto "$2"' _ "$ROOT" "$P"
  fi
fi
if quiere reputacion && depende reputacion secop_contratos; then
  R=$(( ${P:-0} - ($(cuenta "$CREDITOS") - C0) )); (( R > 0 )) || R=0
  if [[ ! -f "$ROOT/db/reputacion.sh" ]]; then omitir reputacion "db/reputacion.sh no existe en esta rama"
  elif ! [[ "$P" =~ ^[0-9]+$ ]] || (( R == 0 )); then omitir reputacion "sin creditos del ciclo para reputacion (presupuesto ${P:-?}, quedan 0): no se gasta sin presupuesto"
  elif [[ -z "${CROMA_API_KEY:-}" ]]; then omitir reputacion "sin CROMA_API_KEY"
  else paso reputacion "$CREDITOS" croma_llamadas env REPUTACION_PRESUPUESTO="$R" bash "$ROOT/db/reputacion.sh" "$DB" "$R"; fi
fi
if quiere auditoria; then
  CORRIDA="$CICLO-aud"; CORRIDA_PASO="$CORRIDA"
  paso auditoria "SELECT count() FROM hallazgos_contrato WHERE corrida_id = '$CORRIDA'" hallazgos_contrato "$ROOT/db/auditoria/correr.sh" "$DB" "$CORRIDA"
fi

# Resumen: pasos y delta contra la corrida anterior (v_auditoria_delta, db/queries/44_auditoria_delta_resumen.sql).
{
  echo "## Ciclo de auditoría \`$CICLO\` ($DB, $ORIGEN)"
  echo
  echo "| # | Paso | Estado | Segundos | Filas nuevas | Detalle |"
  echo "|---|---|---|---|---|---|"
  for r in "${RES[@]}"; do IFS='|' read -r o p e s f d <<< "$r"; echo "| $o | $p | $e | $s | $f | ${d//|/\\|} |"; done
  echo
  echo "Duración total: $(python3 -c "print(round(($(ms)-$T0)/1000,1))") s. Pasos con error: $FALLOS."
  echo
  D=$(FORMAT=JSONEachRow "$ROOT/db/query.sh" "$DB" "$ROOT/db/queries/44_auditoria_delta_resumen.sql" 2>/dev/null)
  if [[ "$D" == "{"* ]]; then
    python3 -I -c 'import json,sys
d = json.loads(sys.argv[1])
print("### Desde la corrida anterior\n")
if not int(d["hay_anterior"]):
    print("Primera corrida (`%s`): no hay con qué comparar.\n" % d["corrida_actual"])
else:
    print("`%s` → `%s`\n" % (d["corrida_anterior"], d["corrida_actual"]))
    print("| Cambio | Cantidad |\n|---|---|")
    for k, t in [("entran_medio_o_mas", "Contratos que entran a MEDIO o más"), ("salen_medio_o_mas", "Contratos que salen de MEDIO o más"),
                 ("cambios_nivel", "Cambios de nivel"), ("criticos_nuevos", "CRÍTICO nuevos"), ("hallazgos_nuevos", "Hallazgos nuevos"),
                 ("hallazgos_desaparecidos", "Hallazgos desaparecidos"), ("contratistas_auditados", "Contratistas nuevos auditados con Croma")]:
        print("| %s | %s |" % (t, d[k]))
print("\nContratistas de la crisis sin auditar con Croma (NO_AUDITADO, no significa limpios): %s, por $%s M.\n"
      % (d["contratistas_sin_auditar"], round(float(d["valor_sin_auditar"]) / 1e6)))' "$D"
    if [[ $(python3 -I -c 'import json,sys;print(json.loads(sys.argv[1])["criticos_nuevos"])' "$D") != 0 ]]; then
      echo "### ⚠ Contratos CRÍTICO nuevos"
      echo
      echo "| Contrato | Entidad | Contratista | Valor | Antes | Ahora | Score |"
      echo "|---|---|---|---|---|---|---|"
      ch --data-binary "SELECT concat('| ', id_contrato, ' | ', replaceAll(entidad, '|', '/'), ' | ', replaceAll(proveedor, '|', '/'), if(nit_proveedor != '', concat(' (', nit_proveedor, ')'), ''),
          ' | \$', toString(round(valor / 1e6, 1)), ' M | ', nivel_anterior, ' (', toString(score_anterior), ') | ', nivel_actual, ' | ', toString(score_actual), ' |')
        FROM v_auditoria_delta WHERE critico_nuevo ORDER BY valor DESC LIMIT 50 FORMAT TSVRaw" 2>/dev/null
      echo
    fi
  else
    echo "No se pudo leer el delta (db/queries/44_auditoria_delta_resumen.sql): $(echo "$D" | head -c 300)"
  fi
} > "$LOGS/resumen.md"
cat "$LOGS/resumen.md"
[[ -n "${CICLO_RESUMEN:-}" ]] && cat "$LOGS/resumen.md" >> "$CICLO_RESUMEN"
(( FALLOS == 0 )) || { echo "ciclo $CICLO: $FALLOS paso(s) con error" >&2; exit 1; }
