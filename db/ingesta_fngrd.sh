#!/usr/bin/env bash
# Carga la plata del FNGRD para el sismo (ADR 0018, docs/HISTORICO.md §11):
#   1. transferencias_fngrd: los actos de la UNGRD (db/fuentes/fngrd_sismo_transferencias.csv, leidos de cada resolucion);
#   2. operadores_fngrd: los procesos de SECOP II del operador de pago de cada FIC (vinculo en db/fuentes/fngrd_sismo_operadores.csv),
#      releidos de p6dx-8zbt (datos abiertos, 0 creditos de Croma) para tener su estado del dia. Avisa si SECOP tiene un proceso
#      de dispersion del apoyo economico temporal que el CSV no vincula.
# El SQL esta en db/ingesta/fngrd_*.sql, el mismo que corre el cron de Vercel (ADR 0032).
# Idempotente: ReplacingMergeTree por (resolucion, tipo) y (fic, id_proceso). FNGRD_SIN_RED=1 salta el paso 2 (pruebas).
# Uso: db/ingesta_fngrd.sh [base]
# ponytail: CSV curado a mano (19 actos). Raspar el repositorio de la UNGRD cuando pase de ~50 o se publique como datos abiertos.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
"$ROOT/db/sql.sh" "$DB" "$ROOT/db/ingesta/fngrd_transferencias.sql" csv="$(cat "$ROOT/db/fuentes/fngrd_sismo_transferencias.csv")"
[[ "${FNGRD_SIN_RED:-0}" == 1 ]] && exit 0
"$ROOT/db/sql.sh" "$DB" "$ROOT/db/ingesta/fngrd_operadores.sql" mapa="$(cat "$ROOT/db/fuentes/fngrd_sismo_operadores.csv")"
