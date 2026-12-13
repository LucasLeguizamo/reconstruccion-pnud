# ADR-0013: Recalibración de ruido del score de auditoría, reglas por entidad y vocabulario

**Estado**: Aceptada (calibración preliminar)
**Fecha**: 2026-12-12
**Relacionadas**: [0010](0010-score-de-auditoria.md) (la completa; no la reemplaza) · 0011 / NORMATIVA §7 (PR #32) · [PARAMETROS.md](../PARAMETROS.md) §21 · [AUDITORIA_CRISIS.md](../AUDITORIA_CRISIS.md)

## Contexto

El jurado midió la corrida `aud-1797133471205` y encontró que el nivel MEDIO o más de la crisis (126 contratos) era casi todo ruido:

- **A5 (rubro OTRO) no discrimina.** `OTRO` pesa 52,8 % del valor en la crisis y 51,8 % antes. 523 de sus 685 hallazgos de la crisis eran prestación de servicios.
- **A6 y A19 cuentan el mismo hecho**: el objeto no nombra la emergencia o el sismo.
- **A19 citaba el DL 1420 en 66 contratos de urgencia ordinaria**, entre ellos los dos de la Fundación Prosperidad. Además, 405 de sus 552 contratos son de una sola entidad, la Secretaría de Gestión del Riesgo de Cali. Esa secretaría pasó de 0,5 contratos de urgencia de servicios al mes a 270 en noviembre, 394 de ellos con personas naturales. El hallazgo es de la entidad, no de 405 contratos.
- **Cuatro reglas pesaban como incumplimiento siendo indicadores:**
  - A4: el decreto de retorno a la normalidad puede mantener las normas especiales (Ley 1523 art. 64).
  - A16: compartir representante legal no es inhabilidad (NORMATIVA §7.6, X3).
  - A28: la reorganización no inhabilita.
  - A19: la conexidad puede estar en los estudios previos.
- **37 proveedores del histórico aparecían dos veces**, con y sin dígito de verificación, y eso partía A7 y A8.
- **La interfaz y los documentos decían «irregular»**, que es justo lo que NORMATIVA §7.8 dice que el sistema no puede afirmar. Tampoco mostraban qué proveedores se habían verificado con Croma.

## Decisión

1. **Parámetros nuevos como versión nueva, append-only** (patrón de ADR 0008/0009). `db/schema.sql` trae la semilla de §21 y, después, un `INSERT … SELECT` que agrega versión + 1 a cada clave cuyo valor vigente global difiere del md. En una base nueva no inserta nada. Esto reemplaza a `db/auditoria/realinear_parametros.sql`.

   | Regla | Antes | Ahora |
   |---|---|---|
   | A5 | 5 puntos, todo contrato de urgencia | 0 puntos (informativa), solo obra, suministro y compraventa |
   | A6 | 5 puntos siempre | no suma si el contrato tiene A19 (mismo hecho) |
   | A19 | `APLICA`, 10 puntos, todo `CANDIDATO` | `CONDICIONADA`, 5 puntos, solo `URGENCIA_MANIFIESTA_DL1420`; el texto pide revisar los estudios previos |
   | A4 | `APLICA` | `CONDICIONADA` |
   | A16 | `APLICA`, 25 puntos | `CONDICIONADA`, 10 puntos, hasta que se mida la coincidencia de proceso (X3) |
   | A28 | 20 puntos | `CONDICIONADA`, 5 puntos |

2. **A30, por entidad**: uso de la urgencia para la nómina de prestación de servicios (`db/queries/37`). Se compara el mes de la crisis con más contratos de servicios por urgencia contra el promedio mensual de la entidad en los 12 meses previos (`aud_nomina_*`). Igual que A29, no suma al score de ningún contrato.
3. **Nombre legible y base legal de cada regla** en la semilla (`aud_nombre_Axx`, `aud_base_legal_Axx`), leídos de la misma tabla de §21. La API y `/auditoria` los muestran.
4. **Números reales en A15, A16 y A22**: el múltiplo frente al mayor contrato previo, la cantidad de proveedores vinculados y los años en SECOP, en lugar de «1 señal».
5. **`v_score_contrato.cobertura_contratista`** (`AUDITADO` / `NO_AUDITADO`). `NO_AUDITADO` no significa limpio: las reglas de contratista no se evaluaron. `reglas` lista solo las que suman puntos; las de 0 puntos quedan en el desglose.
6. **`v_contratos_std.proveedor_nit_std`**: el NIT del proveedor sin DV, con el mismo algoritmo que `nit_entidad_std`. A7 y A8 agrupan por él.
7. **Vocabulario** (NORMATIVA §7.8): nunca «irregular». Se dice «se habría marcado en régimen ordinario» y «prioridad de revisión alta, no es prueba».

## Equivalencias con NORMATIVA §7.6 y §7.7 (PR #32)

| #32 | Qué pide | Regla de este score | Estado |
|---|---|---|---|
| X1 sin experiencia comprobable | contratos previos del objeto | A15 (monto frente a su mayor contrato previo), A22 (años en SECOP) | Implementada, sin ponderar el objeto (UNSPSC) |
| X2 antecedentes de incumplimiento | inhabilidad en firme bloquea; investigación abierta informa | A11 (en firme), A20 (abierta, reservada) | A11 implementada; A20 sin fuente |
| X3 posible colusión | representante, dirección o socios compartidos; segunda firma si coinciden en un proceso | A16 (`CONDICIONADA`) | Falta la coincidencia de proceso |
| X4 capacidad financiera | N veces el patrimonio | A17 (> 10 ×), A27 (> 50 ×) | Implementada |
| X5 precio unitario | precio sobre la referencia oficial | A14 (reservada: aplica a facturas en la compuerta, no a SECOP) | En la compuerta (§4) |
| S7 matrícula | capacidad jurídica | A12 (reciente), A21 (no renovada) | Implementada |
| S8 → X2 | separar en firme y abierto | A11 / A20 | Ver X2 |
| C1 / D5 fraccionamiento | condicionada | A7 (`CONDICIONADA`, procedimiento) | Implementada |
| C2 / S6 concentración | condicionada | A8 (`CONDICIONADA`) | Implementada |
| C4 monto atípico | condicionada | A9, A10 (`CONDICIONADA`) | Implementada |
| C5 facturado > valor | cruzar con las modificaciones | A2 (descuenta las modificaciones leídas) | Implementada |
| C6 adición > 50 % | no aplica por el porcentaje | A1 (0 puntos bajo el DL 1420 y el art. 66) | Implementada |
| R-SECOP | contrato sin publicar | A23 (reservada) y A29 (entidad del art. 66 sin contratos del sismo publicados) | A29 implementada |
| R-CONEXIDAD | sin conexidad con el sismo o fuera del ámbito | A19 (`CONDICIONADA`) | Implementada, por el objeto |
| R-REGIMEN | art. 66 sin recursos del FNGRD | A24 (reservada) | Sin fuente |
| R-ADICION | adición sin justificación publicada | A25 (reservada) | Sin fuente |
| Envío a la Contraloría | aplica | A26 (reservada) | Sin fuente |

## Consecuencias

Antes y después de la recalibración, en la crisis (`aud-1797133471205` frente a `aud-1797135501516`):

- Contratos con al menos un hallazgo que suma puntos: 779 → 582.
- Nivel MEDIO o más: 126 → 10.
- Nivel ALTO o más: 4 → 3.
- Nivel CRÍTICO: 2 → 2.

El análisis ingenuo, con la misma recalibración, da 26 contratos en MEDIO o más. El hallazgo de Cali pasa a ser una fila de A30 en vez de 405 contratos en MEDIO.

Los puntos siguen siendo calibración preliminar. A16 vuelve a `APLICA` cuando haya datos de coincidencia de proceso.
