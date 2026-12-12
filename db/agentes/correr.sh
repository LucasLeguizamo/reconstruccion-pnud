#!/usr/bin/env bash
# Corre los agentes de control de observacion (db/agentes/C*.sql) y guarda sus alertas en `alertas`.
# Idempotente: id = regla:contrato, version = hora de la corrida (ReplacingMergeTree deja la ultima).
# Una alerta abierta que la corrida ya no produce pasa a RESUELTA (resuelta_por = agente), sin UPDATE.
# Uso: db/agentes/correr.sh [base]   (por defecto pnud). Correr despues de db/ingesta_secop.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB="${1:-pnud}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
ch() { curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB&async_insert=0" --data-binary "$1"; }
V=$(date +%s%3N 2>/dev/null | grep -E '^[0-9]+$' || python3 -c 'import time;print(int(time.time()*1000))')
for f in "$ROOT"/db/agentes/C*.sql; do
  r=$(basename "$f" | cut -d_ -f1)
  ch "INSERT INTO alertas (id, emergencia_id, regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia, version, ts)
      SELECT concat(regla, ':', entidad_id), 'observacion', regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia, $V, now64(3)
      FROM ($(cat "$f")) AS a"
  ch "INSERT INTO alertas (id, emergencia_id, regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia, estado, resuelta_por, version, ts)
      SELECT id, emergencia_id, regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia, 'RESUELTA', 'agente', $V, now64(3)
      FROM alertas FINAL WHERE emergencia_id = 'observacion' AND regla = '$r' AND estado = 'ABIERTA' AND version < $V"
  echo "$r: $(ch "SELECT count() FROM alertas FINAL WHERE emergencia_id = 'observacion' AND regla = '$r' AND estado = 'ABIERTA'") alertas abiertas"
done
