#!/usr/bin/env bash
# Verificacion end to end: crea pnud_test desde cero, aplica schema.sql (dos veces), carga el escenario,
# corre cada consulta de db/queries contra resultados esperados, prueba dedup y constraints y BORRA pnud_test.
# Uso: db/test/verificar.sh        (nunca toca la base pnud)
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
T=pnud_test_$$; E=sismo-2026
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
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
check "schema idempotente: 334 parametros, sin duplicar" "$(ch "SELECT count() FROM parametros")" "334"
check "66 objetos (65 tablas y vistas + MV)" "$(ch "SELECT count() FROM system.tables WHERE database='$T'")" "66"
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
# fac-n7 repite a fac-n6 (mismo NIT, mismo dia, 5 carpas) con el precio 0,99 % mas alto: con tolerancia de precio (ADR 0008) es casi duplicado.
check "D4 casi duplicado (100 % items; n7 a +0,99 % de precio tambien)" "$(qs 07_d4_casi_duplicado "arrayStringConcat(groupArray(concat(entidad_id,'<-',original_id,' ',toString(valor))),',')" emergencia_id=$E factura_id=)" "fac-1001-dup<-fac-1001 1,fac-n7<-fac-n6 1"
check "sobreprecio: carpas +89 % (local, bloquea) y colchoneta (referencia externa, bloquea)" "$(qs 08_sobreprecio "arrayStringConcat(groupArray(concat(entidad_id,':',nivel,':',fuente_ref,':',toString(pct_sobre_referencia))),',')" emergencia_id=$E factura_id= "as_of=2026-08-12 13:00:00")" "fac-colch:BLOQUEA:EXTERNA:75,fac-over:BLOQUEA:LOCAL:88.8"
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
check "13 integridad: todas las invariantes en verde" "$(qs 13_integridad_libro "concat(toString(min(ok)),' en ',toString(count()),' chequeos')" emergencia_id=$E)" "1 en 21 chequeos"
check "D5 fraccionamiento: 3 facturas de 900100002 justo bajo 20 M" "$(qs 16_d5_fraccionamiento "arrayStringConcat(groupArray(concat(entidad_id,' ',toString(valor))),',')" emergencia_id=$E factura_id=)" "fac-f3 3"
check "D5 modo compuerta: la segunda factura aun no completa el grupo" "$(qs 16_d5_fraccionamiento "count()" emergencia_id=$E factura_id=fac-f2)" "0"
check "sobreprecio a fecha no mira facturas futuras (a las 10:15 la mediana local tiene n=1, cae a SECOP/techo)" "$(qs 08_sobreprecio "countIf(fuente_ref='LOCAL')" emergencia_id=$E factura_id=fac-1001-dup "as_of=2026-08-11 10:15:00")" "0"
check "14 score del proveedor C (90, NO_VALIDADO, 8 senales)" "$(qs 14_score_proveedor "concat(toString(any(score_total)),' ',any(decision_calculada),' ',toString(count()),' ',toString(any(estado_registrado)))" emergencia_id=$E nit=900100003)" "90 NO_VALIDADO 8 NO_VALIDADO"
check "14 decision calculada = estado registrado para todos" "$(qs 14_score_proveedor "countIf(toString(estado_registrado) != decision_calculada)" emergencia_id=$E nit=)" "0"
check "15 croma: gastado 20, ahorrado 20, 2 % del tope" "$(qs 15_croma_creditos "concat(toString(creditos_gastados),' ',toString(creditos_ahorrados),' ',toString(pct_del_tope_demo))" emergencia_id= cuenta= | tail -1)" "20 20 2"

echo "== 4. motores y versionado"
check "proveedor C: ReplacingMergeTree deja la version 2" "$(ch "SELECT estado, score FROM proveedores FINAL WHERE nit='900100003' FORMAT TSV")" $'NO_VALIDADO\t90'
check "actor cooperante RETIRADO, ONG solo ANUNCIADA" "$(ch "SELECT arrayStringConcat(groupArray(concat(id,':',toString(estado))),',') FROM (SELECT id, estado FROM actores FINAL WHERE emergencia_id='$E' ORDER BY id)")" "act-coop:RETIRADO,act-gob:VERIFICADO,act-ong:ANUNCIADO,act-priv:VERIFICADO"
check "total vigente = solo actores verificados (ADICION - REDUCCION)" "$(ch "SELECT sum(total_delta) FROM cuadre_rubro WHERE emergencia_id='$E'")" "1900000000"
check "v_facturas_estado: duplicada RECHAZADA y pago de la factura con sobreprecio bloqueado" "$(ch "SELECT arrayStringConcat(groupArray(concat(id,':',estado,':',toString(pago_bloqueado))),',') FROM (SELECT id, estado, pago_bloqueado FROM v_facturas_estado WHERE id IN ('fac-1001','fac-1001-dup','fac-over') ORDER BY id)")" "fac-1001:PAGADA:0,fac-1001-dup:RECHAZADA:1,fac-over:RECIBIDA:1"
# Resolucion de una alerta (ADR 0007): version nueva de la misma alerta. DESCARTADA sigue reteniendo; RESUELTA libera.
ch "INSERT INTO alertas (id,emergencia_id,regla,nivel,entidad_tipo,entidad_id,detalle,estado,resuelta_por,version,ts) VALUES ('al-sp-1','sismo-2026','SOBREPRECIO','BLOQUEA','FACTURA','fac-over','x','DESCARTADA','compras1,aprob1',2,'2026-08-12 15:00:00')" async_insert=0 >/dev/null
check "alerta DESCARTADA sigue reteniendo el pago" "$(ch "SELECT toString(pago_bloqueado) FROM v_facturas_estado WHERE id='fac-over' LIMIT 1")" "1"
ch "INSERT INTO alertas (id,emergencia_id,regla,nivel,entidad_tipo,entidad_id,detalle,estado,resuelta_por,version,ts) VALUES ('al-sp-1','sismo-2026','SOBREPRECIO','BLOQUEA','FACTURA','fac-over','x','RESUELTA','compras1,aprob1',3,'2026-08-12 15:00:00')" async_insert=0 >/dev/null
check "alerta RESUELTA (version nueva, mismo id) libera el pago" "$(ch "SELECT toString(pago_bloqueado) FROM v_facturas_estado WHERE id='fac-over' LIMIT 1")" "0"
check "el libro acepta el evento RESOLUCION (Enum8 migrado)" "$(ch "SELECT toInt8(CAST('RESOLUCION' AS Enum8('ADICION' = 1, 'REDUCCION' = 2, 'REPROGRAMACION' = 3, 'ASIGNACION' = 4, 'LIBERACION' = 5, 'FACTURA' = 6, 'RECIBIDO' = 7, 'PAGO' = 8, 'RECHAZO' = 9, 'DESBLOQUEO' = 10, 'SOBREGIRO' = 11, 'RESOLUCION' = 12))) * (SELECT count() FROM system.columns WHERE database='$T' AND table='eventos_libro' AND name='tipo' AND position(type, 'RESOLUCION') > 0)")" "12"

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
check "asignacion previa a la caida del proveedor no rompe I4b" "$(qs 13_integridad_libro "toString(anyIf(ok, invariante='I4b'))" emergencia_id=i4b)" "1"
ch "INSERT INTO eventos_libro (id,emergencia_id,rubro,tipo,monto,ts,usuario,motivo,proveedor_nit,asignacion_id) VALUES ('i4b-a2','i4b','ALB','ASIGNACION',10,'2026-07-01 10:00:00','u','asignada ya NO_VALIDADO','800','i4b-a2')" async_insert=0 >/dev/null
check "asignacion con el proveedor ya NO_VALIDADO rompe I4b" "$(qs 13_integridad_libro "anyIf(concat(toString(valor),' ',toString(ok)), invariante='I4b')" emergencia_id=i4b)" "1 0"

echo "== 7a. concurrencia entre instancias (ADR 0031): la asignacion revertida no rompe I1, la que la pisa si"
# Tope A = 100. cc-a1 (60) y cc-a2 (60) pasaron a la vez en dos instancias; cc-a2 vio el exceso y se revirtio con
# LIBERACION CONCURRENCIA + RECHAZO. cc-a3 (50) es una asignacion posterior que si pasa el tope: I1 la sigue viendo.
ch "INSERT INTO eventos_libro (id,emergencia_id,rubro,tipo,monto,ts,usuario,motivo,pesos,asignacion_id,regla,tipo_intentado) VALUES
  ('cc-rep','cc','GLOBAL','REPROGRAMACION',0,'2026-08-12 09:00:00','u','m',map('A',1000000),'','',''),
  ('cc-add','cc','GLOBAL','ADICION',100,'2026-08-12 09:00:00','u','m',map(),'','',''),
  ('cc-a1','cc','A','ASIGNACION',60,'2026-08-13 10:00:00','u','m',map(),'cc-a1','',''),
  ('cc-a2','cc','A','ASIGNACION',60,'2026-08-13 10:00:00.001','u','m',map(),'cc-a2','',''),
  ('cc-a2:reverso','cc','A','LIBERACION',60,'2026-08-13 10:00:00.300','u','m',map(),'cc-a2','CONCURRENCIA',''),
  ('cc-a2:concurrencia','cc','A','RECHAZO',60,'2026-08-13 10:00:00.300','u','m',map(),'cc-a2','CONCURRENCIA','ASIGNACION')" async_insert=0 >/dev/null
check "I1 con un reverso por concurrencia: verde, comprometido 60 de 100" "$(qs 13_integridad_libro "concat(toString(anyIf(ok, invariante='I1')),' ',toString(anyIf(valor, invariante='I2' AND entidad='A')))" emergencia_id=cc)" "1 -60"
ch "INSERT INTO eventos_libro (id,emergencia_id,rubro,tipo,monto,ts,usuario,motivo,asignacion_id) VALUES ('cc-a3','cc','A','ASIGNACION',50,'2026-08-13 11:00:00','u','m','cc-a3')" async_insert=0 >/dev/null
check "I1 sigue viendo una asignacion que pasa el tope sin reverso" "$(qs 13_integridad_libro "anyIf(concat(entidad,' ',toString(ok)), invariante='I1')" emergencia_id=cc)" "cc-a3 0"

echo "== 7b. S9 capacidad (ADR 0014): se registra por asignacion y exige segunda firma en I5"
check "proveedor_senales acepta S9 (Enum8 migrado, ALTER idempotente)" "$(ch "SELECT toInt8(CAST('S9' AS Enum8('S1' = 1, 'S2' = 2, 'S3' = 3, 'S4' = 4, 'S5' = 5, 'S6' = 6, 'S7' = 7, 'S8' = 8, 'S9' = 9))) * (SELECT count() FROM system.columns WHERE database='$T' AND table='proveedor_senales' AND name='codigo' AND position(type, 'S9') > 0)")" "9"
ch "INSERT INTO proveedores (emergencia_id,nit,razon_social,fecha_inscripcion,estado,score,evaluacion_id,vinculos,version) VALUES ('s9','901894980','F','2026-08-12','VALIDADO',0,'ev-0',[],1)" >/dev/null
# s9-a1: 113 x patrimonio con una firma (rompe I5); s9-a2: S9 con dos firmas (cumple); s9-a3: sin S9 y una firma (cumple: la
# fila S9 de s9-a2, 40 puntos, no es una evaluacion del proveedor y no sube su score).
ch "INSERT INTO proveedor_senales (emergencia_id,nit,evaluacion_id,codigo,disparada,puntos,valor,umbral,fuente,detalle,ts) VALUES
  ('s9','901894980','ev-0','S1',0,0,'','','RUES','validado','2026-08-12 09:00:00'),
  ('s9','901894980','s9-a1','S9',1,40,'113,3 × patrimonio','> 50 × patrimonio','RUES','asignado 10.100 M, patrimonio 89 M','2026-08-13 10:00:00'),
  ('s9','901894980','s9-a2','S9',1,40,'113,4 × patrimonio','> 50 × patrimonio','RUES','con dos firmas','2026-08-13 11:00:00')" >/dev/null
