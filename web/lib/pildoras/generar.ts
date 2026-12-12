// Generar una píldora: hecho del libro (vía la API pública, ya redactado) → Claude redacta → verificación de cifras y
// nombres → render MP4 → BORRADOR en `pildoras`. Si la verificación falla, queda RECHAZADA por «verificador» con el
// motivo y sin MP4 (regla 5: lo que el sistema bloquea también se registra).
// Todo lo que toca red o disco entra por `Deps`, así los tests usan fuentes, redactor y renderizador falsos.
import { datosDeEvento, datosDeResumen, numerosDe, type Datos, type DiaLibro, type EntradaClaude, type EventoPublico } from "./hechos.ts";
import { htmlPildora } from "./plantilla.ts";
import { verificarTexto, type TextoClaude } from "./verificar.ts";
import type { Redactor } from "./claude.ts";
import type { Renderizador } from "./render.ts";
import { filaNueva, type Fila, type Pildora } from "./almacen.ts";

export type Fuente = {
  evento(e: string, id: string): Promise<EventoPublico | undefined>;
  rechazosConRegla(e: string, regla: string): Promise<number>;
  disponibleDespues(e: string, rubro: string, ts: string): Promise<number>;
  dia(e: string, fecha: string): Promise<DiaLibro>;
  proveedores(e: string): Promise<{ nit: string; razon_social: string }[]>;
  existente(e: string, clave: { evento_id?: string; fecha_resumen?: string }): Promise<Pildora | undefined>;
};

export type Deps = { fuente: Fuente; redactor: Redactor; renderizar: Renderizador; insertar: (f: Fila) => Promise<void>; nuevoId?: () => string };

export type Pedido = { emergencia_id: string; generada_por: string } & ({ evento_id: string } | { fecha: string });

export type Resultado =
  | { ok: true; id: string; estado: "BORRADOR"; mp4: string; repetida?: boolean }
  | { ok: false; id?: string; motivo: string; problemas?: string[] };

const VERIFICADOR = "verificador";

export async function generar(p: Pedido, d: Deps): Promise<Resultado> {
  const e = p.emergencia_id;
  const clave = "evento_id" in p ? { evento_id: p.evento_id } : { fecha_resumen: p.fecha };
  if ("fecha" in p && !/^\d{4}-\d{2}-\d{2}$/.test(p.fecha)) return { ok: false, motivo: `fecha inválida: ${p.fecha} (AAAA-MM-DD)` };
  const previa = await d.fuente.existente(e, clave);
  if (previa && previa.estado !== "RECHAZADA") return { ok: true, id: previa.id, estado: "BORRADOR", mp4: previa.mp4, repetida: true };

  let datos: Datos, entrada: EntradaClaude;
  if ("evento_id" in p) {
    const ev = await d.fuente.evento(e, p.evento_id);
    if (!ev) return { ok: false, motivo: `el evento ${p.evento_id} no existe en ${e}` };
    const ctx = {
      rechazos_misma_regla: ev.tipo === "RECHAZO" && !Number(ev.monto) ? await d.fuente.rechazosConRegla(e, ev.regla) : undefined,
      disponible_despues: ev.tipo === "DESBLOQUEO" ? await d.fuente.disponibleDespues(e, ev.rubro, ev.ts) : undefined,
    };
    try { ({ datos, entrada } = datosDeEvento(e, ev, ctx)); } catch (err) { return { ok: false, motivo: (err as Error).message }; }
  } else {
    ({ datos, entrada } = datosDeResumen(e, p.fecha, await d.fuente.dia(e, p.fecha)));
  }

  const texto: TextoClaude = await d.redactor.redactar(entrada);
  const proveedores = await d.fuente.proveedores(e);
  const problemas = verificarTexto(texto, { numeros: numerosDe(datos), proveedores });
  const id = d.nuevoId?.() ?? crypto.randomUUID();
  const base = { id, emergencia_id: e, origen: ("evento_id" in p ? "EVENTO" : "RESUMEN") as Fila["origen"], ...clave,
    generada_por: p.generada_por, texto, datos, modelo: d.redactor.modelo };
  if (problemas.length) {
    // Se registra el borrador que no pasó y su rechazo automático: el texto de Claude queda para auditar, sin MP4.
    await d.insertar(filaNueva({ ...base, estado: "BORRADOR", usuario: p.generada_por }));
    const motivo = `Verificación automática: ${problemas.join("; ")}`;
    await d.insertar(filaNueva({ ...base, estado: "RECHAZADA", usuario: VERIFICADOR, motivo }));
    return { ok: false, id, motivo, problemas };
  }
  const mp4 = await d.renderizar(htmlPildora(datos, texto), id);
  await d.insertar(filaNueva({ ...base, estado: "BORRADOR", usuario: p.generada_por, mp4 }));
  return { ok: true, id, estado: "BORRADOR", mp4 };
}
