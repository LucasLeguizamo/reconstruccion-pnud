// Voz en off de las píldoras con ElevenLabs (ADR 0036). Solo servidor y scripts: la API key nunca llega al navegador.
// Usa /with-timestamps para saber cuánto dura el audio (último carácter alineado) y alargar el video a esa medida sin
// depender de ffprobe. El Locutor es una interfaz para que los tests inyecten uno falso (sin red ni credenciales).
import { VOZ } from "./config.ts";

// tiempos: alineación por carácter que devuelve ElevenLabs (sirve para cambiar de escena y para los subtítulos).
export type Tiempos = { caracteres: string[]; inicio: number[]; fin: number[] };
export type Narracion = { mp3: Uint8Array; duracion_s: number; tiempos?: Tiempos };
export type Locutor = { modelo: string; voz: string; narrar(guion: string): Promise<Narracion> };

const BASE = process.env.ELEVENLABS_BASE_URL ?? "https://api.elevenlabs.io";

type Alineacion = { characters?: string[]; character_start_times_seconds?: number[]; character_end_times_seconds?: number[] };
type RespuestaEleven = { audio_base64?: string; alignment?: Alineacion | null; normalized_alignment?: Alineacion | null };

// Alineación usable: tres listas del mismo largo. Se prefiere `alignment` (sobre el texto enviado, que es el que
// conocemos carácter a carácter); `normalized_alignment` es sobre el texto que ElevenLabs normalizó.
const tiemposDe = (a?: Alineacion | null): Tiempos | undefined => {
  const c = a?.characters, i = a?.character_start_times_seconds, f = a?.character_end_times_seconds;
  return c?.length && i?.length === c.length && f?.length === c.length ? { caracteres: c, inicio: i, fin: f } : undefined;
};

// Si la API no devuelve alineación, estimar por largo (≈ 15 caracteres por segundo en español a velocidad 1).
const estimarDuracion = (guion: string) => guion.length / 15 / VOZ.velocidad;

export function locutorEleven(o: { apiKey: string; voz?: string; fetch?: typeof fetch }): Locutor {
  const voz = o.voz || VOZ.voz_respaldo;
  if (!/^[\w-]{1,64}$/.test(voz)) throw new Error(`ELEVENLABS_VOICE_ID inválido: ${voz}`);
  const pedir = o.fetch ?? fetch;
  return {
    modelo: VOZ.modelo,
    voz,
    async narrar(guion) {
      const url = `${BASE}/v1/text-to-speech/${voz}/with-timestamps?output_format=${VOZ.formato}`;
      const r = await pedir(url, {
        method: "POST",
        headers: { "xi-api-key": o.apiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          text: guion,
          model_id: VOZ.modelo,
          voice_settings: { stability: VOZ.estabilidad, similarity_boost: VOZ.similitud, style: VOZ.estilo, use_speaker_boost: VOZ.refuerzo_locutor, speed: VOZ.velocidad },
        }),
        signal: AbortSignal.timeout(VOZ.tope_ms),
      });
      if (!r.ok) {
        // El detalle de ElevenLabs explica el error (voz inexistente, cuota, key inválida); nunca incluye la key.
        const detalle = (await r.text().catch(() => "")).slice(0, 300);
        throw new Error(`ElevenLabs respondió ${r.status}${detalle ? `: ${detalle}` : ""}`);
      }
      const j = (await r.json()) as RespuestaEleven;
      if (!j.audio_base64) throw new Error("ElevenLabs no devolvió audio");
      const mp3 = Uint8Array.from(Buffer.from(j.audio_base64, "base64"));
      const tiempos = tiemposDe(j.alignment);
      const fines = tiempos?.fin ?? j.normalized_alignment?.character_end_times_seconds ?? [];
      const duracion_s = fines.length ? fines[fines.length - 1] : estimarDuracion(guion);
      return tiempos ? { mp3, duracion_s, tiempos } : { mp3, duracion_s };
    },
  };
}

/** El locutor del entorno, o undefined si no hay ELEVENLABS_API_KEY (la píldora sale muda, como en ADR 0004). */
export function locutorDesdeEntorno(): Locutor | undefined {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) return undefined;
  return locutorEleven({ apiKey, voz: process.env.ELEVENLABS_VOICE_ID?.trim() });
}
