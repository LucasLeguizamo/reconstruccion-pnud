#!/usr/bin/env bash
# Ejecuta una consulta de db/queries con parametros. Uso: db/query.sh <base> <archivo.sql> [clave=valor ...]
# Ejemplo: db/query.sh pnud db/queries/01_cuadre_actual.sql emergencia_id=sismo-2026
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="$1"; FILE="$2"; shift 2
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
args=(); for kv in "$@"; do args+=(--data-urlencode "param_${kv%%=*}=${kv#*=}"); done
curl -sS --fail-with-body --max-time 120 \
  --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  -G "$CLICKHOUSE_URL/" --data-urlencode "database=$DB" ${args[@]+"${args[@]}"} \
  --data-urlencode "query@$FILE" --data-urlencode "default_format=${FORMAT:-PrettyCompactMonoBlock}"
