// Adaptador server-only de System One (Jev de TypeSafe o Snap de SubQ, mismo contrato), docs/JEV.md y PARAMETROS §15. fetch del runtime, sin SDK:
// el contrato REST es un POST. Key en TYPESAFE_API_KEY o JEV_KEY (nunca NEXT_PUBLIC_, nunca en logs ni respuestas).
// Modelo fijado por TYPESAFE_MODEL; sin él, la versión verificada al integrar (no el alias móvil jev-latest).
// ponytail: un solo intento extra ante 429/5xx/red (jev_intentos_max = 2); cola y presupuesto de tokens cuando haya
// llamadas concurrentes en la app (hoy solo las corre el arnés, secuencial).

export const MODELO_FIJADO = "jev-1.14.0"; // lo que devolvió jev-latest el 2026-12-12

// Mismo contrato System One en dos proveedores: TypeSafe (Jev) y SubQ (Snap). Se elige con JEV_PROVEEDOR o la opción
// `proveedor`; el modelo se fija por proveedor (versiones, no alias móviles) para que los informes sean comparables.
export const PROVEEDORES = {
  typesafe: { url: "https://api.typesafe.ai/v1/systemone", key: () => process.env.TYPESAFE_API_KEY ?? process.env.JEV_KEY, modelo: () => process.env.TYPESAFE_MODEL ?? MODELO_FIJADO },
  subq: { url: "https://api.subq.ai/v1/systemone", key: () => process.env.SUBQ_API_KEY ?? process.env.SUBQ_KEY, modelo: () => process.env.SUBQ_MODEL ?? "subq-snap-1.3" },
} as const;
export type Proveedor = keyof typeof PROVEEDORES;
export const TIMEOUT_MS = 10_000; // jev_timeout_ms
export const INTENTOS_MAX = 2; // jev_intentos_max
export const BACKOFF_BASE_MS = 1_000; // jev_backoff_base_ms
export const PROB_SUMA_TOLERANCIA = 0.01; // jev_prob_suma_tolerancia

export type Pregunta =
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  | { type: "noul"; instructions: string };
export type RespuestaChoice = { type: "choice"; choice: string; confidence: number; probabilities: Record<string, number> };
export type RespuestaNoul = { type: "noul"; noul: number };
export type Respuesta = RespuestaChoice | RespuestaNoul;
export type Resultado = {
  modelo_pedido: string;
  modelo: string;
  answers: Record<string, Respuesta>;
  usage: { input_tokens: number; output_tokens: number };
  latencia_ms: number;
};

export class ErrorJev extends Error {
  status?: number;
  constructor(msg: string, status?: number) { super(msg); this.status = status; }
}

const finito01 = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1;

// Valida que cada pregunta tenga respuesta del tipo pedido, opción permitida y probabilidades sanas. Respuesta parcial = error.
export function validar(preguntas: Record<string, Pregunta>, body: unknown): Pick<Resultado, "modelo" | "answers" | "usage"> {
  const b = body as { model?: unknown; answers?: Record<string, Respuesta>; usage?: Resultado["usage"] };
  if (typeof b?.model !== "string" || !b.answers || !b.usage) throw new ErrorJev("respuesta sin model/answers/usage");
  for (const [id, q] of Object.entries(preguntas)) {
    const a = b.answers[id];
    if (!a || a.type !== q.type) throw new ErrorJev(`pregunta «${id}» sin respuesta ${q.type}`);
    if (a.type === "noul") { if (!finito01(a.noul)) throw new ErrorJev(`«${id}»: noul fuera de [0,1]`); continue; }
    const opciones = Object.keys((q as Extract<Pregunta, { type: "choice" }>).criteria);
    if (!opciones.includes(a.choice)) throw new ErrorJev(`«${id}»: opción «${a.choice}» no permitida`);
    if (!finito01(a.confidence)) throw new ErrorJev(`«${id}»: confidence fuera de [0,1]`);
    const ps = opciones.map((o) => a.probabilities?.[o]);
    if (!ps.every(finito01)) throw new ErrorJev(`«${id}»: probabilidades incompletas o fuera de rango`);
    const suma = (ps as number[]).reduce((s, p) => s + p, 0);
    if (Math.abs(suma - 1) > PROB_SUMA_TOLERANCIA) throw new ErrorJev(`«${id}»: probabilidades suman ${suma.toFixed(3)}`);
  }
  return { modelo: b.model, answers: b.answers, usage: b.usage };
}

const reintentable = (s: number) => s === 429 || s === 529 || s >= 500;

export async function preguntar(
  state: unknown,
  questions: Record<string, Pregunta>,
  opts: { proveedor?: Proveedor; key?: string; model?: string; fetcher?: typeof fetch; timeoutMs?: number } = {},
): Promise<Resultado> {
  const prov = PROVEEDORES[opts.proveedor ?? (process.env.JEV_PROVEEDOR as Proveedor) ?? "typesafe"];
  if (!prov) throw new ErrorJev(`proveedor desconocido: ${opts.proveedor ?? process.env.JEV_PROVEEDOR}`);
  const { key = prov.key(), model = prov.modelo(), fetcher = fetch, timeoutMs = TIMEOUT_MS } = opts;
  if (!key) throw new ErrorJev(`System One desactivado: falta la key de ${prov.url}`);
  const t0 = performance.now();
  let ultimo: ErrorJev | undefined;
  for (let intento = 1; intento <= INTENTOS_MAX; intento++) {
    if (intento > 1) await new Promise((r) => setTimeout(r, BACKOFF_BASE_MS * (1 + Math.random())));
    let res: Response;
    try {
      res = await fetcher(prov.url, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ model, state, questions }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) { ultimo = new ErrorJev(`red/timeout: ${(e as Error).name}`); continue; }
    if (res.ok) return { modelo_pedido: model, ...validar(questions, await res.json()), latencia_ms: Math.round(performance.now() - t0) };
    ultimo = new ErrorJev(`HTTP ${res.status}`, res.status); // el cuerpo no se propaga: puede reflejar el estado enviado
    if (!reintentable(res.status)) break; // 400/401/413/415/422: corregir entrada o config, no reintentar
  }
  throw ultimo!;
}