ch "INSERT INTO eventos_libro (id,emergencia_id,rubro,tipo,monto,ts,usuario,motivo,pesos,proveedor_nit,asignacion_id,aprobaciones) VALUES
  ('s9-rep','s9','GLOBAL','REPROGRAMACION',0,'2026-08-12 09:00:00','u','m',map('A',1000000),'','',[]),
  ('s9-add','s9','GLOBAL','ADICION',100000000000,'2026-08-12 09:00:00','u','m',map(),'','',[]),
  ('s9-a1','s9','A','ASIGNACION',10100000000,'2026-08-13 10:00:00','u','m',map(),'901894980','s9-a1',[]),
  ('s9-a2','s9','A','ASIGNACION',10000000,'2026-08-13 11:00:00','u','m',map(),'901894980','s9-a2',['u','aprob1']),
  ('s9-a3','s9','A','ASIGNACION',10000000,'2026-08-13 12:00:00','u','m',map(),'901894980','s9-a3',[])" async_insert=0 >/dev/null
check "I5 con S9: solo s9-a1 (S9 disparada con una firma)" "$(qs 13_integridad_libro "anyIf(entidad, invariante='I5')" emergencia_id=s9)" "s9-a1"
check "I4b con S9: la fila S9 no cuenta como evaluacion del proveedor" "$(qs 13_integridad_libro "toString(anyIf(ok, invariante='I4b'))" emergencia_id=s9)" "1"
check "14 score del proveedor no mezcla S9 (sigue la evaluacion vigente)" "$(qs 14_score_proveedor "concat(toString(count()),' ',toString(any(score_total)))" emergencia_id=s9 nit=901894980)" "1 0"

echo "== 7c. S10 historial en SECOP (ADR 0026): se registra por asignacion, 0 puntos, y exige segunda firma en I5"
check "proveedor_senales acepta S10 (Enum8 migrado, ALTER idempotente)" "$(ch "SELECT count() FROM system.columns WHERE database='$T' AND table='proveedor_senales' AND name='codigo' AND position(type, '\'S10\' = 10') > 0")" "1"
check "gate_historial_nivel_min sembrado en ALTO (PARAMETROS §5)" "$(ch "SELECT valor_txt FROM parametros_vigentes(emergencia_id='s10', a_fecha=now64(3)) WHERE clave='gate_historial_nivel_min'")" "ALTO"
check "gate_historial_reglas_firma sembrado en A32 (PARAMETROS §5, ADR 0033)" "$(ch "SELECT valor_txt FROM parametros_vigentes(emergencia_id='s10', a_fecha=now64(3)) WHERE clave='gate_historial_reglas_firma'")" "A32"
ch "INSERT INTO proveedores (emergencia_id,nit,razon_social,fecha_inscripcion,estado,score,evaluacion_id,vinculos,version) VALUES ('s10','901655627','P','2026-08-12','VALIDADO',0,'ev-0',[],1)" >/dev/null
# s10-a1: historial CRITICO con una firma (rompe I5); s10-a2: con dos firmas (cumple); s10-a3: S10 evaluada sin disparar, una firma (cumple).
ch "INSERT INTO proveedor_senales (emergencia_id,nit,evaluacion_id,codigo,disparada,puntos,valor,umbral,fuente,detalle,ts) VALUES
  ('s10','901655627','ev-0','S1',0,0,'','','RUES','validado','2026-08-12 09:00:00'),
  ('s10','901655627','s10-a1','S10',1,0,'CRITICO 85 (CO1.PCCNTR.10044137)','nivel ≥ ALTO (score ≥ 40)','SECOP','historial: CO1.PCCNTR.10044137 CRITICO 85 (A15, A21, A27)','2026-08-13 10:00:00'),
  ('s10','901655627','s10-a2','S10',1,0,'CRITICO 85 (CO1.PCCNTR.10044137)','nivel ≥ ALTO (score ≥ 40)','SECOP','con dos firmas','2026-08-13 11:00:00'),
  ('s10','901655627','s10-a3','S10',0,0,'MEDIO 30 (CO1.PCCNTR.1)','nivel ≥ ALTO (score ≥ 40)','SECOP','no dispara','2026-08-13 12:00:00')" >/dev/null
ch "INSERT INTO eventos_libro (id,emergencia_id,rubro,tipo,monto,ts,usuario,motivo,pesos,proveedor_nit,asignacion_id,aprobaciones) VALUES
  ('s10-rep','s10','GLOBAL','REPROGRAMACION',0,'2026-08-12 09:00:00','u','m',map('A',1000000),'','',[]),
  ('s10-add','s10','GLOBAL','ADICION',100000000000,'2026-08-12 09:00:00','u','m',map(),'','',[]),
  ('s10-a1','s10','A','ASIGNACION',10000000,'2026-08-13 10:00:00','u','m',map(),'901655627','s10-a1',[]),
  ('s10-a2','s10','A','ASIGNACION',10000000,'2026-08-13 11:00:00','u','m',map(),'901655627','s10-a2',['u','aprob1']),
  ('s10-a3','s10','A','ASIGNACION',10000000,'2026-08-13 12:00:00','u','m',map(),'901655627','s10-a3',[])" async_insert=0 >/dev/null
check "I5 con S10: solo s10-a1 (historial CRITICO con una firma)" "$(qs 13_integridad_libro "anyIf(entidad, invariante='I5')" emergencia_id=s10)" "s10-a1"
check "I4b con S10: la fila S10 no cuenta como evaluacion del proveedor" "$(qs 13_integridad_libro "toString(anyIf(ok, invariante='I4b'))" emergencia_id=s10)" "1"

echo "== 8. invariantes nuevas (regresion de los errores de logica)"
L="INSERT INTO eventos_libro (id,emergencia_id,rubro,tipo,monto,ts,usuario,motivo,pesos,proveedor_nit,asignacion_id,factura_id,aprobaciones) VALUES"
ch "INSERT INTO proveedores (emergencia_id,nit,razon_social,fecha_inscripcion,estado,score,vinculos,version) VALUES ('inv','P1','P','2026-01-01','VALIDADO',0,[],1)" >/dev/null
ch "$L ('v-rep','inv','GLOBAL','REPROGRAMACION',0,'2026-01-01 09:00:00','u','m',map('A',500000,'RES',500000),'','','',[]),
  ('v-add','inv','GLOBAL','ADICION',1000,'2026-01-01 09:00:00','u','m',map(),'','','',[]),
  ('v-a1','inv','A','ASIGNACION',400,'2026-01-01 10:00:00','u','m',map(),'P1','v-a1','',[]),
  ('v-red','inv','GLOBAL','REDUCCION',400,'2026-01-02 10:00:00','u','m',map(),'','','',[]),
  ('v-sob','inv','A','SOBREGIRO',100,'2026-01-02 10:00:00','sistema','m',map(),'','','',[])" async_insert=0 >/dev/null
check "I1: el sobregiro por recorte no rompe I1" "$(qs 13_integridad_libro "anyIf(toString(ok), invariante='I1')" emergencia_id=inv)" "1"
ch "$L ('v-a2','inv','A','ASIGNACION',10,'2026-01-03 10:00:00','u','m',map(),'P1','v-a2','',[])" async_insert=0 >/dev/null
check "I1: asignar sobre un rubro ya sobregirado SI rompe I1 (antes el SOBREGIRO lo eximia para siempre)" "$(qs 13_integridad_libro "anyIf(concat(entidad,' ',toString(ok)), invariante='I1')" emergencia_id=inv)" "v-a2 0"
check "I5: v-a1 quedo en 80 % (1 firma basta), v-a2 sobre tope sin 2 firmas" "$(qs 13_integridad_libro "anyIf(entidad, invariante='I5')" emergencia_id=inv)" "v-a2"
ch "$L ('v-a3','inv','RES','ASIGNACION',10,'2026-01-03 11:00:00','u','m',map(),'P1','v-a3','',['u','u2'])" async_insert=0 >/dev/null
check "I5: reserva con 2 firmas distintas cumple" "$(qs 13_integridad_libro "anyIf(entidad, invariante='I5')" emergencia_id=inv)" "v-a2"
ch "INSERT INTO facturas (id,emergencia_id,asignacion_id,nit,numero_factura,fecha_emision,total,ts) VALUES ('v-f1','inv','v-a1','OTRO','1','2026-01-04',300,'2026-01-04 10:00:00')" >/dev/null
check "I4c: factura de otro NIT colgada de la asignacion de P1" "$(qs 13_integridad_libro "anyIf(entidad, invariante='I4c')" emergencia_id=inv)" "v-f1"
ch "$L ('v-r1','inv','A','RECIBIDO',300,'2026-01-04 11:00:00','u','m',map(),'P1','v-a1','v-f1',[]),
  ('v-r2','inv','A','RECIBIDO',150,'2026-01-04 11:00:00','u','m',map(),'P1','v-a2','v-f2',[]),
  ('v-p1','inv','A','PAGO',350,'2026-01-04 12:00:00','u','m',map(),'P1','v-a1','v-f1',[])" async_insert=0 >/dev/null
check "I2b: v-a2 (10) con 150 causado; el agregado del rubro (450 <= 410? no) lo ve, pero solo I2b dice cual" "$(qs 13_integridad_libro "anyIf(entidad, invariante='I2b')" emergencia_id=inv)" "v-a2"
check "I3b: factura v-f1 pagada 350 con 300 causado" "$(qs 13_integridad_libro "anyIf(entidad, invariante='I3b')" emergencia_id=inv)" "v-f1"
ch "INSERT INTO alertas (id,emergencia_id,regla,nivel,entidad_tipo,entidad_id,detalle,version,ts) VALUES ('al-v','inv','SOBREPRECIO','BLOQUEA','FACTURA','v-f1','retenida',1,'2026-01-04 10:30:00')" >/dev/null
check "I6: pago de una factura con alerta BLOQUEA abierta" "$(qs 13_integridad_libro "anyIf(entidad, invariante='I6')" emergencia_id=inv)" "v-f1"
ch "$L ('w-rep','wow','GLOBAL','REPROGRAMACION',0,'2026-01-01 09:00:00','u','m',map('A',1000000),'','','',[]),
  ('w-add1','wow','GLOBAL','ADICION',100,'2026-01-01 09:00:00','u','m',map(),'','','',[]),
  ('w-add2','wow','GLOBAL','ADICION',100,'2026-01-01 09:00:00','u','m',map(),'','','',[]),
  ('w-a1','wow','A','ASIGNACION',150,'2026-01-01 09:00:00','u','m',map(),'','w-a1','',[])" async_insert=0 >/dev/null
check "12 wow: dos ADICION con el mismo ts suman las dos (tope 200, no 100)" "$(qs 12_wow_cuadre_minuto_a_minuto "concat(toString(any(tope)),' ',any(estado))" emergencia_id=wow "desde=2026-01-01 09:00:00" "hasta=2026-01-01 09:00:00" paso_s=60 solo_cambios=0)" "200 ABIERTO"

echo "== 9. agentes de control sobre contratos observados (db/agentes)"
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor,valor_facturado,valor_pagado) VALUES
  ('k1','E1','Ent 1','Choco','Quibdo','Activo','Compraventa','Urgencia manifiesta','56101500','Suministro de carpas familiares lote 1','2026-08-11',0,'900000001','Prov 1',10000000,0,0),
  ('k2','E1','Ent 1','Choco','Quibdo','Activo','Compraventa','Urgencia manifiesta','56101500','Suministro de carpas familiares lote 1','2026-08-12',0,'900000001','Prov 1',10050000,0,0),
  ('k3','E1','Ent 1','Choco','Quibdo','Activo','Compraventa','Urgencia manifiesta','56101500','Suministro de colchonetas','2026-08-13',0,'900000001','Prov 1',9000000,0,0),
  ('k4','E1','Ent 1','Choco','Quibdo','Activo','Compraventa','Urgencia manifiesta','80111600','Apoyo a la gestion','2026-08-20',1,'PN-1','Persona natural',2000000,0,0),
  ('k5','E1','Ent 1','Choco','Quibdo','Activo','Compraventa','Urgencia manifiesta','80111600','Apoyo a la gestion 2','2026-09-20',0,'900000002','Prov 2',0,5000000,5000000),
  ('k6','E1','Ent 1','Choco','Quibdo','Activo','Compraventa','Urgencia manifiesta','78101800','Transporte de ayudas','2026-10-01',0,'900000003','Prov 3',1000000,0,0)" >/dev/null
