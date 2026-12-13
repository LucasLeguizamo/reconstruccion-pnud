#!/usr/bin/env bash
# Carga respuestas de Croma guardadas en disco (cliente externo) a croma_cache y croma_llamadas sin llamar a Croma.
# Uso: db/auditoria/cargar_croma.sh <dir con raw/api y ledger.jsonl> [base] [emergencia_id]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SRC="$1"; DB="${2:-pnud}"; EM="${3:-auditoria}"
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
OUT=$(mktemp -d); trap 'rm -rf "$OUT"' EXIT
python3 -I "$ROOT/db/auditoria/cargar_croma.py" "$SRC" "$OUT" "$EM"
for t in croma_cache croma_llamadas; do
  tok=$(shasum -a 256 "$OUT/$t.jsonl" | cut -c1-32)
  curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
    "$CLICKHOUSE_URL/?database=$DB&async_insert=0&insert_deduplication_token=$tok&query=$(python3 -c "import urllib.parse;print(urllib.parse.quote('INSERT INTO $t FORMAT JSONEachRow'))")" \
    --data-binary @"$OUT/$t.jsonl"
done
echo "OK"
