#!/usr/bin/env bash
# Verificacion end to end: crea pnud_test desde cero, aplica schema.sql (dos veces), carga el escenario,
# corre cada consulta de db/queries contra resultados esperados, prueba dedup y constraints y BORRA pnud_test.
# Uso: db/test/verificar.sh        (nunca toca la base pnud)
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
T=pnud_test; E=sismo-2026
set -a; . "$ROOT/.env"; set +a
ch() { # sql [setting=valor ...] -> stdout, usa base $T
  local sql="$1"; shift; local q="database=${DB:-$T}"; for kv in "$@"; do q="$q&$kv"; done
  curl -sS --fail-with-body --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
    "$CLICKHOUSE_URL/?$q&default_format=TSVRaw" --data-binary "$sql" 2>&1
}
fail=0; n=0
check() { n=$((n+1)); if [[ "$2" == "$3" ]]; then echo "PASS  $1"; else echo "FAIL  $1"; echo "      esperado: $3"; echo "      obtenido: $2"; fail=$((fail+1)); fi; }
# qs <archivo> <expresion sobre el resultado> [clave=valor ...]: envuelve la consulta y devuelve un escalar
qs() { local f="$1" expr="$2"; shift 2; local tmp; tmp=$(mktemp)
  { echo "SELECT $expr FROM ("; cat "$ROOT/db/queries/$f.sql"; echo ") AS r"; } > "$tmp"
  FORMAT=TSVRaw "$ROOT/db/query.sh" "$T" "$tmp" "$@" 2>&1; rm -f "$tmp"; }
cleanup() { DB=default ch "DROP DATABASE IF EXISTS $T" >/dev/null; }
trap cleanup EXIT

echo "== 0. base limpia"
DB=default ch "DROP DATABASE IF EXISTS $T" >/dev/null
"$ROOT/db/apply.sh" "$T" || exit 1
"$ROOT/db/apply.sh" "$T" || exit 1   # idempotencia
check "schema idempotente: 50 parametros, sin duplicar" "$(ch "SELECT count() FROM parametros")" "50"
check "21 objetos (20 tablas y vistas + MV)" "$(ch "SELECT count() FROM system.tables WHERE database='$T'")" "21"
"$ROOT/db/apply.sh" "$T" "$ROOT/db/test/escenario.sql" || exit 1

echo "== 1. cuadre"
check "01 semaforo actual" "$(qs 01_cuadre_actual "arrayStringConcat(groupArray(concat(rubro,':',estado)),',')" emergencia_id=$E)" "AGUA:ABIERTO,ALB:ABIERTO,SAL:CRITICO,ALI:ABIERTO,LOG:ALERTA,RES:BLOQUEADO"
check "01 topes actuales (total 1.900 M)" "$(qs 01_cuadre_actual "arrayStringConcat(groupArray(toString(tope)),',')" emergencia_id=$E)" "399999400,500002100,399999400,399999400,199999700,0"
check "02 a 11:59 (antes del recorte): total y topes" "$(qs 02_cuadre_a_fecha "concat(toString(any(total_vigente)),' ',arrayStringConcat(groupArray(toString(tope)),','))" emergencia_id=$E "as_of=2026-08-12 11:59:00")" "2000000000 400000000,500000000,400000000,200000000,100000000,400000000"
check "02 a 11:59: semaforo (RES abierta, SAL critico)" "$(qs 02_cuadre_a_fecha "arrayStringConcat(groupArray(concat(rubro,':',estado)),',')" emergencia_id=$E "as_of=2026-08-12 11:59:00")" "AGUA:ABIERTO,ALB:ABIERTO,ALI:ABIERTO,LOG:ALERTA,RES:ABIERTO,SAL:CRITICO"
check "02 a 12:00 (tras recorte): SAL sobregirado en 43.158.400, LOG bloqueado" "$(qs 02_cuadre_a_fecha "concat(toString(any(total_vigente)),' ',arrayStringConcat(groupArray(concat(rubro,':',estado)),','),' ',toString(sumIf(sobregiro, rubro='SAL')))" emergencia_id=$E "as_of=2026-08-12 12:00:00")" "1600000000 AGUA:ABIERTO,ALB:ALERTA,ALI:ABIERTO,LOG:BLOQUEADO,RES:BLOQUEADO,SAL:SOBREGIRADO 43158400"
check "02 ahora = 01 (libro y vista materializada coinciden)" "$(qs 02_cuadre_a_fecha "arrayStringConcat(groupArray(concat(rubro,':',toString(tope),':',toString(comprometido))),',')" emergencia_id=$E "as_of=2030-01-01 00:00:00")" "$(qs 01_cuadre_actual "arrayStringConcat(arraySort(groupArray(concat(rubro,':',toString(tope),':',toString(comprometido)))),',')" emergencia_id=$E)"
check "03 disponible AGUA" "$(qs 03_disponible_rubro "concat(toString(disponible),' ',estado,' firmas=',toString(firmas_requeridas))" emergencia_id=$E rubro=AGUA)" "399999400 ABIERTO firmas=1"
check "03 disponible SAL (critico exige 2 firmas)" "$(qs 03_disponible_rubro "concat(toString(disponible),' ',estado,' firmas=',toString(firmas_requeridas))" emergencia_id=$E rubro=SAL)" "19999400 CRITICO firmas=2"
check "03 disponible RES (reserva exige 2 firmas)" "$(qs 03_disponible_rubro "concat(estado,' firmas=',toString(firmas_requeridas),' reserva=',toString(es_reserva))" emergencia_id=$E rubro=RES)" "BLOQUEADO firmas=2 reserva=1"
check "03 rubro inexistente falla cerrado (BLOQUEADO)" "$(qs 03_disponible_rubro "estado" emergencia_id=$E rubro=XXX)" "BLOQUEADO"