ag() { local f; f=$(ls "$ROOT"/db/agentes/$1_*.sql); ch "SELECT arrayStringConcat(arraySort(groupArray(concat(entidad_id,' ',toString(valor)))),',') FROM ($(cat "$f"))"; }
check "C1 fraccionamiento: k3 completa 3 contratos en 7 dias" "$(ag C1)" "k3 3"
check "C2 concentracion: Prov 1 tiene 91 % de E1 en 2026 (5 contratos con valor)" "$(ag C2)" "k2 0.9064"
check "C3 posible duplicado: k2 repite objeto y valor (+0.5 %) de k1" "$(ag C3)" "k2 0"
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  SELECT concat('m', toString(number)), concat('EM', toString(number)), 'Ent', 'Choco', 'Quibdo', 'Activo', 'Compraventa', 'Urgencia manifiesta',
         '50192100', 'Raciones', toDateTime64('2025-01-01', 3, 'UTC') + toIntervalDay(number * 40), 0, concat('M', toString(number)), 'Prov', if(number = 10, 20000000, 1000000)
  FROM numbers(11)" >/dev/null
check "C4 monto atipico: 20 M frente a mediana 1 M de 11 contratos del mismo UNSPSC (umbral 15x, ADR 0009)" "$(ag C4)" "m10 20"
check "v_contratos_std: k1 (Choco, 2026-08-11, sin mencion del sismo) es CANDIDATO; m0 (2025) PRE_CRISIS" "$(ch "SELECT arrayStringConcat(groupArray(crisis_estado),',') FROM (SELECT crisis_estado FROM v_contratos_std WHERE id_contrato IN ('k1','m0') ORDER BY id_contrato)")" "CANDIDATO,PRE_CRISIS"
check "C5 ejecucion: k5 publicado en 0 con 5 M facturado" "$(ag C5)" "k5 5000000"
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('r1','860525148','FIDUCIARIA LA PREVISORA S.A.- FIDUPREVISORA S.A.','Distrito Capital de Bogota','Bogota','Activo','Otro','Regla aplicable','Contratación régimen especial','99999999','Suministro de carrotanques','2023-05-02',0,'900000098','Prov R',1000000),
  ('r2','8001','Alcaldia X','Arauca','Arauca','Activo','Otro','Urgencia manifiesta','Contratación directa','99999998','Obras','2026-10-01',0,'900000097','Prov R2',1000000)" >/dev/null
check "regimen: Fiduprevisora con regimen especial = art. 66; k1 (Choco, antes del DL 1420) y r2 (Arauca) = urgencia ordinaria" "$(ch "SELECT arrayStringConcat(groupArray(regimen),',') FROM (SELECT regimen FROM v_contratos_std WHERE id_contrato IN ('k1','r1','r2') ORDER BY id_contrato)")" "URGENCIA_MANIFIESTA_ORDINARIA,ESPECIAL_DESASTRE,URGENCIA_MANIFIESTA_ORDINARIA"
echo "== 9b. score de auditoria de contratos (db/auditoria/correr.sh, ADR 0010)"
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('k7','E1','Ent 1','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141100','Reconstruccion de vias por el sismo','2026-09-25',0,'900000007','Prov 7',2000000000),
  ('k8','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141101','Muros de contencion por el sismo','2026-09-26',0,'900777111','Prov 8',600000000),
  ('k9','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141102','Puentes peatonales por el sismo','2026-09-27',0,'900777222','Prov 9',300000000)" >/dev/null
# k8 y k9: contratistas verificados con Croma (emergencia 'auditoria'): señales S4/S5, patrimonio en RUES e insolvencia en Supersociedades.
ch "INSERT INTO proveedores (emergencia_id,nit,razon_social,fecha_inscripcion,estado,score,evaluacion_id,vinculos,version) VALUES
  ('auditoria','900777111','Prov 8','2020-01-01','VALIDADO',0,'ev-a',[],1), ('auditoria','900777222','Prov 9','2020-01-01','VALIDADO',0,'ev-a',[],1)" >/dev/null
ch "INSERT INTO proveedor_senales (emergencia_id,nit,evaluacion_id,codigo,disparada,puntos,fuente,detalle,valor,ts) VALUES
  ('auditoria','900777111','ev-a','S4',1,0,'SECOP','600 M en la crisis = 24.9 × su mayor contrato previo (24 M)','','2026-10-01 10:00:00'),
  ('auditoria','900777111','ev-a','S5',1,0,'RUES','comparte representante legal','NIT 900144171, consorcio CR (NIT 900954414)','2026-10-01 10:00:00')" >/dev/null
ch "INSERT INTO croma_cache (endpoint,request_hash,request_json,response_json,status_code,as_of,creditos) VALUES
  ('rues/entity-by-nit','t8','{\"document_number\":\"900777111\"}','{\"financials\":[{\"year\":\"2026\",\"equity\":10000000}]}',200,'2026-10-01',0),
  ('rues/entity-by-nit','t9','{\"document_number\":\"900777222\"}','{\"financials\":[{\"year\":\"2026\",\"equity\":20000000}]}',200,'2026-10-01',0),
  ('supersociedades/insolvency-processes-search','t8i','{}','{\"data\":{\"results\":[{\"document_number\":\"900777111\",\"process\":\"Reorganizacion\",\"admission_date\":\"2025-03-01\",\"stage\":\"confirmado\",\"active\":true}]}}',200,'2026-10-01',0)" >/dev/null
# ADR 0025. k12: patrimonio de RUES de 2013 (balance 2012) frente a un contrato de septiembre de 2026 = 120x: A27 con EVIDENCIA_VENCIDA, 0 puntos,
# texto con la fecha del balance. k13: contrato de 2023 (urgencia sin mencionar emergencia ni plazo corto); su contratista aparece CANCELADA en la
# consulta de hoy: el estado de RUES vence frente a un contrato de hace 45 meses (A21 EVIDENCIA_VENCIDA); y A3, A6 y A13 no miran antes de la crisis.
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,fecha_inicio,fecha_fin,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('k12','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141103','Muros por el sismo','2026-09-28',NULL,NULL,0,'900777555','Prov 12',600000000),
  ('k13','E9','Ent 9','Choco','Quibdo','Activo','Suministros','Urgencia manifiesta','Contratación directa','44121600','Papeleria de oficina','2023-03-01','2023-03-01','2024-03-01',0,'900777666','Prov 13',0)" >/dev/null
ch "INSERT INTO proveedores (emergencia_id,nit,razon_social,fecha_inscripcion,estado,score,evaluacion_id,vinculos,estado_rues,ultimo_anio_renovado,version) VALUES
  ('auditoria','900777555','Prov 12','2010-01-01','VALIDADO',0,'ev-a',[],'ACTIVA',2026,1), ('auditoria','900777666','Prov 13','2010-01-01','VALIDADO',0,'ev-a',[],'CANCELADA',2026,1)" >/dev/null
ch "INSERT INTO croma_cache (endpoint,request_hash,request_json,response_json,status_code,as_of,creditos) VALUES
  ('rues/entity-by-nit','t12','{\"document_number\":\"900777555\"}','{\"financials\":[{\"year\":\"2013\",\"equity\":5000000}]}',200,'2026-10-01',0)" >/dev/null
# ADR 0028 (A31). k14: contrato de la crisis con el NIT «No Definido» (el caso de Cali, CO1.PCCNTR.10017107); k15: de la crisis con NIT bien
# formado con puntos y DV (no dispara); k16: «No Definido» pero de 2023 (fuera del alcance CRISIS, no dispara).
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('k14','E9','Ent 9','Choco','Quibdo','Activo','Prestación de servicios','Urgencia manifiesta','Contratación directa','90101700','Alimentación por el sismo','2026-09-28',0,'No Definido','UNION TEMPORAL ALIMENTOS',1800000000),
  ('k15','E9','Ent 9','Choco','Quibdo','Activo','Prestación de servicios','Urgencia manifiesta','Contratación directa','90101700','Alimentación por el sismo','2026-09-28',0,'900.123.456-7','Prov 15',1800000000),
  ('k16','E9','Ent 9','Choco','Quibdo','Activo','Prestación de servicios','Urgencia manifiesta','Contratación directa','90101700','Alimentación','2023-03-01',0,'No Definido','UNION TEMPORAL VIEJA',1800000000)" >/dev/null
# ADR 0015. k10: contratista SIN perfil de Croma; su historial sale de datos abiertos (proveedor_historial): mayor previo 20 M,
# primer contrato 2025-12-01 (0,7 años al decreto). k8 tambien tiene fila en proveedor_historial, pero Croma gana (no se duplica).
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('k10','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141103','Albergues temporales por el sismo','2026-09-28',0,'9007773337','Prov 10',500000000)" >/dev/null
ch "INSERT INTO proveedor_historial (nit,corte,n_previos,n_secop_i,n_secop_ii,valor_previo_total,mayor_previo,mayor_previo_id,mayor_previo_fecha,primer_contrato,ultimo_previo,version) VALUES
  ('900777333','2026-08-10',2,1,1,30000000,20000000,'CO1.PCCNTR.1','2026-02-01','2025-12-01','2026-02-01',1),
  ('900777111','2026-08-10',1,0,1,1000000,1000000,'CO1.PCCNTR.2','2024-01-01','2024-01-01','2024-01-01',1)" >/dev/null
# A14 (ADR 0015): techo CCE de arroz en la Region 3 (Choco) $2.000 sin IVA; ajustada = 2.000 x 1,17 x 1,19 x 1,1 = $3.063.
ch "INSERT INTO precios_referencia (item_catalogo,region,fecha,fuente_id,precio_unitario,unspsc_code,fuente,as_of) VALUES ('AMP:ARROZ','27','2026-01-01','CCE_AMP_2026:Región 3:500 Gramos',2000,'','CCE_AMP_2026','2026-01-01 00:00:00')" >/dev/null
ch "INSERT INTO factura_items (emergencia_id,item_catalogo,factura_id,linea,nit,unidad,cantidad,precio_unitario,subtotal,municipio_dane,fecha,descripcion) VALUES
  ('amp-test','','fac-amp',1,'900100001','unidad',10,6000,60000,'27001','2026-09-01','Arroz blanco 500 g'),
  ('amp-test','','fac-amp',2,'900100001','unidad',10,3700,37000,'27001','2026-09-01','Arroz x 1 kg'),
  ('amp-test','','fac-amp',3,'900100001','unidad',10,7400,74000,'27001','2026-09-01','Arroz 1000 gr')" >/dev/null
# ADR 0029 (A32). k17: persona natural de la crisis con $1.200 M (dispara); k18: persona natural de la crisis con $500 M (bajo el piso:
# no dispara); k19: persona natural de 2023 con $1.200 M (fuera del alcance CRISIS); k20: empresa de la crisis con $1.200 M (no es persona).
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('k17','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141107','Obra por el sismo','2026-09-30',1,'PN-1111111111111111','Persona natural',1200000000),
  ('k18','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141107','Obra por el sismo','2026-09-30',1,'PN-2222222222222222','Persona natural',500000000),
  ('k19','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141107','Obra','2023-03-01',1,'PN-3333333333333333','Persona natural',1200000000),
  ('k20','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141107','Obra por el sismo','2026-09-30',0,'900555444','EMPRESA EJEMPLO S.A.S.',1200000000)" >/dev/null
