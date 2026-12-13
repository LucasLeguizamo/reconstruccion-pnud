#!/usr/bin/env bash
# Aplica db/schema.sql (o el archivo dado) a una base de ClickHouse Cloud.
# Uso: db/apply.sh [base] [archivo.sql]   (por defecto: pnud db/schema.sql)
# Lee CLICKHOUSE_URL, CLICKHOUSE_USER y CLICKHOUSE_PASSWORD de .env (o de $ENV_FILE). Nunca imprime la clave.
# Sale con error en la primera sentencia que falle.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
FILE="${2:-$ROOT/db/schema.sql}"
[[ "$DB" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || { echo "nombre de base invalido: $DB" >&2; exit 2; }
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
: "${CLICKHOUSE_URL:?falta CLICKHOUSE_URL}" "${CLICKHOUSE_USER:?}" "${CLICKHOUSE_PASSWORD:?}"

run() { # $1 = sql, $2 = base ('' para ninguna)
  curl -sS --fail-with-body --max-time 120 \
    --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
    "$CLICKHOUSE_URL/${2:+?database=$2}" --data-binary "$1"
}

run "CREATE DATABASE IF NOT EXISTS $DB" ""
n=0
# Parte el archivo en sentencias: quita comentarios -- y corta en lineas que terminan en ';'
while IFS= read -r -d $'\x01' stmt; do
  [[ "$stmt" =~ [^[:space:]] ]] || continue   # sin ${stmt//...}: en bash 3.2 es cuadratico y tarda minutos con semillas grandes
  n=$((n+1))
  if ! out=$(run "$stmt" "$DB" 2>&1); then
    echo "FALLO sentencia $n:" >&2; echo "$stmt" | head -3 >&2; echo "$out" >&2; exit 1
  fi
done < <(sed -E 's/[[:space:]]*--.*$//' "$FILE" \
  | awk 'NF{buf=buf $0 "\n"} /;[[:space:]]*$/{sub(/;[[:space:]]*\n$/,"\n",buf); printf "%s\001", buf; buf=""}')
echo "OK: $n sentencias aplicadas a la base $DB"
