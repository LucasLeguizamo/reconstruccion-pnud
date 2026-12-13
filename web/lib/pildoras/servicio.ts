// Ensambla las dependencias reales (API pública, Claude, HyperFrames, ClickHouse) y la decisión de aprobar/rechazar.
// Solo servidor y scripts. Sin ANTHROPIC_API_KEY, depsReales() lanza SinCredencial con el mensaje de qué hacer.
// Sin ELEVENLABS_API_KEY no hay locutor y las píldoras salen mudas (ADR 0009).
import { insertarEstado, leerPildora, type Pildora } from "./almacen.ts";
import { redactorClaude } from "./claude.ts";
import { transicion, type Decision } from "./estados.ts";
import { fuentePublica } from "./fuente.ts";
import type { Deps } from "./generar.ts";
import { renderizarMp4 } from "./render.ts";
import { locutorDesdeEntorno } from "./voz.ts";
import { adjuntosSonido } from "./sonido.ts";
import { enCola } from "../libro.ts";

export const depsReales = (): Deps => ({
  fuente: fuentePublica, redactor: redactorClaude(), renderizar: renderizarMp4, insertar: insertarEstado, locutor: locutorDesdeEntorno(),
  sonidos: adjuntosSonido(),
});

export type Veredicto = { ok: true; pildora: Pildora } | { ok: false; regla: string; motivo: string; pildora?: Pildora };

// Aprobar o rechazar un BORRADOR. El permiso (rol COMUNICACIONES) lo exige la server action con exigir();
// aquí se valida el estado y la separación de funciones (quien generó no decide).
// En cola por píldora: dos decisiones simultáneas no pueden pasar ambas desde BORRADOR.
export const decidir = (id: string, decision: Decision, quien: string, motivo: string): Promise<Veredicto> =>
  enCola(`pildora:${id}`, () => decidirYa(id, decision, quien, motivo));

async function decidirYa(id: string, decision: Decision, quien: string, motivo: string): Promise<Veredicto> {
  const p = await leerPildora(id);
  if (!p) return { ok: false, regla: "ESTADO", motivo: `la píldora ${id} no existe` };
  const no = transicion(p, decision, quien, motivo);
  if (no) return { ok: false, ...no, pildora: p };
  const { ts: _ts, creada_ts: _c, ...fila } = p; // eslint-disable-line @typescript-eslint/no-unused-vars
  await insertarEstado({ ...fila, estado: decision, usuario: quien, motivo: motivo.trim() });
  return { ok: true, pildora: { ...p, estado: decision, usuario: quien, motivo } };
}