ENV_FILE="${ENV_FILE:-$ROOT/.env}" "$ROOT/db/auditoria/correr.sh" "$T" aud-test >/dev/null
hz() { ch "SELECT arrayStringConcat(arraySort(groupArray(concat(regla,':',regimen,':',toString(puntos),'/',toString(puntos_ordinario)))),',') FROM hallazgos_contrato WHERE corrida_id='aud-test' AND id_contrato='$1' AND regla IN ($2)"; }
check "A18 (PROCEDIMIENTO_LEY80) bajo el DL 1420: se registra con 0 puntos y guarda los del regimen ordinario" "$(hz k7 "'A18'")" "A18:URGENCIA_MANIFIESTA_DL1420:0/10"
check "A7 (PROCEDIMIENTO_LEY80) en urgencia ordinaria (k3, antes del DL 1420) suma" "$(hz k3 "'A7'")" "A7:URGENCIA_MANIFIESTA_ORDINARIA:5/5"
check "A2 (PRINCIPIO) suma tambien en la crisis: k5 facturo 5 M sobre un valor de 0" "$(hz k5 "'A2'")" "A2:URGENCIA_MANIFIESTA_DL1420:10/10"
check "A19 solo bajo el DL 1420: k1 es CANDIDATO pero de urgencia ordinaria, no la tiene (ADR 0013)" "$(hz k1 "'A19'")" ""
check "A19 en k5 (DL 1420, CANDIDATO) es CONDICIONADA con 5; A6 no suma porque es el mismo hecho" "$(hz k5 "'A6','A19'")" "A19:URGENCIA_MANIFIESTA_DL1420:5/5,A6:URGENCIA_MANIFIESTA_DL1420:0/0"
hv() { ch "SELECT arrayStringConcat(arraySort(groupArray(concat(regla,':',toString(puntos),':',toString(toFloat64(valor_observado)),'/',toString(toFloat64(umbral))))),',') FROM hallazgos_contrato WHERE corrida_id='aud-test' AND id_contrato='$1' AND regla IN ('A15','A16','A17','A27','A28')"; }
check "k8: A15 24,9x vs 10x, A16 2 vinculados, A27 60x patrimonio vs 50x, A28 insolvencia activa (5)" "$(hv k8)" "A15:15:24.9/10,A16:10:2/0,A27:40:60/50,A28:5:1/0"
check "k9: A17 15x su patrimonio vs 10x (sin A27)" "$(hv k9)" "A17:20:15/10"
hu() { ch "SELECT arrayStringConcat(arraySort(groupArray(concat(regla,':',aplicacion,':',toString(puntos),':',toString(puntos_ordinario),':',toString(position(condicion,'Evidencia vencida') > 0),':',toString(position(condicion,'2012-12-31') > 0)))),',') FROM hallazgos_contrato WHERE corrida_id='aud-test' AND id_contrato='$1' AND regla IN ($2)"; }
check "k12 (ADR 0025): A27 con balance de 2012 es EVIDENCIA_VENCIDA, 0 puntos, dice que es vencida y la fecha del balance" "$(hu k12 "'A27'")" "A27:EVIDENCIA_VENCIDA:0:0:1:1"
check "k8 (ADR 0025): A27 con balance reciente conserva APLICA, 40 puntos y no dice vencida" "$(hu k8 "'A27'")" "A27:APLICA:40:40:0:0"
check "k13 (ADR 0025): A21 por estado de RUES a 45 meses de la firma es EVIDENCIA_VENCIDA con 0 puntos" "$(hu k13 "'A21'" | sed 's/:[01]:[01]$//')" "A21:EVIDENCIA_VENCIDA:0:0"
check "k13 (ADR 0025): A3, A6 y A13 solo miran la crisis: un contrato de 2023 sin fecha de objeto ni valor no las dispara" "$(hz k13 "'A3','A6','A13'")" ""
hs() { ch "SELECT arrayStringConcat(arraySort(groupArray(concat(regla,':',aplicacion,':',tipo_regla,':',severidad,':',toString(puntos),':',toString(position(condicion,'«No Definido»') > 0),':',toString(position(condicion,'razon para revisar') > 0 OR position(condicion,'Razon para revisar') > 0)))),',') FROM hallazgos_contrato WHERE corrida_id='aud-test' AND id_contrato='$1' AND regla='A31'"; }
check "k14 (ADR 0028): A31 contratista «No Definido» en la crisis: CONDICIONADA, ALTA, 30 puntos, dice el valor de SECOP y «razon para revisar»" "$(hs k14)" "A31:CONDICIONADA:CONTRATISTA:ALTA:30:1:1"
check "k15 (ADR 0028): un NIT con puntos y DV es un identificador usable: no dispara A31" "$(hz k15 "'A31'")" ""
check "k16 (ADR 0028): «No Definido» de 2023 queda fuera del alcance CRISIS: no dispara A31" "$(hz k16 "'A31'")" ""
ha() { ch "SELECT arrayStringConcat(arraySort(groupArray(concat(regla,':',aplicacion,':',tipo_regla,':',severidad,':',toString(puntos),':',toString(position(condicion,'razon para revisar') > 0 OR position(condicion,'Razon para revisar') > 0),':',toString(match(condicion, '[0-9]{6,}[^0-9.]|PN-|Pedro')) ))),',') FROM hallazgos_contrato WHERE corrida_id='aud-test' AND id_contrato='$1' AND regla='A32'"; }
check "k17 (ADR 0029): A32 persona natural de la crisis con \$1.200 M: CONDICIONADA, ALTA, 20 puntos, dice razon para revisar y no lleva documento ni nombre" "$(ha k17)" "A32:CONDICIONADA:CONTRATISTA:ALTA:20:1:0"
check "k18 (ADR 0029): una persona natural bajo el piso de \$1.000 M no dispara A32" "$(ha k18)" ""
check "k19 (ADR 0029): una persona natural de 2023 queda fuera del alcance CRISIS: no dispara A32" "$(ha k19)" ""
check "k20 (ADR 0029): una empresa con \$1.200 M no dispara A32 (no es persona natural)" "$(ha k20)" ""
check "k17 (ADR 0029): el desglose del score suma los 20 puntos de A32" "$(ch "SELECT concat(toString(has(reglas,'A32')),':',toString(arrayExists(x -> x.regla = 'A32' AND x.puntos = 20, desglose))) FROM v_score_contrato WHERE id_contrato='k17'")" "1:1"
# pn_entidad_motivo (ADR 0029): una senal basta; cedula con nombre de persona sigue siendo persona natural. Los patrones salen de parametros.
PEM="SELECT arrayStringConcat(groupArray(pn_entidad_motivo(t, d, n, g, tc, j, (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_razon_social_patron'), (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_nit_sociedad_patron'), (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_regimen_esal_justificacion')) AS m), ',') FROM (SELECT * FROM values('t String, d String, n String, g UInt8, tc String, j String',"
check "pn_entidad_motivo: grupo, forma de sociedad, NIT de sociedad (10 digitos y 900-902) y convenio Decreto 092 sin cedula son entidad" "$(ch "$PEM ('No Definido','No Definido','UT ALGO',1,'Prestación de servicios','Urgencia manifiesta'), ('Cédula de Ciudadanía','11111111','TODO FACIL SAS',0,'Obra','Urgencia manifiesta'), ('Otro','9001511319','Constructora Ejemplo',0,'Obra','Urgencia manifiesta'), ('Cédula de Ciudadanía','901688673','CONSTRUCTORA',0,'Obra','Urgencia manifiesta'), ('Otro','11111111','Casa Ejemplo',0,'Decreto 092 de 2017','Decreto 092 de 2017')))")" "GRUPO,RAZON_SOCIAL,NIT_SOCIEDAD,NIT_SOCIEDAD,DECRETO_092"
check "pn_entidad_motivo: cedula con nombre de persona, NIT de 9 digitos 8xx (puede ser cedula mas DV) y Decreto 092 con cedula siguen como persona natural" "$(ch "$PEM ('Cédula de Ciudadanía','88229077','Pedro Ejemplo Prueba',0,'Obra','Urgencia manifiesta'), ('Cédula de Ciudadanía','880123456','Maria Ejemplo Prueba',0,'Obra','Urgencia manifiesta'), ('Cédula de Ciudadanía','1105688288','Jazmin Ejemplo Prueba',0,'Decreto 092 de 2017','Decreto 092 de 2017'), ('Cédula de Ciudadanía','903123456','Luis Ejemplo Prueba',0,'Obra','Urgencia manifiesta')))")" ",,,"
check "k14 (ADR 0028): el desglose del score suma los 30 puntos" "$(ch "SELECT concat(toString(has(reglas,'A31')),':',toString(arrayExists(x -> x.regla = 'A31' AND x.puntos = 30, desglose)))  FROM v_score_contrato WHERE id_contrato='k14'")" "1:1"
check "k12 (ADR 0025): el hallazgo vencido sigue en el desglose y el score no lo suma" "$(ch "SELECT concat(toString(has(reglas,'A27')),':',toString(arrayExists(x -> x.regla = 'A27' AND x.aplicacion = 'EVIDENCIA_VENCIDA', desglose))) FROM v_score_contrato WHERE id_contrato='k12'")" "0:1"
check "v_tasa_regla (ADR 0025): A27 marca 2 contratos de crisis con 1 vencida y se calcula sobre el universo puntuado" "$(ch "SELECT concat(toString(contratos),':',toString(evidencia_vencida),':',toString(universo = (SELECT count() FROM v_score_contrato))) FROM v_tasa_regla WHERE regla='A27' AND periodo='TODO'")" "2:1:1"
hx() { ch "SELECT arrayStringConcat(arraySort(groupArray(concat(regla,':',toString(puntos),':',toString(toFloat64(valor_observado)),':',fuente))),',') FROM hallazgos_contrato WHERE corrida_id='aud-test' AND id_contrato='$1' AND regla IN ('A15','A22')"; }
check "k10 sin Croma: A15 25x y A22 0,7 años desde datos abiertos (SECOP Integrado)" "$(hx k10)" "A15:15:25:SECOP_INTEGRADO_DATOS_ABIERTOS,A22:5:0.7:SECOP_INTEGRADO_DATOS_ABIERTOS"
check "k8 con Croma: A15 solo de Croma aunque tenga historial de datos abiertos" "$(hx k8)" "A15:15:24.9:CROMA:secop_profile"
check "A14 por linea: 500 g a 6.000 = 1,96x retiene; 1 kg a 3.700 (1.850 por 500 g) pasa; 1.000 g a 7.400 = 1,21x alerta" "$(ch "SELECT arrayStringConcat(groupArray(concat(documento_id,':',toString(linea),':',toString(nivel),':',toString(toFloat64(razon)),':',toString(referencia_ajustada))),',') FROM (SELECT * FROM hallazgos_precio WHERE corrida_id='aud-test' ORDER BY linea)")" "fac-amp:1:RETENCION:1.9588:3063,fac-amp:3:ALERTA:1.2079:3063"
check "DV de la DIAN en las variantes del NIT (ICSSA 901450894-6)" "$(DB=$T ch "SELECT arrayStringConcat(arrayMap(p -> concat(p.1, '>', p.2), pares), ',') FROM ($(sed -E 's/[[:space:]]*--.*$//' "$ROOT/db/ingesta/nit_variantes.sql"))" param_nits=%5B%27901450894%27%5D)" "901450894>901450894,9014508946>901450894,901450894-6>901450894,901.450.894-6>901450894,901.450.894>901450894"
check "cobertura_contratista: k8 AUDITADO, k1 NO_AUDITADO; reglas lista solo las que suman" "$(ch "SELECT arrayStringConcat(groupArray(concat(id_contrato,':',cobertura_contratista,':',toString(has(reglas,'A6')))),',') FROM (SELECT * FROM v_score_contrato WHERE id_contrato IN ('k1','k5','k8') ORDER BY id_contrato)")" "k1:NO_AUDITADO:1,k5:NO_AUDITADO:0,k8:AUDITADO:0"
check "el desglose suma exactamente puntos_brutos y score = least(brutos, tope)" "$(ch "SELECT countIf(arraySum(arrayMap(x -> toUInt32(x.puntos), desglose)) != puntos_brutos OR score != least(puntos_brutos, 100)) FROM v_score_contrato")" "0"
check "cada regla de §21 tiene nombre, base legal, puntos, severidad, tipo y aplicacion" "$(ch "SELECT uniqExact(clave) FROM parametros WHERE match(clave, '^aud_(nombre|base_legal|puntos|severidad|tipo|aplicacion)_A[0-9]+$')")" "192"
echo "-- 45 S10 historial en la compuerta: contratistas de la crisis con su peor contrato en nivel >= gate_historial_nivel_min (ADR 0026)"
check "45: nivel_min y corte salen de parametros (ALTO, 40)" "$(qs 45_gate_historial "concat(nivel_min,' ',toString(corte))" emergencia_id=s10)" "ALTO 40"
check "45: k8 (CRITICO 70) por nivel y k17 (persona natural, A32) por regla pedirian segunda firma; el ejemplo dice contrato, nivel, score y reglas, sin NIT ni nombre" "$(qs 45_gate_historial "concat(toString(contratistas_s10),' ',toString(contratos_s10),' ',arrayStringConcat(ejemplos,'|'))" emergencia_id=s10)" "2 2 historial: k8 CRITICO 70 (A15, A16, A27, A28)"
check "45 (ADR 0033): reglas_firma = [A32]; 1 por nivel, 1 solo por A32; el ejemplo por regla dice contrato, regla y valor, sin documento ni hash" "$(qs 45_gate_historial "concat(arrayStringConcat(reglas_firma,','),' ',toString(contratistas_s10_nivel),' ',toString(contratistas_s10_regla),' ',arrayStringConcat(ejemplos_regla,'|'),' ',toString(arrayExists(x -> match(x, 'PN-|[0-9]{8,}'), ejemplos_regla)))" emergencia_id=s10)" "A32 1 1 historial: k17 MEDIO 20 (A32), valor \$1.200 M 0"
ch "INSERT INTO parametros (emergencia_id,clave,valor_num,valor_txt,unidad,version,vigente_desde,usuario,motivo,fuente) VALUES ('s10v','gate_historial_reglas_firma',0,'','',2,'2026-01-01 00:00:00','u','sin reglas','test')" >/dev/null
check "45 (ADR 0033): con gate_historial_reglas_firma vacio en la emergencia, solo k8 (por nivel)" "$(qs 45_gate_historial "concat(toString(length(reglas_firma)),' ',toString(contratistas_s10),' ',toString(contratistas_s10_regla))" emergencia_id=s10v)" "0 1 0"
echo "-- destilado y cobertura por tipo de irregularidad (AUDITORIA_CRISIS §9)"
check "v_auditoria_destilado: 12 etapas (8 del embudo, 4 sin revisar) y evaluados = universo puntuado" "$(ch "SELECT concat(toString(count()),' ',toString(countIf(grupo='EMBUDO')),' ',toString(sumIf(contratos, clave='EVALUADO') = (SELECT count() FROM v_score_contrato))) FROM v_auditoria_destilado")" "12 8 1"
check "v_auditoria_destilado: el embudo no crece de EVALUADO a CRITICO, en total y en la crisis" "$(ch "SELECT toString(arrayAll((a, b) -> a >= b, arraySlice(c, 1, 4), arraySlice(c, 2, 4)) AND arrayAll((a, b) -> a >= b, arraySlice(k, 1, 4), arraySlice(k, 2, 4))) FROM (SELECT groupArray(contratos) AS c, groupArray(contratos_crisis) AS k FROM (SELECT * FROM v_auditoria_destilado WHERE orden BETWEEN 3 AND 7 ORDER BY orden))")" "1"
check "v_auditoria_destilado: contratos y valor por etapa (EVALUADO, CON_HALLAZGOS, MEDIO+, ALTO+, CRITICO, S10 con k17 por A32 (ADR 0033), NO_AUDITADO, EVIDENCIA_VENCIDA)" "$(ch "SELECT arrayStringConcat(groupArray(concat(clave,':',toString(contratos),':',toString(contratos_crisis))),',') FROM (SELECT * FROM v_auditoria_destilado WHERE clave IN ('EVALUADO','CON_HALLAZGOS','MEDIO_O_MAS','ALTO_O_MAS','CRITICO','COMPUERTA_S10','NO_AUDITADO','EVIDENCIA_VENCIDA') ORDER BY orden)")" "EVALUADO:32:16,CON_HALLAZGOS:12:12,MEDIO_O_MAS:7:7,ALTO_O_MAS:1:1,CRITICO:1:1,COMPUERTA_S10:2:2,NO_AUDITADO:28:13,EVIDENCIA_VENCIDA:2:1"
check "v_auditoria_destilado: INGESTADO no tiene periodo (NULL) y su valor es la suma de contratos_observados" "$(ch "SELECT concat(toString(isNull(contratos_crisis)),' ',toString(valor_cop = (SELECT toInt64(sum(valor)) FROM contratos_observados FINAL))) FROM v_auditoria_destilado WHERE clave='INGESTADO'")" "1 1"
check "v_cobertura_regla: A27 coincide con v_tasa_regla; A26 PENDIENTE sale NULL (no 0); A14 cuenta lineas; A29 queda para la consulta 36" "$(ch "SELECT arrayStringConcat(groupArray(concat(regla,':',grano,':',ifNull(toString(hallazgos),'NULL'),':',ifNull(toString(evidencia_vencida),'NULL'))),',') FROM (SELECT * FROM v_cobertura_regla WHERE regla IN ('A14','A26','A27','A29') ORDER BY regla)")" "A14:LINEA_DE_COMPRA:2:NULL,A26:CONTRATO:NULL:NULL,A27:CONTRATO:2:1,A29:ENTIDAD:NULL:NULL"
check "v_cobertura_irregularidad: 25 tipos (6 COBERTURA, 16 PARCIAL, 3 SIN_COBERTURA), uno por codigo" "$(ch "SELECT concat(toString(count()),' ',toString(countIf(estado='COBERTURA')),' ',toString(countIf(estado='PARCIAL')),' ',toString(countIf(estado='SIN_COBERTURA')),' ',toString(uniqExact(codigo))) FROM v_cobertura_irregularidad")" "25 6 16 3 25"
check "v_cobertura_irregularidad: CAPACIDAD marca 4 contratos y 3 suman (el de k12 tiene la evidencia vencida; k17 es A32); CONTROL_FISCAL solo tiene A26 PENDIENTE: NULL, no 0" "$(ch "SELECT arrayStringConcat(groupArray(concat(codigo,':',ifNull(toString(contratos),'NULL'),':',ifNull(toString(con_puntos),'NULL'))),',') FROM (SELECT * FROM v_cobertura_irregularidad WHERE codigo IN ('CAPACIDAD','CONTROL_FISCAL') ORDER BY orden)")" "CAPACIDAD:4:3,CONTROL_FISCAL:NULL:NULL"
check "tipos_irregularidad es idempotente y todo tipo SIN_COBERTURA o PARCIAL dice por que" "$(ch "SELECT concat(toString(count()),' ',toString(countIf(estado != 'COBERTURA' AND length(motivo) < 20))) FROM tipos_irregularidad FINAL")" "25 0"
check "hallazgos_contrato es append-only: una segunda corrida agrega, no reemplaza" "$(ENV_FILE="${ENV_FILE:-$ROOT/.env}" "$ROOT/db/auditoria/correr.sh" "$T" aud-test-2 >/dev/null; ch "SELECT uniqExact(corrida_id) FROM hallazgos_contrato")" "2"
FNGRD_SIN_RED=1 "$ROOT/db/ingesta_fngrd.sh" "$T" >/dev/null; FNGRD_SIN_RED=1 "$ROOT/db/ingesta_fngrd.sh" "$T" >/dev/null   # idempotencia, sin red
check "22 FNGRD sismo: 7 FIC, todos CUADRAN con lo declarado, 343.513.641.306,50 en 19 actos, 1 en la subcuenta SISMO 2026, 0 contratos del SNGRD en SECOP" \
  "$(qs 22_fngrd_sismo "concat(toString(countIf(control = 'CUADRA')), ' ', toString(sumIf(transferido_cop, territorio_o_total = 'TOTAL')), ' ', toString(sumIf(actos, territorio_o_total = 'TOTAL')), ' ', toString(sumIf(actos_subcuenta_sismo, territorio_o_total = 'TOTAL')), ' ', toString(sumIf(contratos_sngrd_sismo_secop, territorio_o_total = 'TOTAL')))")" \
  "7 343513641306.5 19 1 0"
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('f1','860525148','FIDUCIARIA LA PREVISORA S.A.- FIDUPREVISORA S.A.','Distrito Capital de Bogota','Bogota','Activo','Otro','Regla aplicable','Contratación régimen especial','99999999','Kits de ayuda humanitaria por el sismo del 10 de agosto de 2026','2026-09-01',0,'900000099','Prov F',1000000)" >/dev/null
check "22 cuenta un contrato del SNGRD que nombra el sismo (el 0 de la base real no es un cero de construccion)" "$(qs 22_fngrd_sismo "toString(sumIf(contratos_sngrd_sismo_secop, territorio_o_total = 'TOTAL'))")" "1"
# Quindio: 3 procesos, dos comparten portafolio (no debe duplicar contratos), un contrato en 0 y otro con valor. Cali: solo precio base.
ch "INSERT INTO operadores_fngrd (fic,territorio,operador,id_proceso,id_portafolio,estado,precio_base) VALUES
  ('001001067628','Risaralda','SUPERGIROS','REQ-R','BDOS-R','Seleccionado',0),
  ('001001067594','Caldas','SUPERGIROS','REQ-C','BDOS-C','Seleccionado',0),
  ('001001067610','Valle del Cauca','SUPERGIROS','REQ-V','BDOS-V','Evaluación',0),
  ('001001067602','Quindío','SUPERGIROS','REQ-QA','BDOS-QA','Publicado',1282713003),
  ('001001067602','Quindío','SUPERGIROS','REQ-QB','BDOS-QB','Publicado',0),
  ('001001067602','Quindío','SUPERGIROS','REQ-QB2','BDOS-QB','Publicado',0),
  ('001001067586','Santiago de Cali','MOVII','REQ-K','BDOS-K','Publicado',1000)" async_insert=0 >/dev/null
