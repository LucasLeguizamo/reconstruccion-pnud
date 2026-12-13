# ADR-0012: El sistema prepara la PQR a la Contraloría desde una anomalía; una persona la firma y otra la radica

**Estado**: Aceptada (demo)
**Fecha**: 2026-12-12
**Relacionadas**: [0002](0002-roles-y-login.md) (roles, separación de funciones, R1) · [0003](0003-lectura-publica-y-api-para-agentes.md) (API pública, PII) · [0004](0004-pildoras-de-video-para-la-ciudadania.md) (mismo patrón de estados append-only) · [0007](0007-ataques-a-la-compuerta.md) (alertas que retienen un pago) · [PARAMETROS.md](../PARAMETROS.md) §17, §22 · [NORMATIVA.md](../NORMATIVA.md) §8 · [FUENTES.md](../FUENTES.md) §7

> El número 0008 queda libre para otra decisión que se trabaja en paralelo.

## Contexto

La compuerta detiene movimientos (`RECHAZO`) y retiene pagos (alertas `BLOQUEA`), pero lo detenido se queda adentro: nadie de afuera se entera de que un proveedor intentó cobrar una factura repetida o con 89 % de sobreprecio. La Contraloría General de la República tiene un plan especial de vigilancia de los recursos del sismo (Res. 0075 de 2026) y recibe denuncias por su canal oficial (SIPAR). Hoy, pasar de la alerta a una denuncia es redactar a mano, buscar las cifras y los fundamentos, y casi nunca pasa.

Tres riesgos mandan sobre el diseño:

- **Enviar en nombre de una entidad sin que nadie lo decida.** Una denuncia es un acto con consecuencias para un proveedor; no la puede presentar un programa.
- **Una cifra o un fundamento inventado** en un documento dirigido a un órgano de control.
- **Que el autor de la anomalía la entierre**: quien cargó la factura con sobreprecio no puede ser quien decide no reportarla.

## Decisión

### Qué hace el sistema y qué no

- **Prepara** el borrador desde una alerta (nivel ≥ `pqr_nivel_minimo`) o un `RECHAZO` del libro, con regla fuera de `pqr_reglas_excluidas` (PARAMETROS §22). Botón «Preparar PQR a la Contraloría» en «Lo que el sistema detuvo» (`/cuadre`) y en las alertas que retienen un pago (`/factura`). Lo puede pedir cualquier usuario con rol en la emergencia, como una píldora: preparar no saca nada del sistema.
- **Nunca radica.** No hay integración con SIPAR ni envío de correo. Un `SUPERVISOR` revisa y **firma**; una persona copia el texto, lo radica en el canal oficial (`pqr_canal_url`) y **registra el número de radicado** y su fecha. O la PQR se **descarta** con justificación.

### Borrador determinístico, sin LLM

`web/lib/pqr/borrador.ts` es una función pura de los hechos que lee `web/lib/pqr/servicio.ts`: emergencia, rubro, asignación, factura, proveedor (NIT y razón social), regla y su nombre, número observado y umbral, los parámetros de la regla **vigentes a la fecha del hecho** (`parametros_vigentes`), fechas, ids de los eventos del libro como evidencia, enlaces a `/api/v1/pqr?id=…` y a las alertas o el libro, y el fundamento de NORMATIVA §8 (Constitución arts. 23 y 267, Ley 1755 de 2015 arts. 13 y 16, Ley 80 art. 43, Res. CGR 0075 de 2026, y la norma propia de la regla cuando existe). Mismos hechos, mismo texto. El orden sigue el contenido mínimo del art. 16 de la Ley 1755.

No hay modelo de lenguaje: todo lo que dice el borrador está en el libro o en NORMATIVA. Redactar mejor no vale el riesgo de una cifra o un artículo inventado frente a un órgano de control.

### Sin PII

El borrador no nombra personas, ni por id: el objeto es el hecho. El proveedor va por NIT y razón social (ADR 0003). La identificación del peticionario (Ley 1755, art. 16, num. 2) la pone quien radica, en el formulario oficial; el sistema no la guarda. Antes de guardar, `rastrosPii()` rechaza el borrador (regla `PII`) si encuentra un correo, un celular, un documento o un hash de PIN (por ejemplo, copiado de un texto libre de la alerta).

