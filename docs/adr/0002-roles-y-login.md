# ADR-0002: Seis roles append-only, login solo para escribir y separación de funciones en el servidor

**Estado**: Aceptada (demo). Producción: propuesta.
**Fecha**: 2026-12-12
**Relacionadas**: [0001](0001-parametrizacion.md) · [0003](0003-lectura-publica-y-api-para-agentes.md) · [PARAMETROS.md](../PARAMETROS.md) §17 · [SCHEMA.md](../SCHEMA.md) «Roles y separación de funciones»

## Contexto

Hasta ahora la app no tenía login: el usuario y la segunda firma salían del formulario (`web/app/cuadre/acciones.ts`). Eso basta para mostrar el cupo, pero no para lo que el reto evalúa en viabilidad: quién hizo cada movimiento, que la segunda firma sea de otra persona y que los cambios de topes y umbrales sean auditables. A la vez, el producto es de gasto público: el cuadre y las alertas tienen que poder leerse sin cuenta, por personas y por agentes (ADR 0003).

## Decisión

### Qué protege el login

- **Leer es público**, sin login. El login solo existe para acciones que **escriben**.
- No hay rol `AUDITOR`: no hace falta, la lectura es de todos.

### Roles

Seis roles, con alcance por emergencia o `'*'` (todas). Tabla append-only `roles_asignados` (`OTORGA` / `REVOCA`, nunca `UPDATE`/`DELETE`) y vista `roles_vigentes(a_fecha)`, ya en main. Con la vista se responde «¿quién podía hacer esto el día X?».

| Rol | Puede |
|---|---|
| `COORDINADOR` | asignar; registrar adición y reducción; reprogramar pesos; resolver sobregiro |
| `APROBADOR` | segunda firma: rubro crítico, reserva, sobregiro, proveedor con alerta, excepción de precio |
| `REVISOR_COMPRAS` | validar proveedor; cargar factura; resolver alertas de precio y duplicado |
| `RECEPTOR` | registrar constancia de recibido |
| `PAGADOR` | registrar giros |
| `SUPERVISOR` | cambiar parámetros (ADR 0001); aprobar excepciones de política |

La tabla acción → rol completa está en PARAMETROS §17.

> **Enmienda (2026-12-12, [ADR 0004](0004-pildoras-de-video-para-la-ciudadania.md)).** Séptimo rol: `COMUNICACIONES`, que aprueba o rechaza las píldoras de video para la ciudadanía. No mueve plata ni cambia reglas. Separación: quien generó una píldora no la aprueba. Usuario semilla `comunica1` (PIN de demo 1234). El `Enum8` de `roles_asignados.rol` suma `'COMUNICACIONES' = 7` con un `ALTER ... MODIFY COLUMN` (solo metadatos, idempotente).

### Separación de funciones

Se rechaza **en el servidor** (no basta con ocultar el botón) y cada rechazo queda como alerta regla `R1`, con la regla y los usuarios involucrados, **y** como evento `RECHAZO` regla `R1` en el libro (regla 5 de AGENTS.md). Lo escribe `exigir()` mismo, así ninguna acción puede olvidarlo:

1. Nadie se firma a sí mismo: la segunda firma es de un usuario distinto del solicitante.
2. Nadie aprueba su propia excepción.
3. Quien registró el recibido de una factura no registra su pago.

Una acción intentada sin el rol requerido también es `R1`, con alerta y `RECHAZO` en el libro.

### Demo (se implementa)

- Sesión en cookie `httpOnly` firmada con HMAC-SHA256 (`node:crypto`, secreto `SESION_SECRETO`), duración 8 h. Sin dependencias de autenticación.
- `exigir(rol, emergencia)` al inicio de **cada** server action. `proxy.ts` solo redirige a `/login`; no es la barrera de seguridad.
- `/login` lista los usuarios demo; PIN `1234` verificado contra `pin_hash` con `scrypt` (`crypto.scryptSync` + `timingSafeEqual`).
- Segunda firma en el mismo equipo: un modal pide aprobador + PIN; el servidor exige que sea distinto del solicitante y que tenga rol `APROBADOR` vigente en esa emergencia.
- Botones no permitidos: visibles y deshabilitados con «requiere rol X», para que el jurado vea el control.
- Proveedores fuera del login de la demo.

### Producción (solo propuesta)

- OIDC con **Microsoft Entra ID** vía **Better Auth**.
- Roles desde `roles_asignados` (la tabla de la app), **no** desde grupos del IdP.
- MFA obligatorio para `APROBADOR`, `PAGADOR` y `SUPERVISOR`.
- Segunda firma por **cola de pendientes**: el aprobador firma desde su propia sesión, no en el equipo del solicitante.
- Solo `SUPERVISOR` otorga roles; nunca a sí mismo; otorgar `SUPERVISOR` exige dos firmas.
- Portal de proveedores: trabajo futuro.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| **Better Auth en la demo** | Agrega tablas, adaptador de base y configuración de proveedor para algo que en la demo es elegir un usuario e ingresar un PIN. Una cookie firmada con `node:crypto` son pocas líneas, sin dependencias, y el contrato (`exigir(rol, emergencia)`) no cambia al pasar a OIDC. |
| **Roles en grupos del IdP** | El IdP responde quién es miembro **hoy**; no permite reconstruir quién tenía qué rol en una fecha pasada, ni deja traza de quién lo otorgó y por qué. Los roles en una tabla append-only son auditables a cualquier fecha, como el libro. El IdP solo autentica. |
| **Login para leer** | Contradice el propósito (gasto público visible) y obligaría a crear un rol de lectura. Lo sensible se protege ocultando PII (ADR 0003), no cerrando la lectura. |
| Controlar permisos solo en `proxy.ts` / middleware | El middleware no ve los argumentos de la acción (emergencia, solicitante, factura) y se puede saltar llamando a la server action directo. La verificación va en cada acción. |
| Segunda firma marcando una casilla | Es lo que había: cualquiera podía «firmar» por otro. Sin PIN ni identidad del aprobador no hay separación de funciones. |

## Consecuencias

**Positivas**
- Cada evento del libro y cada cambio de parámetro lleva un usuario autenticado con rol vigente.
- La separación de funciones se demuestra en vivo: el intento queda como alerta `R1` y como `RECHAZO` en el libro.
- El paso a producción cambia cómo se autentica, no cómo se autoriza.

**Negativas**
- PIN compartido `1234` y lista pública de usuarios: válido solo para la demo, y hay que decirlo.
- Segunda firma en el mismo equipo: en la demo, una persona con ambos PIN podría firmar las dos veces. La cola de pendientes de producción lo cierra.
- `exigir()` en cada acción depende de disciplina: una acción nueva sin la llamada queda abierta. Mitigación: test que recorra las server actions.

**Riesgos**
- Si `SESION_SECRETO` falta o es débil, se pueden forjar sesiones. La app no debe arrancar sin él.
