#!/usr/bin/env bash
# Corre un archivo .sql del ciclo de auditoria (db/ingesta, db/agentes, db/auditoria) sentencia por sentencia, con
# parametros de ClickHouse ({clave:Tipo}). Es el mismo contrato que web/lib/ciclo/sql.ts (cron de Vercel, ADR 0032):
# las dos rutas leen los mismos archivos, el SQL vive en un solo lugar.
#   - Partir: se quitan los comentarios «--» y una linea que termina en «;» cierra la sentencia (igual que db/apply.sh).
#   - Un SELECT imprime su resultado (TSVRaw): asi un paso deja en el log lo que encontro.
#   - __INCLUIR(db/ruta.sql)__ se reemplaza por ese archivo (ruta desde la raiz del repo); SQL_CONSULTA=archivo reemplaza
#     __CONSULTA__ (los agentes C1-C5 usan una plantilla para todos).
#   - SQL_DEDUP=prefijo pone insert_deduplication_token=<prefijo>-<n> en la sentencia n: reintentar no duplica.
# Uso: db/sql.sh <base> <archivo.sql> [clave=valor ...]
# Lee CLICKHOUSE_URL, CLICKHOUSE_USER y CLICKHOUSE_PASSWORD de .env (o de $ENV_FILE). Sale con error en la primera que falle.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:?uso: db/sql.sh <base> <archivo.sql> [clave=valor ...]}"; FILE="${2:?falta el archivo .sql}"; shift 2
[[ "$DB" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || { echo "nombre de base invalido: $DB" >&2; exit 2; }
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
: "${CLICKHOUSE_URL:?falta CLICKHOUSE_URL}" "${CLICKHOUSE_USER:?}" "${CLICKHOUSE_PASSWORD:?}"
# Un parametro viaja en formato escapado (como TSV): «\», salto de linea y tabulador se escapan (el CSV de db/fuentes trae saltos).
esc() { python3 -I -c 'import sys; print(sys.argv[1].replace("\\", "\\\\").replace("\n", "\\n").replace("\t", "\\t"), end="")' "$1"; }
args=(); for kv in "$@"; do args+=(--url-query "param_${kv%%=*}=$(esc "${kv#*=}")"); done
n=0
while IFS= read -r -d $'\x01' stmt; do
  [[ "$stmt" =~ [^[:space:]] ]] || continue
  n=$((n+1))
  # Marcadores en python, no con expansiones de bash: en bash 3.2 son cuadraticas y las reglas 30 pesan 40 KB.
  if [[ "$stmt" == *__CONSULTA__* || "$stmt" == *__INCLUIR\(* ]]; then
    stmt=$(printf '%s' "$stmt" | python3 -I -c 'import re, sys, pathlib
raiz, consulta = sys.argv[1], sys.argv[2]
s = sys.stdin.read()
if consulta: s = s.replace("__CONSULTA__", pathlib.Path(consulta).read_text())
print(re.sub(r"__INCLUIR\(([^)]+)\)__", lambda m: pathlib.Path(raiz, m.group(1)).read_text(), s), end="")' "$ROOT" "${SQL_CONSULTA:-}")
  fi
  dedup=(); [[ -z "${SQL_DEDUP:-}" ]] || dedup=(--url-query "insert_deduplication_token=$SQL_DEDUP-$n")
  if ! curl -sS --fail-with-body --max-time 300 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
      "$CLICKHOUSE_URL/?database=$DB&async_insert=0&default_format=TSVRaw" ${args[@]+"${args[@]}"} ${dedup[@]+"${dedup[@]}"} \
      --data-binary "$stmt"; then
    echo "FALLO sentencia $n de $FILE" >&2; exit 1
  fi
done < <(sed -E 's/[[:space:]]*--.*$//' "$FILE" \
  | awk 'NF{buf=buf $0 "\n"} /;[[:space:]]*$/{sub(/;[[:space:]]*\n$/,"\n",buf); printf "%s\001", buf; buf=""}')