echo "== 2. alertas"
check "D1 CUFE repetido" "$(qs 04_d1_cufe "arrayStringConcat(groupArray(concat(entidad_id,'<-',original_id)),',')" emergencia_id=$E factura_id=)" "fac-1001-dup<-fac-1001"
check "D1 modo compuerta (una factura limpia no dispara)" "$(qs 04_d1_cufe "count()" emergencia_id=$E factura_id=fac-n2)" "0"
check "D2 NIT + numero" "$(qs 05_d2_nit_numero "arrayStringConcat(groupArray(concat(entidad_id,'<-',original_id)),',')" emergencia_id=$E factura_id=)" "fac-2002<-fac-2001"
check "D3 sha256" "$(qs 06_d3_sha256 "arrayStringConcat(groupArray(concat(entidad_id,'<-',original_id)),',')" emergencia_id=$E factura_id=)" "fac-3002<-fac-3001"
check "D4 casi duplicado (100 % items, total 0 %)" "$(qs 07_d4_casi_duplicado "arrayStringConcat(groupArray(concat(entidad_id,'<-',original_id,' ',toString(valor))),',')" emergencia_id=$E factura_id=)" "fac-1001-dup<-fac-1001 1"
check "sobreprecio: carpas +89 % (local, bloquea) y colchoneta (SECOP, bloquea)" "$(qs 08_sobreprecio "arrayStringConcat(groupArray(concat(entidad_id,':',nivel,':',fuente_ref,':',toString(pct_sobre_referencia))),',')" emergencia_id=$E factura_id= "as_of=2026-08-12 13:00:00")" "fac-colch:BLOQUEA:SECOP:75,fac-over:BLOQUEA:LOCAL:88.8"
check "sobreprecio: texto legible" "$(qs 08_sobreprecio "detalle" emergencia_id=$E factura_id=fac-over "as_of=2026-08-12 13:00:00")" 'Carpa 4 personas a $1.850.000; mediana de esta emergencia $980.000 (n=7) (+89 %), z robusto 29.3, limite con prima 1.1 = $1.078.000'
check "sobreprecio: factura sana no dispara" "$(qs 08_sobreprecio "count()" emergencia_id=$E factura_id=fac-n3 "as_of=2026-08-12 13:00:00")" "0"
check "S5 vinculos compartidos" "$(qs 09_s5_vinculos "arrayStringConcat(groupArray(concat(entidad_id,'~',arrayStringConcat(vinculado_con,','),' ',toString(puntos))),';')" emergencia_id=$E nit=)" "900100003~900100004 25;900100004~900100003 25"
check "D6 duplicidad entre actores (350 vs 300 x 1.10)" "$(qs 10_d6_duplicidad_actores "concat(entidad_id,' ',toString(valor))" emergencia_id=$E "as_of=2026-08-12 00:00:00")" "27001/ALB/CARPA_4P 1.1667"
check "D6 fuera de la ventana de 15 dias no dispara" "$(qs 10_d6_duplicidad_actores "count()" emergencia_id=$E "as_of=2026-09-30 00:00:00")" "0"

