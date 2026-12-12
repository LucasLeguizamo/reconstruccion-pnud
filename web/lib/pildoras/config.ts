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
  max_caracteres: { titular: 60, frase: 140, regla_en_claro: 90 },
  sello: "Datos del libro · /api/v1",
  zona_horaria: "America/Bogota", // el «día» del resumen diario
} as const;
