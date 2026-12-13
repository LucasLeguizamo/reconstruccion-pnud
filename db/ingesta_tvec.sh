#!/usr/bin/env bash
# Ingesta ordenes de la Tienda Virtual del Estado Colombiano (datos abiertos rgxm-mmea, 0 creditos de Croma) en
# tvec_ordenes: solo las que mencionan un item del catalogo de emergencia (palabras de precio_item_regla.filtro_fuente)
# desde el ano TVEC_DESDE (por defecto 2022). Idempotente: ReplacingMergeTree por orden. docs/HISTORICO.md §3.
# Con TVEC_FILTRO=amp lee en cambio las ordenes desde hist_crisis_desde que mencionan un producto del Acuerdo Marco de
# Ayudas Humanitarias 2026 (palabras de amp_producto.filtro_fuente): son las lineas que evalua A14 (ADR 0015).
# El SQL esta en db/ingesta/tvec.sql, el mismo que corre el cron de Vercel (ADR 0032).
# Uso: db/ingesta_tvec.sh [base]      TVEC_FILTRO=amp db/ingesta_tvec.sh [base]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/db/sql.sh" "${1:-pnud}" "$ROOT/db/ingesta/tvec.sql" amp="$([[ "${TVEC_FILTRO:-}" == amp ]] && echo 1 || echo 0)" desde="${TVEC_DESDE:-}"
