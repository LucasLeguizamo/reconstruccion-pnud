// Formato y modelo de las píldoras. Copia de docs/PARAMETROS.md §19 (configuración de la app, no filas de
// `parametros`: no cambian reglas de gasto, solo cómo se cuenta lo que ya pasó). Si cambiás un valor, cambialo allá.
export const PILDORA = {
  duracion_s: 8,
  ancho: 1080,
  alto: 1920,
  fps: 30,
  modelo: "claude-sonnet-5-5",
  esfuerzo: "low",
  max_tokens: 1024,
  max_caracteres: { titular: 60, frase: 140, regla_en_claro: 90, hook: 70 }, // hook: ya con la cifra puesta
  sello: "Datos del libro · /api/v1",
  zona_horaria: "America/Bogota", // el «día» del resumen diario
} as const;

// Voz en off con ElevenLabs (ADR 0009). Copia de docs/PARAMETROS.md §19. Opcional: sin ELEVENLABS_API_KEY la píldora
// sale muda, como antes. La voz se elige con ELEVENLABS_VOICE_ID (una voz en español de la Voice Library); el valor de
// aquí es solo el respaldo para que la demo no falle si falta.
export const VOZ = {
  proveedor: "elevenlabs",
  modelo: "eleven_multilingual_v2",
  voz_respaldo: "JBFqnCBsd6RMkjVDRZzb",
  formato: "mp3_44100_128",
  estabilidad: 0.45, // más baja = entonación más viva (por debajo de ≈ 0,35 empieza a sonar inestable)
  similitud: 0.8,
  estilo: 0.2, // exageración del estilo de la voz: un poco, para que no suene a lectura plana
  velocidad: 1.2, // ritmo de video corto (1,2 es el máximo de ElevenLabs)
  refuerzo_locutor: true, // use_speaker_boost: más parecido a la voz original
  max_caracteres_guion: 400, // ≈ 18-20 s de voz a velocidad 1,2; más largo = sin voz y con aviso
  margen_final_s: 0.5, // el video dura lo que la voz + este margen
  duracion_max_s: 30,
  tope_ms: 60_000, // espera máxima de la llamada a ElevenLabs
} as const;

// Plantilla «periódico de papel» (plantilla-papel.ts): cuatro escenas que siguen el guion (hook, cifra, regla, cierre),
// cabezote fijo y subtítulos palabra por palabra cuando hay voz. Copia de docs/PARAMETROS.md §19.
export const PAPEL = {
  duracion_muda_s: 11, // sin voz: duración total…
  inicios_mudos_s: [0, 2.2, 5.2, 8.2], // …y cuándo entra cada escena
  duracion_min_con_voz_s: 8, // con voz: lo que dure la voz + VOZ.margen_final_s, entre este mínimo y VOZ.duracion_max_s
  adelanto_escena_s: 0.1, // la escena entra un poco antes de que la voz empiece su parte
  palabras_por_subtitulo: 3,
  marca_demo: true, // las píldoras del libro (no SECOP) llevan «DEMO · datos simulados»: la emergencia es de demostración // palabras por bloque de subtítulo (también corta en puntuación)
  cabezote: "Boletín del gasto",
  edicion: "Edición ciudadana",
  presentador: true, // el «Tigre Vigía» (tigre.ts) presenta la noticia en un lugar distinto según el estilo
  presentador_nombre: "Tigre Vigía",
  presentador_zoom_escena: 0.72, // con presentador, la tarjeta se reduce para dejarle la parte de abajo
} as const;

// Píldoras desde SECOP II (ADR 0009, «Píldoras desde SECOP»). Copia de docs/PARAMETROS.md §19.
export const PILDORA_SECOP = {
  emergencia: "observacion", // la pseudo-emergencia de los agentes C1–C5 (lib/publico/datos.ts OBSERVACION)
  mostrar_entidad: true, // la entidad pública que contrata aparece en el tiquete; el proveedor nunca
  max_caracteres_objeto: 160, // objeto del contrato que ve Claude, ya sin cifras
  max_caracteres_objeto_pantalla: 120, // «Qué se compró» en el video (escena 2), cortado en palabra
  ventana_panorama_dias: 30,
  orden_reglas: ["C5", "C4", "C3", "C1", "C2"], // qué señales se proponen primero como píldora
} as const;

// Vigía (ADR 0009, «El vigía»): cada ronda busca hechos nuevos sin píldora y las genera como BORRADOR. Copia de PARAMETROS §19.
// Cada píldora gasta una llamada a Claude (y a ElevenLabs si hay voz): por eso hay topes por ronda.
// Música y efectos (ADR 0009). Volúmenes de 0 a 1 en la mezcla del MP4; con voz, la música baja para no taparla.
export const SONIDO = {
  musica_con_voz: 0.12,
  musica_sin_voz: 0.35,
  efectos: 0.6,
} as const;

export const VIGIA = {
  cada_min: 15, // cada cuánto corre una ronda con --cada
  max_por_ronda: 5, // píldoras generadas por ronda, en total
  max_secop_por_ronda: 2, // de esas, cuántas pueden ser señales de SECOP (para no tapar las de la emergencia)
  ventana_eventos_h: 48, // solo hechos del libro de las últimas N horas (la primera corrida no regenera toda la historia)
  reintentos_verificador: 2, // si el verificador rechazó N veces el texto de un hecho, el vigía no lo vuelve a intentar
  hora_resumen: 20, // desde esta hora (Colombia) se genera el resumen del día y el panorama de SECOP
} as const;