ch "INSERT INTO contratos_observados (id_contrato,proceso_de_compra,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor,valor_pagado)
  VALUES ('op-r','BDOS-R','891480085','Gobernacion de Risaralda','Risaralda','Pereira','Activo','Otro','Urgencia manifiesta','84121700','Dispersion y pago del apoyo economico temporal del sismo','2026-09-20',0,'900084777','SUPERGIROS',0,0),
  ('op-c','BDOS-C','890801052','Gobernacion de Caldas','Caldas','Manizales','Activo','Otro','Urgencia manifiesta','84121700','Dispersion y pago del apoyo economico temporal del sismo','2026-10-08',0,'900084777','SUPERGIROS',5000000,1000000),
  ('op-qa','BDOS-QA','890001639','Gobernacion del Quindio','Quindío','Armenia','Activo','Otro','Urgencia manifiesta','84121700','Dispersion y pago del apoyo economico temporal del sismo','2026-10-01',0,'900084777','SUPERGIROS',0,0),
  ('op-qb','BDOS-QB','890001639','Gobernacion del Quindio','Quindío','Armenia','Activo','Otro','Urgencia manifiesta','84121700','Dispersion y pago del apoyo economico temporal del sismo','2026-11-20',0,'900084777','SUPERGIROS',2000000,0)" async_insert=0 >/dev/null
check "23 trazabilidad por FIC (regla en orden: CONTRATO, CONTRATO_SIN_VALOR, PROCESO_CON_PRECIO, PROCESO_SIN_PRECIO, SIN_PROCESO_HALLADO)" \
  "$(qs 23_fngrd_operadores "arrayStringConcat(arraySort(groupArray(concat(territorio_o_total, ':', trazabilidad))), ',')")" \
  "Caldas:CONTRATO,Cauca:SIN_PROCESO_HALLADO,Chocó:SIN_PROCESO_HALLADO,Quindío:CONTRATO,Risaralda:CONTRATO_SIN_VALOR,Santiago de Cali:PROCESO_CON_PRECIO,TOTAL:,Valle del Cauca:PROCESO_SIN_PRECIO"
check "23 Quindio: 3 procesos, 2 contratos (el portafolio compartido no duplica), 1 en 0, contratado 2 M, visible = precio base" \
  "$(qs 23_fngrd_operadores "anyIf(concat(toString(procesos),' ',toString(contratos),' ',toString(contratos_sin_valor),' ',toString(contratado_cop),' ',toString(visible_cop)), territorio_o_total = 'Quindío')")" \
  "3 2 1 2000000 1282713003"
check "23 TOTAL: contratado 7 M, pagado 1 M, precio base 1.282.714.003, sin valor en SECOP = transferido - suma por FIC de max(precio base, contratado)" \
  "$(qs 23_fngrd_operadores "toString(sumIf(contratado_cop, territorio_o_total='TOTAL')) || ' ' || toString(sumIf(pagado_secop_cop, territorio_o_total='TOTAL')) || ' ' || toString(sumIf(precio_base_cop, territorio_o_total='TOTAL')) || ' ' || toString(sumIf(sin_valor_en_secop_cop, territorio_o_total='TOTAL'))")" \
  "7000000 1000000 1282714003 342225927303.5"
check "v_contratos: rubro sugerido por UNSPSC (56 -> ALB, 80 -> OTRO)" "$(ch "SELECT arrayStringConcat(groupArray(rubro_sugerido),',') FROM (SELECT rubro_sugerido FROM v_contratos WHERE id_contrato IN ('k1','k4') ORDER BY id_contrato)")" "ALB,OTRO"

