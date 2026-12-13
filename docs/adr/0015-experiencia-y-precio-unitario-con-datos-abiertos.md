# ADR-0015: Experiencia del contratista y precio unitario con datos abiertos

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0010](0010-score-de-auditoria.md) · [0013](0013-recalibracion-de-ruido-del-score.md) · [0009](0009-umbrales-de-observacion-calibrados-con-el-historico.md) · [PARAMETROS.md](../PARAMETROS.md) §4, §16, §20 y §21 (ampliación) · [HISTORICO.md](../HISTORICO.md) · [AUDITORIA_CRISIS.md](../AUDITORIA_CRISIS.md)

## Contexto

- **A15 y A22 dependían de Croma.** Solo leían el perfil SECOP de Croma, que se pagó para 20 contratistas. La crisis tiene cerca de 300 NIT de personas jurídicas, así que la experiencia del resto quedaba sin medir. El presupuesto de Croma para este trabajo era 0 créditos.
- **SECOP II solo no alcanza.** Contratistas como Soluservi y Hernández Group tienen su historia en SECOP I. El SECOP Integrado de datos abiertos (`rpmr-utcd`) trae los dos, pero publica el NIT de cuatro formas: con y sin DV, con guion y con puntos.
- **Hay valores previos absurdos.** ICSSA tiene un contrato previo de $957 mil M. Si cuenta, ningún contrato de la crisis se ve grande al lado.
- **A14 estaba reservada** porque los contratos SECOP no traen ítems. Las órdenes de la TVEC y las facturas sí. Además, Colombia Compra Eficiente publicó los techos del Acuerdo Marco de Ayudas Humanitarias 2026 por región.
- **`08_sobreprecio.sql` etiquetaba «SECOP»** cualquier fila de `precios_referencia`, aunque viniera de la TVEC.

## Decisión

1. **`proveedor_historial`** (ReplacingMergeTree, una fila por NIT sin DV y corte): contratos previos, valor acumulado, mayor contrato previo, primer contrato, descartados, fuente y URL. Se llena con `db/ingesta_historial_proveedor.sh`, que es idempotente y solo trae los NIT de contratos de la crisis. No cuentan los contratos en los estados de `hist_estados_sin_experiencia` ni los de valor ≥ `hist_valor_absurdo_cop`. Esa clave se reusa: no hay umbral nuevo para los atípicos.
2. **A15 y A22 en `30_auditoria_reglas.sql`**: si el proveedor tiene perfil de Croma, gana Croma. Si no, se lee `proveedor_historial`, con los mismos umbrales y `fuente = SECOP_INTEGRADO_DATOS_ABIERTOS`. `42_historial_vs_croma.sql` compara las dos fuentes con los perfiles ya pagados.
3. **A14 por línea de compra** (`41_a14_precio_unitario.sql` → `hallazgos_precio`, misma corrida que `hallazgos_contrato`). Fórmula en PARAMETROS §21 (ampliación). La referencia es el **mínimo regional** del AMP, como pide §21. A ese mínimo se le suman la distribución máxima del departamento y el IVA máximo (`amp_iva_max`), porque el catálogo publica sin IVA ni distribución y la TVEC cobra con los dos. Sin ese ajuste, A14 marcaría cualquier orden con IVA. Los productos y sus patrones viven en `amp_producto`, las regiones en `amp_region_departamento` y los techos en `db/precios/` (`db/ingesta_amp.sh`). A14 no suma al score de un contrato, como A29.
4. **`08_sobreprecio.sql`**: la referencia externa pasa de `SECOP` a `EXTERNA`, y el detalle nombra la fuente real de las filas (TVEC, CCE_AMP_2026, SECOP).
5. **Los tres techos del catálogo que quedan bajo el mercado** se proponen en PARAMETROS §21 (ampliación) y no se aplican. Subirlos afloja la compuerta y pide segunda firma (§16).

## Alternativas descartadas

- **Pagar perfiles de Croma para los 270 restantes**: el presupuesto era 0, y los datos abiertos coinciden con Croma en casi todos los casos validados.
- **Solo SECOP II (`jbjy-vk9h`)**: pierde la historia en SECOP I.
- **Umbral nuevo para valores atípicos**: `hist_valor_absurdo_cop` ya cumple ese papel en la línea base.
- **Comparar contra el techo del AMP sin ajustar**: el techo no trae IVA ni distribución, así que marcaría casi toda orden de la TVEC.
- **Meter A14 en el score del contrato**: una orden de la TVEC no es un contrato del índice SECOP, así que no hay a qué sumarla.

## Consecuencias

- A15 y A22 cubren casi todos los contratistas jurídicos de la crisis. A22 marca a muchos proveedores nuevos, pero es `CONDICIONADA` (5 puntos) porque el DL 1420 los admite. Una unión temporal o un consorcio sale sin historia porque se constituye para el proceso: el texto del hallazgo lo dice.
- **Diferencia entre fuentes**: los datos abiertos dan `valor_contrato` sin adiciones y Croma da `value_with_additions`. Si un caso queda cerca del umbral, las dos fuentes pueden decidir distinto (lo detalla `42_historial_vs_croma.sql`).
- A14 depende de que la descripción de la línea diga su presentación. Una línea sin medida, sin departamento o de la región 2 no se evalúa. Tampoco se compara marca ni calidad.
- `proveedor_historial` se refresca al correr la ingesta otra vez: con la misma fecha de corte reemplaza la fila (ReplacingMergeTree por `version`).
