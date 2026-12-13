# ADR-0009: Voz en off de las píldoras con ElevenLabs: la cifra se dice en palabras desde el libro, nunca desde un modelo

**Estado**: Propuesta
**Fecha**: 2026-12-12
**Relacionadas**: [0004](0004-pildoras-de-video-para-la-ciudadania.md) (enmienda la alternativa «Voz en off» que allí se descartó) · [PARAMETROS.md](../PARAMETROS.md) §19

## Contexto

ADR 0004 descartó la voz en off por tres razones: más superficie para errores (sobre todo la **pronunciación de montos**), más costo y que la mayoría mira sin sonido. El equipo quiere sumar las píldoras como vertical de noticias y llevarlas a redes (TikTok, Reels, Shorts), donde el audio es el formato por defecto y donde parte de la población afectada lee con dificultad o no puede leer la pantalla. Una píldora muda en esas redes se salta.

El riesgo de 0004 sigue en pie: si a un modelo de voz se le pasa «$30.000.000», puede decir «treinta punto cero cero cero», «treinta mil», cambiar de idioma o leer «COP». Un monto mal dicho en un video público es tan grave como uno mal escrito.

## Decisión

### La voz lee, no interpreta

- **Guion determinista** (`web/lib/pildoras/guion.ts`): titular, cifra, regla en claro y frase, en ese orden. Las palabras son las que Claude redactó y `verificar.ts` ya aprobó (sin cifras ni nombres, ADR 0004).
- **La cifra la escribe el código en palabras** (`web/lib/pildoras/numeros.ts`): «$30.000.000» → «treinta millones de pesos», con las reglas del español (cien/ciento, veintiún, «de pesos» solo en millones exactos). Sale de `Datos`, igual que la cifra en pantalla; nunca pasa por Claude ni llega a ElevenLabs como dígitos.
- **Defensa en profundidad**: si el guion trae un dígito o se pasa del máximo de caracteres, no se narra.
- No se leen la fecha, el código de la regla ni el desglose: están en pantalla y alargan el audio sin informar más.
- El guion no se guarda: es función pura del texto aprobado y de `datos`, que ya están en la fila de `pildoras`, así que se reconstruye igual para auditar.

### La voz nunca bloquea

- **Opcional**: sin `ELEVENLABS_API_KEY` no hay locutor y la píldora es exactamente la muda de ADR 0004.
- **Si ElevenLabs falla** (red, cuota, voz inexistente, guion largo), la píldora sale muda, queda en BORRADOR y el aviso lo dice en la web y en el script. La voz mejora la píldora; un fallo del proveedor no detiene la comunicación.
- **Mismo flujo de aprobación**: `COMUNICACIONES` aprueba viendo y oyendo el MP4. Quien aprueba escucha lo que se va a publicar.

### Cómo se integra

- `web/lib/pildoras/voz.ts`: cliente de ElevenLabs (`POST /v1/text-to-speech/{voz}/with-timestamps`). La duración se toma del último carácter alineado, sin depender de `ffprobe`. Solo servidor y scripts: la key nunca llega al navegador.
- La plantilla recibe el audio como pista `<audio>` de HyperFrames dentro de la composición, y **el video dura lo que la voz más un margen**, entre la duración de la píldora muda y un tope (PARAMETROS §19).
- El render copia el MP3 a `assets/` del proyecto temporal de HyperFrames; el MP4 final ya trae el audio mezclado.
- La columna `modelo` registra ambos modelos (`claude-… + eleven_…`) cuando hubo voz. Sin cambio de esquema.
- Voz: `ELEVENLABS_VOICE_ID` (una voz en español latinoamericano de la Voice Library); modelo y ajustes en PARAMETROS §19.

### Formato «periódico de papel»

Con voz, la píldora se vuelve una nota corta para redes. La plantilla `web/lib/pildoras/plantilla-papel.ts` reemplaza a la de ADR 0004 en `generar()` (la vieja queda en el código, sin uso), con las mismas reglas: cifras desde `Datos`, texto de Claude escapado y verificado, todo dentro de la franja que no tapan las apps.

- **Estilo de explicador en collage**: papel con grano, cabezote de periódico («Boletín del gasto»), tira rasgada con el titular resaltado con marcador, sello por tipo de hecho (Detenido, Bloqueado, Reabierto…), la cifra en un tiquete con filas (estado, regla, rubro, fecha), la regla en una ficha rayada y el cierre como recorte de periódico con la fuente.
- **Todo dibujado en la plantilla** (CSS y SVG propios): nada de fotos de damnificados ni imágenes generadas que parezcan reales, que confundirían en información pública.
- **Cuatro escenas** que siguen el guion (hook → cifra → regla → cierre). Con voz, cada una entra cuando la voz empieza su parte, según la alineación por carácter de ElevenLabs (`escenas.ts`); sin voz, con tiempos fijos.
- **Subtítulos palabra por palabra** con la palabra activa resaltada, desde la misma alineación: el video se entiende sin sonido.
- Las filas del tiquete y el sello son texto del código, no de Claude.

### Hooks: el gancho de los primeros segundos

