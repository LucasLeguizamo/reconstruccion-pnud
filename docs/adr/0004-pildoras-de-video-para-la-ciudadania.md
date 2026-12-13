# ADR-0004: Píldoras de video para la ciudadanía: Claude redacta, el libro pone las cifras, COMUNICACIONES aprueba

**Estado**: Aceptada (demo). La alternativa «Voz en off» se reabre en [0036](0036-voz-en-off-de-las-pildoras.md) (propuesta)
**Fecha**: 2026-12-12
**Relacionadas**: [0002](0002-roles-y-login.md) (roles; enmendada con `COMUNICACIONES`) · [0003](0003-lectura-publica-y-api-para-agentes.md) (API pública, PII) · [PARAMETROS.md](../PARAMETROS.md) §17, §19

## Contexto

El libro y la API pública (ADR 0003) hacen el gasto legible para quien sabe leer un cuadre. La población afectada y las veedurías ciudadanas, no: leen en el celular, muchas veces sin sonido y sin jerga contable. Queremos contarles lo que pasa con el dinero (qué se detuvo, qué rubro se bloqueó o se reabrió, cuánto entró o salió) en videos de pocos segundos. Tres riesgos mandan sobre el diseño:

- **Una cifra inventada** en un video público es peor que no publicar: un modelo de lenguaje puede redondear, inventar o confundir montos.
- **Nombrar a un proveedor** convierte un control («se detuvo una factura repetida») en una acusación pública. El control no prueba fraude.
- **Publicar sin revisión** un texto generado por un modelo, en nombre de una entidad pública.

## Decisión

### Qué se cuenta

Una píldora por hecho del libro: `RECHAZO` (por regla: cupo, factura repetida, rol, etc.), `SOBREGIRO`, `DESBLOQUEO`, `ADICION`, `REDUCCION`. Más un resumen diario (reservado para compras, intentos detenidos y por qué regla). Vertical 9:16, solo texto en pantalla (titular, cifra grande, la regla en una línea, sello «Datos del libro · /api/v1»), alto contraste. Formato y modelo en PARAMETROS §19.

### Claude redacta, no calcula

- La entrada a Claude (`EntradaClaude`, `web/lib/pildoras/hechos.ts`) sale de la API pública ya redactada y lleva **solo palabras**: qué pasó, el nombre de la regla y su explicación, el rubro en claro. Sin montos, sin NIT, sin razón social, sin usuarios y sin `motivo` (texto libre que puede traer nombres o cifras).
- Claude (`claude-sonnet-5-5`, salida estructurada con JSON Schema) devuelve `titular`, `frase`, `regla_en_claro`. El prompt prohíbe cifras y nombres.
- Las cifras (`Datos`) van del evento o la API a la plantilla HyperFrames sin pasar por Claude.
- **Verificación** (`web/lib/pildoras/verificar.ts`): todo número del texto de Claude debe estar en los datos; montos en palabras o símbolos y números con letras se rechazan siempre; la razón social (normalizada, sin sufijos ni tildes), el NIT y los rastros de empresa (SAS, Ltda., «NIT») también. Si falla, no hay render: queda `RECHAZADA` por `verificador` con el motivo (regla 5).

### Aprobación y estados

- Rol nuevo `COMUNICACIONES` (enmienda a ADR 0002): aprueba o rechaza píldoras; no mueve plata ni cambia reglas. Semilla `comunica1`.
- Tabla `pildoras` append-only: `BORRADOR → APROBADA | RECHAZADA`, cada estado una fila con quién, cuándo y motivo (obligatorio al rechazar), evento de origen o fecha del resumen, texto de Claude, datos usados, modelo y ruta del MP4. Vista `pildoras_vigentes` con el último estado.
- Separación de funciones: quien generó no decide (alerta `R1` + `RECHAZO` R1 en el libro si lo intenta). Generar desde la web pide sesión con algún rol en la emergencia; el script diario genera como `sistema`.

### Publicación

- `/pildoras` (público, sin login): las aprobadas, para ver y descargar, con la transcripción debajo de cada video.
- `/api/v1/pildoras`: las aprobadas, con allowlist (`SALIDA.pildoras`) y personas como rol + id.
- `/pildoras/cola`: lectura pública (se ve qué espera aprobación y qué se rechazó y por qué); decidir exige `COMUNICACIONES`. El texto que detuvo el verificador no se repite en público.
- Difusión a redes: manual, fuera de alcance.

### Dónde viven los MP4

Demo: `web/public/pildoras/<id>.mp4` (ignorado por git), servidos por Next en `/pildoras/<id>.mp4`; render con la CLI de HyperFrames (`npx hyperframes render`) en el servidor o el script. Producción (propuesta): el render corre en un trabajo (script, cola o `hyperframes cloud render`), el MP4 se sube a Vercel Blob y `pildoras.mp4` guarda su URL; `PILDORAS_DIR` / `PILDORAS_URL` cambian destino y prefijo sin tocar código.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Que Claude escriba el texto completo con las cifras y verificar después | Una cifra mal copiada se cuela con la misma forma que una buena; separar cifras de texto hace que el error sea imposible y no solo detectable. |
| Voz en off / subtítulos generados | Más superficie para errores (pronunciación de montos, sincronía), más costo, y la mayoría mira sin sonido. Texto en pantalla basta y es accesible. |
| Publicar directo, sin aprobación humana | Texto de un modelo, en nombre de una entidad pública, sobre gasto de una emergencia: la revisión de una persona es parte del producto. |
| Aprobación por `SUPERVISOR` | Mezcla quien cambia las reglas con quien comunica; un rol propio deja la traza clara y no da permisos de más. |
| Mostrar el nombre del proveedor «porque NIT y razón social son públicos» (ADR 0003) | En la API son datos para quien investiga; en un video de difusión masiva, sin contexto, una alerta se lee como acusación. |
| Guardar el estado con `ReplacingMergeTree` | Perdería quién aprobó o rechazó y cuándo; append-only como el libro deja la historia completa. |

## Consecuencias

**Positivas**
- La ciudadanía ve lo que el sistema detuvo, con la cifra exacta del libro y sin nombres.
- Ninguna cifra de una píldora sale de Claude; el riesgo del modelo queda en la redacción, que revisa una persona.
- Toda píldora (y todo rechazo, automático o humano) queda auditada.

**Negativas**
- Generar cuesta una llamada a Claude y un render (decenas de segundos); el botón espera. Producción: cola de trabajos.
- El render local depende de Chrome y FFmpeg en el servidor; en Vercel hace falta render en la nube y Blob.
- La verificación de nombres compara contra los proveedores de la emergencia; un nombre que no esté en `proveedores` no se detectaría (por eso además se bloquean rastros como SAS o NIT, y la persona revisa).

**Riesgos**
- Sin `ANTHROPIC_API_KEY` no se generan píldoras: la app lo dice con un mensaje claro y el resto sigue funcionando.