echo "== 9c. regimen especial del sismo fuera del SNGRD y procesos contra contratos (ADR 0016)"
ch "INSERT INTO contratos_observados (id_contrato,proceso_de_compra,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('r3','','890801052','GOBERNACION DE CALDAS','Caldas','Manizales','Activo','Otro','Regla aplicable','Contratación régimen especial','72141100','Remocion de escombros por el sismo','2026-09-01',0,'900000003','Prov 3',500000000),
  ('r4','','890801052','GOBERNACION DE CALDAS','Caldas','Manizales','Activo','Otro','Decreto 092 de 2017','Contratación régimen especial','93131600','Convenio con fundacion para damnificados del sismo','2026-09-01',0,'900000004','Fundacion 4',500000000),
  ('r5','','800231235','E.S.E HOSPITAL UNIVERSITARIO SAN JORGE DE PEREIRA','Risaralda','Pereira','Activo','Otro','Regla aplicable','Contratación régimen especial','85101500','Atencion de heridos del sismo','2026-09-01',0,'900000005','Prov 5',500000000),
  ('r6','CO1.BDOS.6','830054060','PATRIMONIO AUTONOMO FONDO MILAGRO','Distrito Capital de Bogota','Bogota','Activo','Otro','Regla aplicable','Contratación régimen especial','72141100','Convenio de vivienda','2026-11-25',0,'900000006','Prov 6',0),
  ('c-p3','CO1.BDOS.P3','900978341','FONDO NACIONAL DE GESTION DEL RIESGO DE DESASTRES','Distrito Capital de Bogota','Bogota','Activo','Otro','Regla aplicable','Contratación régimen especial','78101800','Transporte de ayudas','2026-09-05',0,'900000007','Prov 7',100)" >/dev/null
check "regimen: gobernacion del ambito con objeto del sismo = art. 66; con Decreto 092 (ESAL) y una ESE = regimen propio; Fondo Milagro (DL 1379) = regimen propio" "$(ch "SELECT arrayStringConcat(groupArray(regimen),',') FROM (SELECT regimen FROM v_contratos_std WHERE id_contrato IN ('r3','r4','r5','r6') ORDER BY id_contrato)")" "ESPECIAL_DESASTRE,ESPECIAL_PROPIO,ESPECIAL_PROPIO,ESPECIAL_PROPIO"
PRI="INSERT INTO procesos_observados (id_proceso,id_portafolio,referencia,nit_entidad,entidad,unidad_contratacion,descripcion,fecha_publicacion,precio_base,modalidad,justificacion,estado_procedimiento,url) VALUES"
ch "$PRI ('p1','CO1.BDOS.P1','R1','900978341','FNGRD','Unidad De Contratacion','Transferencia de recursos por parte del FNGRD al Fondo Nacional de Vivienda por el Frente Frio','2026-09-01',1000,'Contratación régimen especial','Regla aplicable','Publicado','u1'),
  ('p2','CO1.BDOS.P2','R2','900978341','FNGRD','Unidad De Contratacion','Suministro de kits por el sismo','2026-09-01',200,'Contratación régimen especial','Regla aplicable','Publicado','u2'),
  ('p3','CO1.BDOS.P3','R3','900978341','FNGRD','Unidad De Contratacion','Transporte de ayudas','2026-09-01',100,'Contratación régimen especial','Regla aplicable','Seleccionado','u3'),
  ('p4','CO1.BDOS.P4','R4','900978341','FNGRD','Unidad De Contratacion','Carrotanques','2024-03-01',50,'Contratación régimen especial','Regla aplicable','Publicado','u4'),
  ('p5','CO1.BDOS.P5','R5','860525148','FIDUPREVISORA','FOMAG','Servicios de salud del magisterio','2026-09-01',900,'Contratación régimen especial','Regla aplicable','Publicado','u5'),
  ('p6','CO1.BDOS.P6','R6','900978341','FNGRD','Unidad De Contratacion','Consulta de mercado','2026-09-01',0,'Solicitud de información a los Proveedores','','Publicado','u6'),
  ('p7','CO1.BDOS.P7','R7','900978341','FNGRD','Unidad De Contratacion','Obra cancelada','2026-09-01',70,'Contratación régimen especial','Regla aplicable','Cancelado','u7'),
  ('p8','CO1.BDOS.P8','R8','900978341','FNGRD','Unidad De Contratacion','Aunar esfuerzos con el municipio para la respuesta','2026-09-01',300,'Contratación régimen especial','Regla aplicable','Publicado','u8'),
  ('p9','CO1.BDOS.6','R9','830054060','PATRIMONIO AUTONOMO FONDO MILAGRO','Unidad de Contratacion Fondo Milagro','Demolicion de edificio','2026-09-01',40,'Contratación régimen especial','Regla aplicable','Seleccionado','u9')" async_insert=0 >/dev/null
check "v_procesos_std: clase y ambito (p1 transferencia, p2 compra, p5 FOMAG ajeno, p6 no contractual, p8 convenio, p9 ejecutora del sismo)" "$(ch "SELECT arrayStringConcat(groupArray(concat(id_proceso,':',ambito_proceso,':',clase_gasto,':',relacion_sismo)),',') FROM (SELECT * FROM v_procesos_std WHERE id_proceso IN ('p1','p2','p5','p6','p8','p9') ORDER BY id_proceso)")" "p1:SNGRD:TRANSFERENCIA:OTRA_EMERGENCIA,p2:SNGRD:COMPRA:SISMO,p5:AJENO:COMPRA:SIN_MENCION,p6:SNGRD:NO_CONTRACTUAL:SIN_MENCION,p8:SNGRD:CONVENIO:SIN_MENCION,p9:FONDO_SISMO:COMPRA:FONDO_SISMO"
check "v_procesos_std: cruce por id_portafolio (p3 y p9 con contrato; p7 cancelado no espera contrato)" "$(ch "SELECT arrayStringConcat(groupArray(concat(id_proceso,':',toString(contratos),':',toString(sin_contrato))),',') FROM (SELECT * FROM v_procesos_std WHERE id_proceso IN ('p2','p3','p7','p9') ORDER BY id_proceso)")" "p2:0:1,p3:1:0,p7:0:0,p9:1:0"
check "43 A23 por proceso: solo p2 y p8 (crisis, esperan contrato, vencidos, sin contrato); fuera la transferencia, FOMAG, la solicitud y el cancelado" "$(qs 43_procesos_sin_contrato "arrayStringConcat(arraySort(groupArray(id_proceso)),',')")" "p2,p8"
check "36 A29 FNGRD: 2 de 3 vencidos sin contrato (66,7 % > 50 %), linea base 1 de 1, transferencia aparte" "$(qs 36_publicidad_entidades "arrayStringConcat(groupArray(concat(nit_entidad,':',toString(vencidos),':',toString(n_sin_contrato),':',ifNull(toString(tasa_crisis),'-'),':',ifNull(toString(tasa_pre),'-'),':',toString(transferencias),':',toString(cumple))),',')")" "900978341:3:2:0.6667:1:1:0,830054060:1:0:0:-:0:1"
check "36 A29 dice razon para revisar y no usa la palabra irregular" "$(qs 36_publicidad_entidades "countIf(condicion LIKE 'Razon para revisar%' AND positionCaseInsensitive(condicion, 'irregular') = 0)")" "1"

echo "== 10. PARAMETROS.md <-> semilla de parametros (version 1, '*')"
MD=$(mktemp); SEED=$(mktemp)
if [[ -n "${PARAMETROS_MD:-}" ]]; then cp "$PARAMETROS_MD" "$MD"
else git -C "$ROOT" show origin/main:docs/PARAMETROS.md > "$MD" 2>/dev/null || cp "$ROOT/docs/PARAMETROS.md" "$MD"; fi
ch "SELECT clave, toString(valor_num), valor_txt FROM parametros WHERE emergencia_id='*' AND version=1 ORDER BY clave" > "$SEED"
out=$(python3 -I "$ROOT/db/test/parametros_md_vs_seed.py" "$MD" "$SEED" 2>&1); rc=$?
[[ $rc -ne 0 ]] && echo "$out" | sed 's/^/      /'
check "md = semilla (mismas claves y valores; texto de normalizacion en parametros_md_vs_seed.py)" "$rc" "0"
rm -f "$MD" "$SEED"

echo "== 11. parametros_vigentes: la emergencia gana sobre '*' y respeta a_fecha"
PI="INSERT INTO parametros (emergencia_id,clave,valor_num,version,vigente_desde,usuario,motivo) VALUES"
pv() { ch "SELECT concat(toString(valor_num),' ',origen,' v',toString(version)) FROM parametros_vigentes(emergencia_id='$1', a_fecha='$2') WHERE clave='umbral_alerta'"; }
ch "$PI ('prio','umbral_alerta',0.50,1,'2026-03-01 00:00:00','u','override de la emergencia')" async_insert=0 >/dev/null
check "con override vigente, la emergencia gana (0.5, origen emergencia)" "$(pv prio '2026-04-01 00:00:00')" "0.5 emergencia v1"
check "a_fecha anterior al override devuelve el global (0.8)" "$(pv prio '2026-02-01 00:00:00')" "0.8 global v1"
check "otra emergencia sigue en el global" "$(pv otra '2026-04-01 00:00:00')" "0.8 global v1"
ch "$PI ('prio','umbral_alerta',0.60,2,'2026-06-01 00:00:00','u','segunda version')" async_insert=0 >/dev/null
check "dentro del override gana la ultima version vigente a la fecha" "$(pv prio '2026-05-01 00:00:00') / $(pv prio '2026-07-01 00:00:00')" "0.5 emergencia v1 / 0.6 emergencia v2"
ch "$PI ('*','umbral_alerta',0.90,2,'2026-05-01 00:00:00','u','global posterior al override')" async_insert=0 >/dev/null
check "un global MAS NUEVO no tapa el override de la emergencia (el bug de C1-C4)" "$(pv prio '2026-05-15 00:00:00') / $(pv otra '2026-05-15 00:00:00')" "0.5 emergencia v1 / 0.9 global v2"
check "una version con vigente_desde futuro no se ve antes de su fecha" "$(pv otra '2026-04-30 00:00:00')" "0.8 global v1"
check "solo claves de la emergencia + globales: 334 claves" "$(ch "SELECT count() FROM parametros_vigentes(emergencia_id='prio', a_fecha=now64(3))")" "334"
ch "$PI ('observacion','oc_fracc_min_contratos',4,2,'2026-01-01 00:00:00','u','override: C1 ahora exige 4 contratos')" async_insert=0 >/dev/null
check "C1 respeta el override de la emergencia 'observacion' (k3 ya no completa 4 contratos)" "$(ag C1)" ""

echo "== 12. roles_asignados / roles_vigentes y alertas P1, R1"
RI="INSERT INTO roles_asignados (usuario_id,nombre,emergencia_id,rol,accion,vigente_desde,otorgado_por,motivo,pin_hash) VALUES"
check "semilla: 10 usuarios, uno por rol y 2 COORDINADOR + 2 APROBADOR + 2 REVISOR_COMPRAS" "$(ch "SELECT arrayStringConcat(arraySort(groupArray(concat(toString(rol),'=',toString(n)))),',') FROM (SELECT rol, count() AS n FROM roles_vigentes(a_fecha=now64(3)) GROUP BY rol)")" "APROBADOR=2,COMUNICACIONES=1,COORDINADOR=2,PAGADOR=1,RECEPTOR=1,REVISOR_COMPRAS=2,SUPERVISOR=1"
check "el enum no incluye AUDITOR (la lectura es publica)" "$(ch "SELECT countIf(toString(rol)='AUDITOR') FROM roles_asignados")" "0"
check "pin_hash tiene el formato scrypt\$N\$r\$p\$salt\$hash" "$(ch "SELECT countIf(NOT match(pin_hash, '^scrypt\\\\\$16384\\\\\$8\\\\\$1\\\\\$[0-9a-f]{32}\\\\\$[0-9a-f]{64}\$')) FROM roles_vigentes(a_fecha=now64(3))")" "0"
H=$(ch "SELECT pin_hash FROM roles_vigentes(a_fecha=now64(3)) WHERE usuario_id='coord1'")
check "el PIN de demo 1234 verifica contra el hash de coord1 (node scryptSync)" "$(node -e '
const c=require("crypto");const [,N,r,p,salt,hash]=process.argv[1].split("$");
const h=c.scryptSync("1234",Buffer.from(salt,"hex"),32,{N:+N,r:+r,p:+p});
console.log(c.timingSafeEqual(h,Buffer.from(hash,"hex"))?"ok":"mal")' "$H")" "ok"
ch "$RI ('aprob2','Pedro Aprobador','*','APROBADOR','REVOCA','2026-06-01 00:00:00','coord1','salida del equipo',''),
  ('aprob2','Pedro Aprobador','*','APROBADOR','OTORGA','2026-08-01 00:00:00','coord1','reincorporado','$H'),
  ('ana','Ana Local','sismo-2026','PAGADOR','OTORGA','2026-03-01 00:00:00','coord1','solo esta emergencia','$H'),
  ('ana','Ana Local','sismo-2026','PAGADOR','REVOCA','2026-03-01 00:00:00','coord1','mismo instante: gana la revocacion','')" async_insert=0 >/dev/null
