#!/usr/bin/env bash
# Reputacion de los contratistas de la crisis con Croma (ADR 0023, PARAMETROS §21): sanciones SECOP, antecedentes del
# representante legal (Contraloria y Procuraduria sobre su cedula de RUES), insolvencia y socios de Supersociedades,
# vinculos compartidos (representante, socio, telefono, domicilio) y patrimonio en RUES. Alimenta A11, A16, A17/A27, A28,
# A12, A21 y A15/A22 de db/queries/30. Idempotente y reanudable: lo consultado dentro de aud_reputacion_cache_ttl_horas sale
# de croma_cache a 0 creditos; cada llamada queda en croma_llamadas con motivo «reputacion: ...». Presupuesto duro por
# argumento, acotado por lo que queda de aud_reputacion_croma_presupuesto. Los contratistas que no alcanzan quedan
# NO_AUDITADO (v_score_contrato), los de menor valor primero.
# Uso: db/reputacion.sh <base> <creditos> [--auditoria]
#   <creditos> tambien por REPUTACION_PRESUPUESTO (el argumento gana). 0 = no gasta nada y sale con 0.
#   Corrida nombrada (ADR 0034), sin este envoltorio: node scripts/auditoria.ts reputacion --presupuesto N --motivo reputacion-<nombre>
#   [--pn] [--antecedentes procuraduria] [--estimar]; cuenta contra aud_reputacion_corrida_presupuesto sobre su motivo.
#   Pasos: web/scripts/auditoria.ts reputacion -> db/auditoria/senales_vinculos.sql (S5 de Skyline con MT5, que no es de la
#   crisis). Con --auditoria corre ademas db/auditoria/correr.sh; el ciclo (db/ciclo.sh) no lo pasa: puntua en su paso propio.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${1:?uso: db/reputacion.sh <base> <creditos> [--auditoria]}"
P="${2:-${REPUTACION_PRESUPUESTO:-}}"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || { echo "base invalida: $DB" >&2; exit 2; }
[[ "$P" =~ ^[0-9]+$ ]] || { echo "presupuesto invalido: '${P}' (uso: db/reputacion.sh <base> <creditos>)" >&2; exit 2; }
if (( P == 0 )); then echo "reputacion: presupuesto 0, no se consulta Croma"; exit 0; fi
set -a; . "${ENV_FILE:-$ROOT/.env}"; set +a
(cd "$ROOT/web" && PNUD_DB="$DB" node scripts/auditoria.ts reputacion --presupuesto "$P")
curl -sS --fail-with-body --max-time 120 --config <(printf 'user = "%s:%s"\n' "$CLICKHOUSE_USER" "$CLICKHOUSE_PASSWORD") \
  "$CLICKHOUSE_URL/?database=$DB" --data-binary @"$ROOT/db/auditoria/senales_vinculos.sql"
[[ "${3:-}" != "--auditoria" ]] || "$ROOT/db/auditoria/correr.sh" "$DB"