- Claude devuelve, además de titular, frase y regla, **tres hooks** con patrones distintos (pregunta, contraste, la cifra como golpe, consecuencia), ordenados del mejor al peor.
- Un hook puede llevar el hueco **`{CIFRA}`**, que llena el código (`web/lib/pildoras/hooks.ts`): en pantalla, la cifra corta y exacta («$30 millones»; completa si acortarla la cambiaría); en la voz, en palabras. Claude sigue sin escribir números: solo sabe si la cifra es un monto o un conteo (`cifra_es` en la entrada), y el hueco solo vale con montos.
- **Cada hook pasa por las mismas reglas** que el resto del texto (sin cifras, sin montos en palabras, sin nombres, sin rastros de empresa), más las propias: el hueco a lo sumo una vez y un largo máximo ya con la cifra puesta.
- Se usa **el primero que pasa**. Si ninguno pasa, el video abre con el titular y el aviso lo dice; un hook nunca detiene la píldora.
- En pantalla el hook es el titular grande y el titular de Claude queda como bajada; la voz abre con el hook.
- Las tres propuestas, la elegida y el texto final quedan en `datos` (`hooks`, `hook_elegido`, `hook`): se audita qué propuso Claude y qué se publicó, sin cambiar el esquema. La API pública expone solo `hook`.
- Pendiente: que `COMUNICACIONES` pueda escoger otro de los tres al aprobar (hoy rechaza y se regenera).

### Píldoras desde SECOP: contratos reales, señales con cautela

Las píldoras del libro hablan de la emergencia simulada. Para informar sobre contrataciones reales se usa lo que ya existe: el índice de contratos de **urgencia manifiesta de SECOP II** (`contratos_observados`, datos abiertos) y las señales de los agentes **C1–C5** (`db/agentes`), que viven en la pseudo-emergencia `observacion`, fuera del libro.

- **Dos formatos** (`web/lib/pildoras/secop.ts`): `SECOP`, una señal abierta sobre un contrato (`evento_id` = id de la alerta, p. ej. `C4:CO1.PCCNTR.123`); y `PANORAMA`, cuánto se contrató por urgencia en los últimos `ventana_panorama_dias` y en qué rubros (`fecha_resumen` = hasta qué día). Sin cambios de esquema: usan los orígenes `EVENTO` y `RESUMEN` de siempre.
- **Las cifras siguen saliendo del código.** La cifra grande es siempre un monto en pesos (el valor del contrato; en C5, el exceso facturado o pagado), así el hook puede usar `{CIFRA}` y la voz la dice en palabras. La cifra propia de cada señal (participación, veces la mediana, contratos seguidos) va como línea del recibo.
- **Qué ve Claude:** qué tipo de señal es, el lugar (municipio y departamento) y el objeto del contrato sin cifras. **No ve** la entidad, el proveedor ni ningún monto. Si el proveedor es persona natural, tampoco el objeto (Ley 1581).
- **Qué muestra el video:** la entidad pública que contrató (`mostrar_entidad`, porque contrata con dinero público y SECOP la publica), el lugar, la fecha de firma y el id del contrato en SECOP. **El proveedor nunca aparece**, y el verificador rechaza el texto que lo nombre.
- **Una señal no es una prueba.** El sello dice «Para revisar», el cierre lleva una nota fija del código («Una señal no es una prueba: es una razón para revisar el expediente en SECOP»), el prompt exige cautela, y `verificar.ts` rechaza en **todas** las píldoras las palabras de acusación (fraude, robo, corrupción, sobrecosto, irregularidad, ilegal…).
- Las genera el script (`scripts/pildoras.ts secop …`) y pasan por la misma cola de aprobación de `COMUNICACIONES`. El vigía (generar solas las señales nuevas) es el paso siguiente.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Pasarle a ElevenLabs la cifra en dígitos con `apply_text_normalization` | La normalización la hace el proveedor y puede cambiar entre versiones del modelo; no se puede probar en los tests. Una función propia sí. |
| Que Claude escriba la cifra en palabras | Rompe la regla central de 0004: ninguna cifra sale de un modelo de lenguaje. |
| Mezclar el audio con FFmpeg después del render | Paso y dependencia extra; HyperFrames ya mezcla las pistas `<audio>` de la composición. |
| Voz clonada de una persona de la entidad | Riesgo de suplantación y de consentimiento. Se usa una voz de biblioteca, identificable como sintética. |
| Bloquear la píldora si falla la voz | Hace depender la comunicación pública de un proveedor externo. |

## Consecuencias

**Positivas**
- La píldora sirve en redes con sonido y para quien no lee la pantalla, sin abrir la puerta a una cifra mal dicha.
- Los montos hablados se prueban en tests (`web/test/voz.test.ts`), igual que la verificación del texto.
- Sin key, nada cambia: la demo y los tests no dependen de ElevenLabs.

**Negativas**
- Una llamada más por píldora (unos segundos) y costo por carácter en ElevenLabs.
- Videos más largos con voz (lo que dure la locución) que sin voz.
- El tono y la pronunciación de nombres de municipios dependen de la voz elegida; se revisan al aprobar.

**Riesgos**
- Divulgar que la voz es sintética: el sello del video y la página `/pildoras` deberían decirlo (pendiente de copy con COMUNICACIONES).
- Términos de uso del proveedor para contenido de entidades públicas: revisar antes de producción.
