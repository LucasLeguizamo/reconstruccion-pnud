#!/usr/bin/env bash
# Referencia de precio unitario del Acuerdo Marco de Ayudas Humanitarias 2026 de Colombia Compra Eficiente (A14, ADR 0015):
#   1. carga los 108 techos de db/precios/cce_amp_ayudas_2026_techos.json en precios_referencia (db/ingesta/amp_techos.sql);
#   2. lee de la TVEC (datos abiertos rgxm-mmea) las ordenes desde hist_crisis_desde que mencionan esos productos
#      (TVEC_FILTRO=amp db/ingesta_tvec.sh): son las lineas que A14 compara.
# 0 creditos de Croma. Idempotente: precios_referencia y tvec_ordenes son ReplacingMergeTree por su clave natural.
# El SQL es el mismo que corre el cron de Vercel (ADR 0032).
# Uso: db/ingesta_amp.sh [base]   (aplicar antes db/schema.sql)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:-pnud}"
"$ROOT/db/sql.sh" "$DB" "$ROOT/db/ingesta/amp_techos.sql" json="$(cat "$ROOT/db/precios/cce_amp_ayudas_2026_techos.json")"
TVEC_FILTRO=amp "$ROOT/db/ingesta_tvec.sh" "$DB"
