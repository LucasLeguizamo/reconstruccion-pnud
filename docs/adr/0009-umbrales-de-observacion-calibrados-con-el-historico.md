# ADR-0009: Umbrales de observación calibrados con el histórico de urgencia manifiesta y precios de referencia de la TVEC

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0001](0001-parametrizacion.md) · [HISTORICO.md](../HISTORICO.md) · [PARAMETROS.md](../PARAMETROS.md) §4, §14, §20 · [AGENTES_CONTROL.md](../AGENTES_CONTROL.md)

## Contexto

Los umbrales de los agentes C1–C5 (§14) eran «valores de demo, sin calibrar» y `precios_referencia` estaba vacía en la base real: la referencia 2 del sobreprecio (§4) nunca se usaba. Con 8.535 contratos de urgencia manifiesta aptos (2020–2026) y las órdenes de la Tienda Virtual del Estado (TVEC) hay con qué medir cuántos casos normales dispararía cada regla (`db/queries/20_calibracion_umbrales.sql`).

Dos reglas alertaban sobre lo normal: C2 (`oc_concentracion` 0.30) marcaba el 76,6 % de las entidades-año pre-crisis, y C4 (`oc_monto_multiplo` 5) el 12,9 % de los contratos. Una alerta que sale en la mayoría de los casos no ayuda a priorizar.

SECOP no publica precio unitario (ni los datos abiertos ni los endpoints de contratos de Croma: se verificó con 2 búsquedas, 2 créditos). La TVEC sí: cada orden trae sus líneas con cantidad, unidad y total.

## Decisión

1. **C2 y C4 se calibran con el percentil del histórico pre-crisis** (cifras y percentiles en PARAMETROS §14): `oc_concentracion` 0.30 → 0.70 (≈ p85) y `oc_monto_multiplo` 5 → 15 (≈ p95). Versión 2 global en bases ya sembradas, versión 1 corregida en la semilla, como en ADR 0008. C1, `oc_monto_severidad_alta` y los umbrales de sobreprecio se contrastaron y se mantienen: C1 dispara al 0,69 %, la severidad alta coincide con el p99 y el sobreprecio 1,20 / 1,50 alerta al 7,5 % / 2,6 % de compras normales con cohorte homogénea.
2. **Precio de referencia externo = TVEC**, no SECOP: `db/ingesta_tvec.sh` (datos abiertos, 0 créditos) → `v_tvec_lineas` → `precios_referencia` (`fuente = 'TVEC'`), con reglas explicables por ítem del catálogo en `precio_item_regla` (patrón, exclusiones, unidad). `v_precio_referencia_item` publica p10–p90, MAD, proveedores y la razón contra el precio techo.
3. **La marca de crisis es una regla con estado y motivo** (`v_contratos_std.crisis_estado`, PARAMETROS §20): fecha ≥ `hist_crisis_desde` + mención del sismo (`CONFIRMADO`), o + departamento del ámbito del Decreto Legislativo 1261 (`CANDIDATO`); otra emergencia o fuera del ámbito = `DESCARTADO`.
4. **Contrato público** para otros agentes: `v_contratos_std` (con `es_crisis`, `crisis_estado`, `crisis_motivo`) y `v_linea_base_unspsc` (p50/p90/p99 de valor por contrato y `n`, por UNSPSC, clase, rubro y tipo, nacional y por departamento).

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Precio unitario desde SECOP vía Croma (`secop/contract` live, 10 créditos cada uno) | Ningún endpoint de contratos documenta líneas ni precio unitario; los objetos («suministro de colchonetas y almohadas…») mezclan ítems. Gasto sin dato. |
| Dividir valor del contrato por cantidad extraída del objeto con IA | Sin cantidad confiable; viola «toda alerta muestra la regla y el número». |
| Umbral de C2 / C4 por emergencia (override) | El problema es la línea base, no la emergencia: el override sigue disponible si una emergencia lo necesita. |
| Bajar el precio techo del catálogo al p50 TVEC | Decisión de política con responsable (§4, referencia 3); el histórico la informa (`razon_p50_techo`) pero no la toma. |

## Consecuencias

- C2 y C4 alertan menos y sobre casos raros de verdad; el fixture de `verificar.sh` para C4 pasa de 12× a 20×.
- La consulta 08 ya encuentra referencia externa en la base real para COBIJA, COLCHONETA, FILTRO_AGUA, KIT_COCINA y KIT_PAUX. Sigue rotulada `SECOP` (la columna `fuente` de `precios_referencia` dice `TVEC`).
- Tres techos del catálogo están por debajo de la mediana de mercado (COLCHONETA 2,0×, KIT_COCINA 2,8×, KIT_PAUX 2,7×): con ellos la retención por sobreprecio contra techo frenaría compras a precio normal. Queda como hallazgo para quien fija el catálogo.
- Las reglas de ítem son de texto y cambian por migración; una presentación nueva en la TVEC que no casa queda sin ítem (`item_catalogo = ''`), nunca mal asignada a la fuerza.