rv() { ch "SELECT count() FROM roles_vigentes(a_fecha='$2') WHERE usuario_id='$1'"; }
check "REVOCA quita el rol a partir de su fecha; antes seguia vigente" "$(rv aprob2 '2026-05-01 00:00:00') / $(rv aprob2 '2026-07-01 00:00:00')" "1 / 0"
check "una nueva OTORGA posterior lo restablece" "$(rv aprob2 '2026-09-01 00:00:00')" "1"
check "OTORGA y REVOCA en el mismo instante: gana REVOCA (lado seguro)" "$(rv ana '2026-04-01 00:00:00')" "0"
check "roles_asignados es append-only: las filas de la semilla siguen ahi" "$(ch "SELECT count() FROM roles_asignados WHERE usuario_id='aprob2'")" "3"
ch "INSERT INTO alertas (id,emergencia_id,regla,nivel,entidad_tipo,entidad_id,detalle,version,ts) VALUES
  ('p1-1','prio','P1','BLOQUEA','PARAMETRO','umbral_alerta','cambio de parametro rechazado: falta segunda firma',1,now64(3)),
  ('r1-1','prio','R1','BLOQUEA','USUARIO','aprob2','rechazado por separacion de funciones: quien solicita no aprueba',1,now64(3))" async_insert=0 >/dev/null
check "alertas acepta las reglas P1 y R1" "$(ch "SELECT arrayStringConcat(arraySort(groupArray(regla)),',') FROM alertas FINAL WHERE emergencia_id='prio'")" "P1,R1"

echo "== 13. pildoras (append-only, estado vigente) y migracion del enum de roles"
check "el enum de roles incluye COMUNICACIONES (ALTER idempotente)" "$(ch "SELECT toInt8(CAST('COMUNICACIONES' AS Enum8('COORDINADOR' = 1, 'APROBADOR' = 2, 'REVISOR_COMPRAS' = 3, 'RECEPTOR' = 4, 'PAGADOR' = 5, 'SUPERVISOR' = 6, 'COMUNICACIONES' = 7))) * (SELECT count() FROM system.columns WHERE database='$T' AND table='roles_asignados' AND name='rol' AND position(type, 'COMUNICACIONES') > 0)")" "7"
PI2="INSERT INTO pildoras (id,emergencia_id,estado,ts,usuario,motivo,origen,evento_id,generada_por,titular,modelo,mp4) VALUES"
ch "$PI2 ('pl-1','prio','BORRADOR','2026-08-12 10:00:00','coord1','','EVENTO','ev-1','coord1','Una factura repetida fue detenida','claude-sonnet-5-5','/pildoras/pl-1.mp4'),
  ('pl-1','prio','APROBADA','2026-08-12 10:05:00','comunica1','','EVENTO','ev-1','coord1','Una factura repetida fue detenida','claude-sonnet-5-5','/pildoras/pl-1.mp4'),
  ('pl-2','prio','BORRADOR','2026-08-12 10:00:00','sistema','','RESUMEN','','sistema','Resumen del dia','claude-sonnet-5-5',''),
  ('pl-2','prio','RECHAZADA','2026-08-12 10:01:00','comunica1','el titular no se entiende','RESUMEN','','sistema','Resumen del dia','claude-sonnet-5-5','')" async_insert=0 >/dev/null
check "pildoras_vigentes: ultimo estado por pildora" "$(ch "SELECT arrayStringConcat(groupArray(concat(id,':',toString(estado),':',usuario)),',') FROM (SELECT id, estado, usuario FROM pildoras_vigentes WHERE emergencia_id='prio' ORDER BY id)")" "pl-1:APROBADA:comunica1,pl-2:RECHAZADA:comunica1"
check "pildoras es append-only: los BORRADOR siguen ahi" "$(ch "SELECT count() FROM pildoras WHERE emergencia_id='prio'")" "4"
check "RECHAZADA sin motivo rechazado" "$(rej "INSERT INTO pildoras (id,emergencia_id,estado,usuario,origen,generada_por) VALUES ('pl-3','prio','RECHAZADA','comunica1','EVENTO','coord1')" c_pildora_rechazo_motivo)" "1"

echo "== 14. pqr a la Contraloria (append-only, estado vigente, constraints; ADR 0012)"
PQ="INSERT INTO pqr (id,emergencia_id,estado,ts,usuario,motivo,origen,origen_id,regla,nivel,causantes,eventos_ids,preparada_por,firmada_por,firmada_ts,radicado,radicado_fecha,destinatario,canal,asunto,texto) VALUES"
ch "$PQ ('pq-1','prio','BORRADOR','2026-08-12 10:00:00','coord1','','ALERTA','al-1','SOBREPRECIO','BLOQUEA',['compras1'],['ev-1'],'coord1','',NULL,'',NULL,'CGR','https://x','a','t'),
  ('pq-1','prio','FIRMADA','2026-08-12 10:05:00','super1','','ALERTA','al-1','SOBREPRECIO','BLOQUEA',['compras1'],['ev-1'],'coord1','super1','2026-08-12 10:05:00','',NULL,'CGR','https://x','a','t'),
  ('pq-1','prio','RADICADA','2026-08-13 09:00:00','super1','','ALERTA','al-1','SOBREPRECIO','BLOQUEA',['compras1'],['ev-1'],'coord1','super1','2026-08-12 10:05:00','2026ER0001','2026-08-13','CGR','https://x','a','t'),
  ('pq-2','prio','BORRADOR','2026-08-12 10:00:00','coord1','','RECHAZO','ev-2','D1','BLOQUEA',['compras1'],['ev-2'],'coord1','',NULL,'',NULL,'CGR','https://x','a','t'),
  ('pq-2','prio','DESCARTADA','2026-08-12 11:00:00','super1','el rechazo ya fue corregido','RECHAZO','ev-2','D1','BLOQUEA',['compras1'],['ev-2'],'coord1','',NULL,'',NULL,'CGR','https://x','a','t')" async_insert=0 >/dev/null
check "pqr_vigentes: ultimo estado, radicado y quien preparo" "$(ch "SELECT arrayStringConcat(groupArray(concat(id,':',toString(estado),':',radicado,':',preparada_por)),',') FROM (SELECT id, estado, radicado, preparada_por FROM pqr_vigentes WHERE emergencia_id='prio' ORDER BY id)")" "pq-1:RADICADA:2026ER0001:coord1,pq-2:DESCARTADA::coord1"
check "pqr es append-only: las 5 filas siguen ahi" "$(ch "SELECT count() FROM pqr WHERE emergencia_id='prio'")" "5"
check "DESCARTADA sin justificacion rechazada" "$(rej "INSERT INTO pqr (id,emergencia_id,estado,usuario,origen,origen_id,regla,nivel,preparada_por,destinatario,canal,asunto,texto) VALUES ('pq-3','prio','DESCARTADA','super1','ALERTA','x','D1','BLOQUEA','coord1','CGR','u','a','t')" c_pqr_descarte_motivo)" "1"
check "RADICADA sin numero de radicado rechazada" "$(rej "INSERT INTO pqr (id,emergencia_id,estado,usuario,origen,origen_id,regla,nivel,preparada_por,firmada_por,firmada_ts,destinatario,canal,asunto,texto) VALUES ('pq-4','prio','RADICADA','super1','ALERTA','x','D1','BLOQUEA','coord1','super1','2026-08-12 10:00:00','CGR','u','a','t')" c_pqr_radicado)" "1"
check "FIRMADA sin firmante rechazada" "$(rej "INSERT INTO pqr (id,emergencia_id,estado,usuario,origen,origen_id,regla,nivel,preparada_por,destinatario,canal,asunto,texto) VALUES ('pq-5','prio','FIRMADA','super1','ALERTA','x','D1','BLOQUEA','coord1','CGR','u','a','t')" c_pqr_firma)" "1"
check "parametros de la PQR sembrados (texto)" "$(ch "SELECT arrayStringConcat(groupArray(concat(clave,'=',valor_txt)),' ') FROM (SELECT clave, valor_txt FROM parametros_vigentes(emergencia_id='prio', a_fecha=now64(3)) WHERE clave IN ('pqr_nivel_minimo','pqr_reglas_excluidas') ORDER BY clave)")" "pqr_nivel_minimo=BLOQUEA pqr_reglas_excluidas=R1,P1"

echo "== 15. ciclo de auditoria: bitacora append-only y delta entre corridas (ADR 0022)"
check "ciclo_corridas: un ERROR sin error rechazado" "$(rej "INSERT INTO ciclo_corridas (ciclo_id,orden,paso,estado,inicio) VALUES ('c-x',1,'tvec','ERROR',now64(3))" c_ciclo_error_explicado)" "1"
check "ciclo_corridas: un OMITIDO sin motivo rechazado" "$(rej "INSERT INTO ciclo_corridas (ciclo_id,orden,paso,estado,inicio) VALUES ('c-x',1,'tvec','OMITIDO',now64(3))" c_ciclo_omitido_explicado)" "1"
# Ciclo real contra la base de prueba: schema inexistente (falla), agentes C1-C5 (sigue igual) y reputacion (sin script: omitido).
CICLO_SCHEMA=/no/existe.sql CICLO_PASOS=schema,agentes,reputacion CICLO_CROMA_PRESUPUESTO=0 ENV_FILE="${ENV_FILE:-$ROOT/.env}" "$ROOT/db/ciclo.sh" "$T" >/dev/null 2>&1; rc=$?
check "ciclo: un paso que falla no detiene a los independientes y el ciclo sale con 1" "$rc $(ch "SELECT arrayStringConcat(groupArray(concat(paso,':',toString(estado))),',') FROM (SELECT paso, estado FROM v_ciclo_pasos ORDER BY orden)")" "1 schema:ERROR,agentes:OK,reputacion:OMITIDO"
check "ciclo_corridas es append-only: INICIADO + cierre por paso corrido, una fila por omitido" "$(ch "SELECT arrayStringConcat(groupArray(concat(paso,':',toString(estado))),',') FROM (SELECT paso, estado FROM ciclo_corridas WHERE ciclo_id != 'c-x' ORDER BY orden, ts)")" "schema:INICIADO,schema:ERROR,agentes:INICIADO,agentes:OK,reputacion:OMITIDO"
check "ciclo: el error del paso queda explicado" "$(ch "SELECT countIf(error LIKE '%no existe el schema%') FROM v_ciclo_pasos WHERE paso = 'schema'")" "1"
# Dos corridas sinteticas (despues de todas las de arriba): k7 MEDIO -> CRITICO, k8 CRITICO -> sin hallazgos, k10 y k11
# entran a MEDIO o mas (k11 es persona natural: su NIT no sale), k9 no cambia, y el NIT 900777444 se verifica con Croma entre las dos.
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('k11','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141104','Obra por el sismo','2026-09-29',1,'PN-0123456789abcdef','Persona natural',100000000)" >/dev/null
# Ley 1581 (ADR 0024): k12 es una persona natural que SECOP marca como juridica (cedula como NIT, nombre sin sufijo de
# sociedad); k13 es un consorcio con un NIT de relleno de 9 ceros: es empresa. Nombres ficticios.
ch "INSERT INTO contratos_observados (id_contrato,nit_entidad,entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion,modalidad,unspsc,objeto,fecha_firma,persona_natural,proveedor_id,proveedor,valor)
  VALUES ('k12','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141105','Obra por el sismo','2026-09-30',0,'88229077','Pedro Ejemplo Prueba',50000000),
  ('k13','E9','Ent 9','Choco','Quibdo','Activo','Obra','Urgencia manifiesta','Contratación directa','72141106','Obra por el sismo','2026-09-30',0,'000000000','CONSORCIO EJEMPLO S.A.S.',50000000)" >/dev/null
