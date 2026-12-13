#!/usr/bin/env bash
# Corre los agentes de control de observacion (db/agentes/C*.sql) y guarda sus alertas en `alertas` con la plantilla
# db/agentes/alertas.sql, la misma que corre el cron de Vercel (ADR 0032).
# Idempotente: id = regla:contrato, version = hora de la corrida (ReplacingMergeTree deja la ultima).
# Una alerta abierta que la corrida ya no produce pasa a RESUELTA (resuelta_por = agente), sin UPDATE.
# Uso: db/agentes/correr.sh [base]   (por defecto pnud). Correr despues de db/ingesta_secop.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${1:-pnud}"
V=$(python3 -c 'import time;print(int(time.time()*1000))')
for f in "$ROOT"/db/agentes/C*.sql; do
  SQL_CONSULTA="$f" "$ROOT/db/sql.sh" "$DB" "$ROOT/db/agentes/alertas.sql" regla="$(basename "$f" | cut -d_ -f1)" v="$V"
done
