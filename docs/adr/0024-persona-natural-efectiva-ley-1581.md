# ADR-0024: Persona natural efectiva: lo público no muestra la cédula ni el nombre (Ley 1581)

**Estado**: Aceptada
**Fecha**: 2026-12-13
**Relacionadas**: [0003](0003-lectura-publica-y-api-para-agentes.md) · [0010](0010-score-de-auditoria.md) · [0022](0022-ciclo-de-auditoria-programado.md) · [PARAMETROS.md](../PARAMETROS.md) §18 · [SCHEMA.md](../SCHEMA.md) «Ley 1581»

## Contexto

- La Ley 1581 de 2012 protege el documento y el nombre de una persona natural aunque el gasto sea público (ADR 0003). La ingesta ya guarda `PN-<hash>` y `Persona natural` cuando SECOP dice que el proveedor no tiene NIT (`tipodocproveedor != 'NIT'`).
- **SECOP marca como jurídica a quien firma con su cédula como NIT.** En `pnud` había 186 contratos con `persona_natural = 0`, documento de 6 a 10 dígitos que no es un NIT de empresa y nombre de persona. Ejemplo: CO1.PCCNTR.10122230, documento de 8 dígitos y nombre de cuatro palabras.
- Esa cédula y ese nombre salían por `/api/v1/contratos/auditoria`, por `/auditoria`, por `/observacion` y por el texto de los hallazgos («El proveedor 88229077 recibió…»). `v_auditoria_delta` además no filtraba las filas `CONTRATISTA_AUDITADO`: devolvía NIT y razón social tal cual. Un texto de C2 nombraba a una persona.
- Medido el 2026-12-13, antes del cambio: 186 filas de `v_score_contrato`, 46 de `v_auditoria_delta` (13 `CONTRATISTA_AUDITADO`) y 21 textos de hallazgo con la cédula. Ninguno de los 11.454 contratos con `persona_natural = 1` traía el nombre (ya venían como `Persona natural` y hash).

## Decisión

1. **Una sola definición, en SQL:** `v_contratos_std.persona_natural_efectiva` = `persona_natural = 1`, o documento que coincide con `pub_pn_documento_patron` (`^[0-9]{6,10}$`), no coincide con `pub_pn_nit_empresa_patron` (`^[89][0-9]{8,9}$`) y nombre normalizado sin forma de sociedad (`pub_pn_razon_social_patron`: SAS, S.A., LTDA, FUNDACION, CORPORACION, ASOCIACION, CONSORCIO, UNION TEMPORAL, E.S.P., COOPERATIVA…). Los tres patrones viven en PARAMETROS §18.
2. **`persona_natural` no cambia.** La usan las reglas de auditoría y el ciclo (por ejemplo, a quién se verifica con Croma). Este ADR no toca reglas ni pesos.
3. **Lo público se oculta en la vista**, no en cada pantalla. `v_score_contrato` y `v_auditoria_delta` sacan `nit_proveedor` vacío, `proveedor` = `Persona natural` y cambian el documento por «el contratista» en `condicion`. En `CONTRATISTA_AUDITADO` el NIT se cruza con los contratos de personas naturales efectivas. La API y `/auditoria` leen esas columnas. `/observacion` y C2 usan la misma columna.
4. **Las tablas internas guardan el dato crudo** (`contratos_observados`, `hallazgos_contrato`, `proveedor_senales`). La C2 que ya nombraba a una persona se corrige con una versión nueva de la alerta, sin UPDATE.
5. **Ante la duda, se oculta.** Un establecimiento de comercio de una persona («FERRETERIA …» con su cédula) queda oculto: el documento sigue siendo personal.

## Consecuencias

- Después del cambio: 0 filas públicas con cédula o nombre (`db/test/verificar.sh` §Ley 1581, `web/test/publico.test.ts`). Los dos tests usan su propio criterio, no los patrones de §18, para no validar la definición consigo misma.
- Una empresa con NIT atípico y sin sufijo en el nombre queda oculta como persona natural. Se ve menos, pero no se publica a nadie por error.
- Un sufijo nuevo se agrega con una versión nueva de `pub_pn_razon_social_patron`, sin tocar código.
- **Ampliación (2026-12-13, compuerta en vivo).** La definición pasa a la función `pn_efectiva` (`db/schema.sql`), que usan `v_contratos_std` y `v_proveedores_publico`. `/proveedores` y `/api/v1/emergencias/{id}/proveedores` ya no muestran NIT ni razón social de una persona natural efectiva; el motivo del libro, las alertas, la línea de auditoría y las PQR públicas cambian su documento y su nombre por «el contratista» (`v_pn_efectiva_documentos` + `ocultarPN`). El motivo de D5 y el detalle de las alertas S1–S8 de la validación ya no llevan el NIT: el proveedor va en `proveedor_nit` o `entidad_id`. El borrador de PQR para la Contraloría conserva el NIT; su copia pública no.
