# ADR-0003: Lectura pública por API JSON de solo lectura, PII oculta y MCP después

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0002](0002-roles-y-login.md) (login solo para escribir) · [SCHEMA.md](../SCHEMA.md) «Datos personales» · [PARAMETROS.md](../PARAMETROS.md) §18

## Contexto

El cuadre, el libro y las alertas de una emergencia son información de gasto público: cualquiera debe poder leerlos, y cada vez más quien lee es un agente (un asistente, un periodista con un LLM, otra entidad). Hay tres restricciones:

- **Ley 1581 de 2012**: los datos personales se protegen aunque el gasto sea público. El esquema ya separa la PII (`personas_pii`) y marca las columnas sensibles (SCHEMA.md).
- **Croma cuesta créditos** (1.500/mes en el plan actual, PARAMETROS §11). Una lectura pública no puede disparar consultas pagas.
- **ClickHouse Cloud** es compartido con la compuerta de cupos: una consulta pública pesada no puede degradar la compuerta.

## Decisión

### Superficie

- API JSON **de solo lectura** bajo `/api/v1/*`, sin login.
- Contrato en `/api/v1/openapi.json` (OpenAPI 3.1); índice para agentes en `/llms.txt` (qué es el sistema, endpoints, ejemplos, límites).
- **MCP de solo lectura después**, como capa delgada sobre la misma API: mismas rutas, mismos filtros de PII, mismos límites. No es una segunda puerta a la base.

### Contrato (borrador; se fija en `openapi.json` al implementar)

| Método y ruta | Devuelve |
|---|---|
| `GET /api/v1/emergencias` | emergencias con total vigente |
| `GET /api/v1/emergencias/{id}/cuadre?a_fecha=` | por rubro: tope, comprometido, causado, pagado, disponible, estado; sin `a_fecha`, el actual |
| `GET /api/v1/emergencias/{id}/libro?desde=&hasta=&tipo=&cursor=&limite=` | eventos del libro, incluidos los `RECHAZO` |
| `GET /api/v1/emergencias/{id}/alertas?regla=&estado=&cursor=&limite=` | alertas con regla, nivel, valor, umbral y detalle |
| `GET /api/v1/emergencias/{id}/parametros?a_fecha=` | `parametros_vigentes` con `origen` y versión |
| `GET /api/v1/proveedores/{nit}?emergencia=` | razón social, estado, score y señales con fuente y `as_of` |

Reglas del contrato:
- **Nombres en snake_case y español**, iguales a las columnas y a CONTEXT.md (desvío deliberado de la convención camelCase: un agente que lee el esquema y la API ve las mismas palabras). Enums en MAYÚSCULAS, como en la base.
- Montos en **COP enteros**; fechas ISO 8601 en UTC.
- Toda lista es paginada por cursor, con `limite` por defecto y máximo (PARAMETROS §18). Respuesta: `{ "data": [...], "siguiente_cursor": "..." | null }`.
- Un solo formato de error: `{ "error": { "codigo": "...", "mensaje": "..." } }`. `400` parámetro inválido · `404` no existe · `429` límite excedido (con `Retry-After`) · `503` la consulta superó su tope de tiempo. Nunca se devuelve el SQL ni el mensaje interno de ClickHouse.
- Aditivo: campos nuevos opcionales; un cambio incompatible es `/api/v2`.

### Qué se oculta

PII nunca sale por lo público: teléfono, email, dirección, documento, nombre de persona natural y representante legal. `pin_hash` nunca sale por ninguna vía. **NIT y razón social sí se muestran** (son de persona jurídica y ya son públicos en SECOP/RUES). Las personas aparecen como **rol + id** (`COORDINADOR coord1`), sin nombre. La API arma sus respuestas con listas de columnas permitidas, nunca con `SELECT *` ni joins a `personas_pii`.

### Costos y abuso

- Lo público **solo lee ClickHouse**; nunca llama a Croma. Si un dato no está en caché o en las tablas, la respuesta lo dice; no se consulta en vivo.
- Rate limit por IP: contador en memoria en la demo; **Vercel Firewall** en producción.
- Topes por consulta en ClickHouse (`max_result_rows`, `max_execution_time`) y paginación con máximo. Valores en PARAMETROS §18.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| **Login para leer** | Ver ADR 0002: el gasto público se lee sin cuenta. La PII se protege filtrando columnas, no cerrando la lectura. |
| **SQL público** (endpoint que acepta SQL, o usuario de solo lectura de ClickHouse) | Imposible garantizar que no se lea una columna PII o `pin_hash`; una consulta pesada degrada la compuerta; y el contrato queda atado al esquema interno, que cambia (Hyrum). Las consultas útiles ya existen en `db/queries/` y se exponen como rutas. |
| **MCP ya** | Duplicaría filtros de PII y límites antes de tener la API estable. Primero la API con su OpenAPI; el MCP la envuelve y hereda todo. |
| Llamar a Croma para completar datos en lecturas públicas | Cada visita gastaría créditos; un bot agota el mes en minutos. |

## Consecuencias

**Positivas**
- Personas y agentes leen el mismo contrato, documentado y estable.
- La PII queda fuera por construcción (listas de columnas), no por cuidado en cada consulta.
- El costo de una lectura pública es acotado y no gasta créditos.

**Negativas**
- Los datos de proveedor que no se validaron aún aparecen incompletos en lo público.
- El rate limit en memoria no sirve con varias instancias; es solo para la demo.
- Mantener `openapi.json` sincronizado con las rutas: hace falta un test que lo compare.

**Riesgos**
- Un `detalle` de alerta escrito a mano podría incluir un nombre de persona. Las alertas se generan con plantillas que usan ids; la carga manual de texto libre debe revisarse antes de exponerse.
