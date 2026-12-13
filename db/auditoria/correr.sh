#!/usr/bin/env bash
# Corrida completa de la auditoria de contratos (ADR 0010, PARAMETROS §21): evalua TODOS los contratos de
# contratos_observados con db/queries/30_auditoria_reglas.sql y guarda una fila por contrato x regla incumplida en
# hallazgos_contrato, mas la ficha de la corrida en auditoria_corridas. Append-only: cada corrida agrega filas con su
# corrida_id y nunca borra ni actualiza; v_score_contrato lee la ultima. Reintentar la misma corrida no duplica
# (insert_deduplication_token = <corrida_id>-<sentencia>). Las reglas A11, A12, A15-A17 usan lo que dejo web/scripts/auditoria.ts;
# A15 y A22 de los proveedores sin perfil de Croma, proveedor_historial (db/ingesta_historial_proveedor.sh). A14 (precio unitario
# contra el AMP de CCE, db/queries/41) va a hallazgos_precio con el mismo corrida_id: su grano es la linea de compra (ADR 0015).
# El SQL esta en db/auditoria/corrida.sql, el mismo que corre el cron de Vercel (ADR 0032).
# Uso: db/auditoria/correr.sh [base] [corrida_id]   (por defecto pnud y aud-<epoch ms>)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${1:-pnud}"
C="${2:-aud-$(python3 -c 'import time;print(int(time.time()*1000))')}"
[[ "$C" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "corrida_id invalido: $C" >&2; exit 2; }
SQL_DEDUP="$C" "$ROOT/db/sql.sh" "$DB" "$ROOT/db/auditoria/corrida.sql" corrida="$C"