echo "== 3. auditoria, wow, integridad, proveedor, croma"
check "11 auditoria: 5 eventos del recorte y la adicion" "$(qs 11_auditoria_linea_tiempo "count()" emergencia_id=$E "desde=2026-08-12 11:00:00" "hasta=2026-08-12 13:00:00")" "5"
check "11 auditoria: total vigente corrido tras la adicion" "$(qs 11_auditoria_linea_tiempo "max(total_vigente_despues)" emergencia_id=$E "desde=2026-08-12 11:00:00" "hasta=2026-08-12 13:00:00")" "1900000000"
check "11 auditoria: los rechazos aparecen" "$(qs 11_auditoria_linea_tiempo "countIf(detalle LIKE 'RECHAZADO%')" emergencia_id=$E "desde=2026-01-01 00:00:00" "hasta=2027-01-01 00:00:00")" "2"
check "12 wow: 7 cambios de semaforo (4 al recorte, 3 al adicionar)" "$(qs 12_wow_cuadre_minuto_a_minuto "count()" emergencia_id=$E "desde=2026-08-12 11:58:00" "hasta=2026-08-12 12:32:00" paso_s=60 solo_cambios=1)" "7"
check "12 wow: SAL pasa de CRITICO a SOBREGIRADO a las 12:00" "$(qs 12_wow_cuadre_minuto_a_minuto "anyIf(concat(estado_anterior,'>',estado), rubro='SAL' AND t = toDateTime64('2026-08-12 12:00:00',3,'UTC'))" emergencia_id=$E "desde=2026-08-12 11:58:00" "hasta=2026-08-12 12:32:00" paso_s=60 solo_cambios=1)" "CRITICO>SOBREGIRADO"
check "13 integridad: todas las invariantes en verde" "$(qs 13_integridad_libro "concat(toString(min(ok)),' en ',toString(count()),' chequeos')" emergencia_id=$E)" "1 en 19 chequeos"
check "14 score del proveedor C (90, NO_VALIDADO, 8 senales)" "$(qs 14_score_proveedor "concat(toString(any(score_total)),' ',any(decision_calculada),' ',toString(count()),' ',toString(any(estado_registrado)))" emergencia_id=$E nit=900100003)" "90 NO_VALIDADO 8 NO_VALIDADO"
check "14 decision calculada = estado registrado para todos" "$(qs 14_score_proveedor "countIf(toString(estado_registrado) != decision_calculada)" emergencia_id=$E nit=)" "0"
check "15 croma: gastado 20, ahorrado 20, 2 % del tope" "$(qs 15_croma_creditos "concat(toString(creditos_gastados),' ',toString(creditos_ahorrados),' ',toString(pct_del_tope_demo))" emergencia_id= | tail -1)" "20 20 2"

echo "== 4. motores y versionado"
check "proveedor C: ReplacingMergeTree deja la version 2" "$(ch "SELECT estado, score FROM proveedores FINAL WHERE nit='900100003' FORMAT TSV")" $'NO_VALIDADO\t90'
check "actor cooperante RETIRADO, ONG solo ANUNCIADA" "$(ch "SELECT arrayStringConcat(groupArray(concat(id,':',toString(estado))),',') FROM (SELECT id, estado FROM actores FINAL WHERE emergencia_id='$E' ORDER BY id)")" "act-coop:RETIRADO,act-gob:VERIFICADO,act-ong:ANUNCIADO,act-priv:VERIFICADO"
check "total vigente = solo actores verificados (ADICION - REDUCCION)" "$(ch "SELECT sum(total_delta) FROM cuadre_rubro WHERE emergencia_id='$E'")" "1900000000"
check "v_facturas_estado: duplicada RECHAZADA y pago de la factura con sobreprecio bloqueado" "$(ch "SELECT arrayStringConcat(groupArray(concat(id,':',estado,':',toString(pago_bloqueado))),',') FROM (SELECT id, estado, pago_bloqueado FROM v_facturas_estado WHERE id IN ('fac-1001','fac-1001-dup','fac-over') ORDER BY id)")" "fac-1001:PAGADA:0,fac-1001-dup:RECHAZADA:1,fac-over:RECIBIDA:1"

