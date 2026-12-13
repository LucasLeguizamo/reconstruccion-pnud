#!/usr/bin/env bash
# Ingesta en contratos_observados (SECOP II, datos abiertos jbjy-vk9h, sin creditos de Croma): urgencia manifiesta, entidades
# del SNGRD, regimen especial que menciona el sismo y contratos de los operadores de pago del FNGRD. Los recortes, el
# tratamiento de la persona natural (ADR 0024, 0029) y la lectura de valores con decimales (ADR 0030) estan en
# db/ingesta/secop_contratos.sql, el mismo que corre el cron de Vercel (ADR 0032): ClickHouse lee la URL directo.
# Correr antes db/ingesta_fngrd.sh (el recorte 4 lee operadores_fngrd).
# Control (ADR 0030): falla si un contrato con valor crudo >= $1 queda guardado como 0.
# Prueba (db/test/verificar.sh): SECOP_SOLO_IDS='id1,id2' trae solo esos contratos y corre el control.
# Idempotente: ReplacingMergeTree por id_contrato, reingestar no duplica.
# Uso: db/ingesta_secop.sh [base]   (por defecto pnud)
# Columnas extra (modalidad, inicio, dias adicionados, orden, sector, recursos...) para el historico: docs/HISTORICO.md §1.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/db/sql.sh" "${1:-pnud}" "$ROOT/db/ingesta/secop_contratos.sql" solo_ids="${SECOP_SOLO_IDS:-}"