ch "INSERT INTO auditoria_corridas (corrida_id,ts,contratos,hallazgos,version_parametros) VALUES ('aud-d1','2030-01-01 00:00:00',0,3,'t'),('aud-d2','2030-01-02 00:00:00',0,6,'t')" >/dev/null
HC="INSERT INTO hallazgos_contrato (corrida_id,ts,id_contrato,regla,tipo_regla,aplicacion,regimen,condicion,valor_observado,umbral,unidad,severidad,puntos,puntos_ordinario,fuente,version_parametros) VALUES"
ch "$HC ('aud-d1','2030-01-01 00:00:00','k7','A1','PROCEDIMIENTO_LEY80','APLICA','ORDINARIO','c',0,0,'','ALTA',20,20,'t','t'),
  ('aud-d1','2030-01-01 00:00:00','k8','A11','CONTRATISTA','APLICA','ORDINARIO','c',0,0,'','CRITICA',60,60,'t','t'),
  ('aud-d1','2030-01-01 00:00:00','k9','A12','CONTRATISTA','CONDICIONADA','ORDINARIO','c',0,0,'','MEDIA',10,10,'t','t'),
  ('aud-d2','2030-01-02 00:00:00','k7','A1','PROCEDIMIENTO_LEY80','APLICA','ORDINARIO','c',0,0,'','ALTA',20,20,'t','t'),
  ('aud-d2','2030-01-02 00:00:00','k7','A27','CONTRATISTA','APLICA','ORDINARIO','c',0,0,'','ALTA',40,40,'t','t'),
  ('aud-d2','2030-01-02 00:00:00','k9','A12','CONTRATISTA','CONDICIONADA','ORDINARIO','c',0,0,'','MEDIA',10,10,'t','t'),
  ('aud-d2','2030-01-02 00:00:00','k10','A15','CONTRATISTA','APLICA','ORDINARIO','c',0,0,'','MEDIA',15,15,'t','t'),
  ('aud-d2','2030-01-02 00:00:00','k10','A21','CONTRATISTA','APLICA','ORDINARIO','c',0,0,'','ALTA',30,30,'t','t'),
  ('aud-d2','2030-01-02 00:00:00','k11','A6','PRINCIPIO','CONDICIONADA','ORDINARIO','c',0,0,'','BAJA',25,25,'t','t'),
  ('aud-d2','2030-01-02 00:00:00','k12','A15','CONTRATISTA','APLICA','ORDINARIO','El proveedor 88229077 recibio \$1; Proveedor 88229077: x',0,0,'','MEDIA',0,0,'t','t')" >/dev/null
ch "INSERT INTO proveedor_senales (emergencia_id,nit,evaluacion_id,codigo,disparada,puntos,fuente,detalle,valor,ts) VALUES ('auditoria','900777444','ev-d','S3',0,0,'SECOP','x','','2030-01-01 12:00:00'),
  ('auditoria','88229077','ev-d','S3',0,0,'SECOP','x','','2030-01-01 12:00:00')" >/dev/null
check "v_auditoria_delta: cambios de nivel, entradas y salidas de MEDIO o mas, hallazgos nuevos y desaparecidos, contratista verificado" \
  "$(ch "SELECT arrayStringConcat(arraySort(groupArray(concat(tipo,':',if(tipo='CONTRATISTA_AUDITADO', nit_proveedor, concat(id_contrato, regla)),':',toString(critico_nuevo)))),',') FROM v_auditoria_delta")" \
  "CAMBIO_NIVEL:k7:1,CONTRATISTA_AUDITADO:900777444:0,CONTRATISTA_AUDITADO::0,ENTRA_MEDIO_O_MAS:k10:0,ENTRA_MEDIO_O_MAS:k11:0,HALLAZGO_DESAPARECIDO:k8A11:0,HALLAZGO_NUEVO:k10A15:0,HALLAZGO_NUEVO:k10A21:0,HALLAZGO_NUEVO:k11A6:0,HALLAZGO_NUEVO:k12A15:0,HALLAZGO_NUEVO:k7A27:0,SALE_MEDIO_O_MAS:k8:0"
check "v_auditoria_delta: k7 MEDIO (20) -> CRITICO (60) con los cortes vigentes; compara aud-d1 con aud-d2" "$(ch "SELECT concat(corrida_anterior,'>',corrida_actual,' ',nivel_anterior,'(',toString(score_anterior),')>',nivel_actual,'(',toString(score_actual),')') FROM v_auditoria_delta WHERE id_contrato='k7' AND tipo='CAMBIO_NIVEL'")" "aud-d1>aud-d2 MEDIO(20)>CRITICO(60)"
check "v_auditoria_delta sin PII: la persona natural sale sin NIT; la juridica con el suyo" "$(ch "SELECT arrayStringConcat(groupArray(concat(id_contrato,'=',nit_proveedor)),',') FROM (SELECT id_contrato, nit_proveedor FROM v_auditoria_delta WHERE tipo='ENTRA_MEDIO_O_MAS' ORDER BY id_contrato)")" "k10=9007773337,k11="
check "44 resumen del delta: entran, salen, cambios, CRITICO nuevos, hallazgos nuevos, desaparecidos, contratistas" "$(qs 44_auditoria_delta_resumen "concat(corrida_anterior,'>',corrida_actual,' ',toString(entran_medio_o_mas),' ',toString(salen_medio_o_mas),' ',toString(cambios_nivel),' ',toString(criticos_nuevos),' ',toString(hallazgos_nuevos),' ',toString(hallazgos_desaparecidos),' ',toString(contratistas_auditados))")" "aud-d1>aud-d2 2 1 4 1 5 1 2"
echo "== Ley 1581: persona natural efectiva (ADR 0024)"
check "persona_natural_efectiva: NIT de empresa 0, PN de SECOP 1, cedula como NIT sin sufijo 1, consorcio con NIT de relleno 0" "$(ch "SELECT arrayStringConcat(groupArray(concat(id_contrato,':',toString(persona_natural_efectiva))),',') FROM (SELECT * FROM v_contratos_std WHERE id_contrato IN ('k10','k11','k12','k13') ORDER BY id_contrato)")" "k10:0,k11:1,k12:1,k13:0"
check "v_score_contrato: k12 sin NIT ni nombre y sin su cedula en la condicion; k13 (consorcio) con NIT y razon social" "$(ch "SELECT arrayStringConcat(groupArray(concat(id_contrato,'|',nit_proveedor,'|',proveedor,'|',arrayStringConcat(arrayMap(x -> x.condicion, desglose),';'))),' / ') FROM (SELECT * FROM v_score_contrato WHERE id_contrato IN ('k12','k13') ORDER BY id_contrato)")" "k12||Persona natural|El contratista recibio \$1; El contratista: x / k13|000000000|CONSORCIO EJEMPLO S.A.S.|"
check "v_auditoria_delta: el contratista 88229077 verificado con Croma y el hallazgo de k12 salen sin cedula ni nombre" "$(ch "SELECT arrayStringConcat(groupArray(concat(tipo,'|',nit_proveedor,'|',proveedor,'|',condicion)),' / ') FROM (SELECT * FROM v_auditoria_delta WHERE (tipo = 'CONTRATISTA_AUDITADO' AND nit_proveedor != '900777444') OR id_contrato = 'k12' ORDER BY tipo)")" "CONTRATISTA_AUDITADO||Persona natural| / HALLAZGO_NUEVO||Persona natural|El contratista recibio \$1; El contratista: x"
# Barrido independiente de la definicion: ninguna fila publica trae un NIT con forma de cedula junto a un nombre sin sufijo
# de sociedad, ni una persona natural con la palabra «proveedor» seguida de un documento en el texto del hallazgo.
L1581_NIT="match(nit_proveedor, '^[0-9]{6,10}\$') AND NOT match(nit_proveedor, '^[89][0-9]{8,9}\$') AND NOT match(lower(proveedor), 's\\\\.?a\\\\.?s|ltda|s\\\\.a\\\\.|consorcio|uni[oó]n temporal|fundaci|corporaci|asociaci|cooperativ|e\\\\.s\\\\.[ep]|\\\\bcorp\\\\b|\\\\binc\\\\b')"
L1581_TXT="'proveedor [0-9]{6,10}\\\\b'"
# Compuerta en vivo: la misma pn_efectiva sobre la tabla proveedores (v_proveedores_publico) y la lista de documentos que se
# ocultan en los textos (v_pn_efectiva_documentos). Una persona natural con su cedula y una SAS en la misma emergencia.
ch "INSERT INTO proveedores (emergencia_id,nit,razon_social,fecha_inscripcion,estado,version) VALUES ('em-pn','88229077','Pedro Ejemplo Prueba','2030-01-01','VALIDADO',1),('em-pn','900777444','Prov Ejemplo SAS','2030-01-01','VALIDADO',1)" >/dev/null
check "v_proveedores_publico: la persona natural sin NIT ni nombre; la SAS con los suyos" "$(ch "SELECT arrayStringConcat(groupArray(concat(nit_interno,'>',nit,'|',razon_social)),',') FROM (SELECT * FROM v_proveedores_publico WHERE emergencia_id = 'em-pn' ORDER BY nit_interno)")" "88229077>|Persona natural,900777444>900777444|Prov Ejemplo SAS"
check "v_pn_efectiva_documentos: la cedula y su nombre, no el NIT de la SAS" "$(ch "SELECT arrayStringConcat(groupArray(concat(documento,'|',nombre)),',') FROM (SELECT * FROM v_pn_efectiva_documentos ORDER BY documento)")" "88229077|Pedro Ejemplo Prueba"
check "Ley 1581: 0 filas publicas con cedula y nombre de persona natural (v_score_contrato, desglose, v_auditoria_delta)" "$(ch "SELECT (SELECT countIf($L1581_NIT OR (persona_natural_efectiva = 1 AND (nit_proveedor != '' OR proveedor != 'Persona natural' OR arrayExists(x -> match(lower(x.condicion), $L1581_TXT), desglose)))) FROM v_score_contrato) + (SELECT countIf($L1581_NIT OR (proveedor = 'Persona natural' AND (nit_proveedor != '' OR match(lower(condicion), $L1581_TXT)))) FROM v_auditoria_delta)")" "0"

echo "== Valores con decimales de SECOP (ADR 0030)"
# La expresion de las ingestas (db/ingesta_secop.sh, ingesta_procesos_secop.sh, ingesta_fngrd.sh) sobre textos como los publica SECOP.
check "ADR 0030: '2997526019.11' se lee como 2997526019, '0.4' como 0, '-12.5' como -13, '' y 'No Definido' como 0, un entero queda igual" \
  "$(ch "SELECT arrayStringConcat(arrayMap(x -> toString(toInt64(round(toDecimal128OrZero(x, 4)))), ['2997526019.11','0.4','-12.5','','No Definido','1500000']), ',')")" "2997526019,0,-13,0,0,1500000"
check "ADR 0030: ninguna ingesta lee un valor en pesos con toInt64OrZero" "$(grep -hE 'toInt64OrZero\((valor|precio)' "$ROOT"/db/ingesta_*.sh "$ROOT"/db/ingesta/*.sql | wc -l | tr -d ' ')" "0"
# Contra SECOP: los dos consorcios Unidos UM (valor con decimales) y un contrato que vale $0 de verdad. Corre el control de la ingesta.
ING=$(ENV_FILE="${ENV_FILE:-$ROOT/.env}" SECOP_SOLO_IDS='CO1.PCCNTR.9949163,CO1.PCCNTR.10107110,CO1.PCCNTR.9964246' "$ROOT/db/ingesta_secop.sh" "$T" 2>&1)
check "ADR 0030: ningun contrato con valor crudo >= \$1 queda guardado como 0 (control de la ingesta)" "$(grep -c '^OK: 2 contratos con valor crudo >= \$1, 0 guardados como 0$' <<< "$ING")" "1"
check "ADR 0030: los consorcios con decimales se guardan con su valor (9.067 M y 2.998 M) y el contrato que vale 0 sigue en 0" \
  "$(ch "SELECT arrayStringConcat(groupArray(concat(id_contrato,'=',toString(valor))),',') FROM (SELECT id_contrato, valor FROM contratos_observados FINAL WHERE id_contrato IN ('CO1.PCCNTR.9949163','CO1.PCCNTR.10107110','CO1.PCCNTR.9964246') ORDER BY id_contrato)")" \
  "CO1.PCCNTR.10107110=2997526019,CO1.PCCNTR.9949163=9067448840,CO1.PCCNTR.9964246=0"

echo "== resultado: $((n-fail))/$n"
exit $fail