### Estados, append-only

Tabla `pqr` (MergeTree, `ORDER BY (emergencia_id, id, ts)`) y vista `pqr_vigentes`, como `pildoras`. Cada estado es una fila nueva con todo el contenido; nunca `UPDATE`/`DELETE`. `BORRADOR → FIRMADA → RADICADA`, o `DESCARTADA` desde `BORRADOR` o `FIRMADA`. Constraints en la base: descartar exige motivo; firmar exige firmante y hora; radicar exige número y fecha. Una sola PQR viva (no descartada) por anomalía; preparar dos veces devuelve la existente.

### Roles y separación de funciones

- Firmar, radicar y descartar: `SUPERVISOR` (`ACCION_ROL.firmar_pqr`, `radicar_pqr`, `descartar_pqr`), con `exigir()`: sin el rol, alerta `R1` + `RECHAZO` `R1` en el libro, como toda acción.
- **Quien originó la anomalía no la decide** (`conflictoFunciones` caso `PQR`): los `causantes` (quien registró el evento de origen, quien cargó la factura y, si la alerta es de una asignación, quien asignó) no pueden firmar, radicar ni descartar. El intento es `R1` con alerta y `RECHAZO` en el libro.

### Lectura pública

`/api/v1/pqr` (en `openapi.json` y `llms.txt`), mismo rate limit y cliente de solo lectura: solo `FIRMADA` y `RADICADA`, con allowlist `SALIDA.pqr` (sin `causantes`, `motivo` ni quién preparó; el firmante como rol + id). La ciudadanía ve que la anomalía se reportó y su radicado. `/pqr` (lectura pública, como `/pildoras/cola`) muestra todas, con el texto, el botón de copiar y el enlace al canal oficial.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Radicar automáticamente en SIPAR | Un programa presentaría denuncias en nombre de una entidad; además SIPAR es un formulario web para personas, sin API pública documentada. La decisión y el acto son humanos. |
| Redactar con Claude | Más claro quizás, pero abre la puerta a una cifra o un artículo inventado frente a un órgano de control. En las píldoras se aceptó porque las cifras van aparte y el público es otro (ADR 0004); aquí el texto entero es el acto. |
| Firmar con `APROBADOR` | Mezcla la segunda firma del gasto con la decisión de denunciar ese gasto; el `SUPERVISOR` ya cuida las reglas y no opera el día a día. |
| Exigir que quien prepara no firme | En una oficina chica quien ve la alerta suele ser quien revisa; lo que importa es que no la decida quien la originó. |
| Publicar también los borradores en la API | Un borrador no revisado se leería como acusación (el mismo riesgo de ADR 0004). Se ven en `/pqr`, no salen por la API. |
| `ReplacingMergeTree` sobre `pqr` | Perdería quién firmó y cuándo; append-only como el libro. |
| Reportar todo nivel y toda regla | `R1` y `P1` son disciplina interna (roles y parámetros), no uso de recursos; `ALERTA` e `INFO` piden revisión, no denuncia. Ambos cortes son parámetros. |

## Consecuencias

**Positivas**
- De la alerta a una denuncia lista para radicar en un clic, con la regla, el número, el umbral y los eventos como prueba.
- Lo que la compuerta detuvo sale del sistema hacia el órgano de control, con traza de quién decidió reportarlo y su radicado público.
- Nadie entierra la anomalía que originó.

**Negativas**
- El radicado lo transcribe una persona: el sistema no puede verificar que exista. Se ve quién lo registró y cuándo.
- El canal y el destinatario son de la CGR; recursos territoriales van a una contraloría territorial y requieren override por emergencia (`pqr_destinatario`, `pqr_canal_url`).

**Riesgos**
- Un texto de alerta escrito a mano podría traer PII que `rastrosPii()` no reconozca (p. ej. un nombre). Las alertas de la compuerta usan plantillas con ids y números (ADR 0003), y el `SUPERVISOR` revisa antes de firmar.