echo "== 5. idempotencia de inserts (insert_deduplication_token)"
INS="INSERT INTO eventos_libro (id,emergencia_id,rubro,tipo,monto,ts,usuario,motivo) VALUES ('dd-1','dedup','ALB','ASIGNACION',1000,'2026-08-10 10:00:00','u','prueba')"
for i in 1 2 3; do ch "$INS" async_insert=0 insert_deduplication_token=dd-1 >/dev/null; done
check "sync: 3 inserts con el mismo token = 1 fila" "$(ch "SELECT count() FROM eventos_libro WHERE emergencia_id='dedup'")" "1"
check "sync: la vista materializada tampoco duplica" "$(ch "SELECT sum(comprometido) FROM cuadre_rubro WHERE emergencia_id='dedup'")" "1000"
INS2="${INS/dd-1/dd-2}"
for i in 1 2; do ch "$INS2" async_insert=1 wait_for_async_insert=1 insert_deduplication_token=dd-2 >/dev/null; done
check "async (default en 26.6): 2 inserts con el mismo token = 1 fila mas" "$(ch "SELECT count() FROM eventos_libro WHERE emergencia_id='dedup'")" "2"
check "async: vista materializada consistente" "$(ch "SELECT sum(comprometido) FROM cuadre_rubro WHERE emergencia_id='dedup'")" "2000"
ch "${INS/1000/9999}" async_insert=0 insert_deduplication_token=dd-1 >/dev/null
check "mismo token con datos distintos: se descarta (por eso el token es el id del evento)" "$(ch "SELECT count() FROM eventos_libro WHERE emergencia_id='dedup' AND monto=9999")" "0"
INS3="${INS/dd-1/dd-3}"
ch "$INS3" async_insert=0 insert_deduplication_token=dd-3 >/dev/null
check "otro token = fila nueva" "$(ch "SELECT count() FROM eventos_libro WHERE emergencia_id='dedup'")" "3"
check "I0 ids repetidos = 0 tras los reintentos" "$(qs 13_integridad_libro "toString(valor)" emergencia_id=dedup | head -1)" "0"

echo "== 6. constraints del libro"
rej() { ch "$1" async_insert=0 2>&1 | grep -c "$2"; }
check "monto negativo rechazado" "$(rej "INSERT INTO eventos_libro (id,emergencia_id,tipo,monto,ts,usuario,motivo) VALUES ('c1','x','PAGO',-5,now(),'u','m')" c_monto_no_negativo)" "1"
check "sin quien/por que rechazado" "$(rej "INSERT INTO eventos_libro (id,emergencia_id,tipo,ts,usuario,motivo) VALUES ('c2','x','PAGO',now(),'','')" c_quien_y_porque)" "1"
check "REPROGRAMACION que no suma 100 % rechazada" "$(rej "INSERT INTO eventos_libro (id,emergencia_id,tipo,ts,usuario,motivo,pesos) VALUES ('c3','x','REPROGRAMACION',now(),'u','m',map('A',500000))" c_pesos_suman_100)" "1"
check "RECHAZO sin regla rechazado" "$(rej "INSERT INTO eventos_libro (id,emergencia_id,tipo,ts,usuario,motivo) VALUES ('c4','x','RECHAZO',now(),'u','m')" c_rechazo_con_regla)" "1"

echo "== 7. I4b mira el estado del proveedor al asignar, no el de hoy"
ch "INSERT INTO proveedor_senales (emergencia_id,nit,evaluacion_id,codigo,disparada,puntos,fuente,detalle,ts) VALUES
  ('i4b','800','ev-1','S2',1,20,'RUES','validado al inicio','2026-01-01 10:00:00'),
  ('i4b','800','ev-2','S2',1,20,'RUES','reevaluado','2026-06-01 10:00:00'),
  ('i4b','800','ev-2','S7',1,40,'RUES','matricula sin renovar','2026-06-01 10:00:00')" >/dev/null
ch "INSERT INTO proveedores (emergencia_id,nit,razon_social,fecha_inscripcion,estado,score,evaluacion_id,vinculos,version) VALUES ('i4b','800','P','2026-01-01','NO_VALIDADO',60,'ev-2',[],2)" >/dev/null
ch "INSERT INTO eventos_libro (id,emergencia_id,rubro,tipo,monto,ts,usuario,motivo,proveedor_nit,asignacion_id) VALUES ('i4b-a1','i4b','ALB','ASIGNACION',10,'2026-02-01 10:00:00','u','asignada cuando estaba validado','800','i4b-a1')" async_insert=0 >/dev/null
check "asignacion previa a la caida del proveedor no rompe I4b" "$(qs 13_integridad_libro "toString(ok)" emergencia_id=i4b | sed -n 6p)" "1"
ch "INSERT INTO eventos_libro (id,emergencia_id,rubro,tipo,monto,ts,usuario,motivo,proveedor_nit,asignacion_id) VALUES ('i4b-a2','i4b','ALB','ASIGNACION',10,'2026-07-01 10:00:00','u','asignada ya NO_VALIDADO','800','i4b-a2')" async_insert=0 >/dev/null
check "asignacion con el proveedor ya NO_VALIDADO rompe I4b" "$(qs 13_integridad_libro "concat(toString(valor),' ',toString(ok))" emergencia_id=i4b | sed -n 6p)" "1 0"

echo "== resultado: $((n-fail))/$n"
exit $fail
