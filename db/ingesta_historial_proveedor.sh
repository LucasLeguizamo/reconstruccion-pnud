#!/usr/bin/env bash
# Experiencia previa de los contratistas (A15 y A22, ADR 0015) con datos abiertos, 0 creditos de Croma: para cada NIT de
# los contratos de la crisis lee de SECOP Integrado (datos.gov.co rpmr-utcd, SECOP I y SECOP II) los contratos firmados
# ANTES de hist_crisis_desde y deja una fila por NIT en proveedor_historial. Las variantes del NIT (digito de verificacion de
# la DIAN, guion, puntos), el descarte de valores absurdos y de estados sin experiencia estan en db/ingesta/historial_*.sql,
# el mismo SQL que corre el cron de Vercel (ADR 0032): ClickHouse lee la URL directo.
#   1. historial_nits.sql: los NIT, en lotes de HIST_LOTE (40);
#   2. historial_lote.sql: por lote, los contratos previos agregados por NIT;
#   3. historial_cierre.sql: los consultados sin contratos previos quedan con n_previos = 0.
# Idempotente: ReplacingMergeTree(version) por (nit, corte); reingestar reemplaza la lectura anterior.
# Con HIST_SOLO_NUEVOS=1 solo consulta los NIT que todavia no tienen fila para el corte (db/ciclo.sh, ADR 0022).
# Uso: db/ingesta_historial_proveedor.sh [base]   (aplicar antes db/schema.sql)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
V=$(python3 -c 'import time;print(int(time.time()*1000))')
LOTES=$("$ROOT/db/sql.sh" "$DB" "$ROOT/db/ingesta/historial_nits.sql" solo_nuevos="${HIST_SOLO_NUEVOS:-0}" lote="${HIST_LOTE:-40}")
[[ -n "$LOTES" ]] || { echo "OK: ningun NIT nuevo de la crisis sin historial"; exit 0; }
TODOS=""
while IFS= read -r L; do
  "$ROOT/db/sql.sh" "$DB" "$ROOT/db/ingesta/historial_lote.sql" nits="$L" version="$V"
  TODOS="${TODOS:+$TODOS,}${L:1:${#L}-2}"
done <<< "$LOTES"
"$ROOT/db/sql.sh" "$DB" "$ROOT/db/ingesta/historial_cierre.sql" nits="[$TODOS]" version="$V"
