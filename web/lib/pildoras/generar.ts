// Generar una píldora: hecho del libro (vía la API pública, ya redactado) → Claude redacta → verificación de cifras y
// nombres → voz en off opcional (ADR 0036) → render MP4 con la plantilla de papel → BORRADOR en `pildoras`. Si la verificación falla, queda RECHAZADA por «verificador» con el
// motivo y sin MP4 (regla 5: lo que el sistema bloquea también se registra).
// Todo lo que toca red o disco entra por `Deps`, así los tests usan fuentes, redactor y renderizador falsos.
import { datosDeEvento, datosDeResumen, numerosDe, type Datos, type DiaLibro, type EntradaClaude, type EventoPublico } from "./hechos.ts";
import { htmlPapel, type VozPapel } from "./plantilla-papel.ts";
import { guionNarrado } from "./guion.ts";
import { elegirHook } from "./hooks.ts";
import { PILDORA_SECOP } from "./config.ts";
import { datosDePanorama, datosDeSecop, type AlertaSecop, type PanoramaSecop } from "./secop.ts";
import type { Locutor } from "./voz.ts";
import { verificarTexto, type TextoClaude } from "./verificar.ts";
import type { Redactor } from "./claude.ts";
import type { Adjunto, Renderizador } from "./render.ts";
import { filaNueva, type Fila, type Pildora } from "./almacen.ts";

export type Fuente = {
  evento(e: string, id: string): Promise<EventoPublico | undefined>;
  rechazosConRegla(e: string, regla: string): Promise<number>;
  disponibleDespues(e: string, rubro: string, ts: string): Promise<number>;
  dia(e: string, fecha: string): Promise<DiaLibro>;
  proveedores(e: string): Promise<{ nit: string; razon_social: string }[]>;
  existente(e: string, clave: { evento_id?: string; fecha_resumen?: string }): Promise<Pildora | undefined>;
  // Solo para la emergencia de observación (SECOP II): una señal abierta con su contrato, y el panorama de N días.
  secop?(alerta_id: string): Promise<AlertaSecop | undefined>;
  panorama?(hasta: string, dias: number): Promise<PanoramaSecop>;
};

// locutor: opcional. Sin él (sin ELEVENLABS_API_KEY) la píldora sale muda, como en ADR 0004.
export type Deps = {
  fuente: Fuente; redactor: Redactor; renderizar: Renderizador; insertar: (f: Fila) => Promise<void>; nuevoId?: () => string;
  locutor?: Locutor;
  sonidos?: Adjunto[]; // música y efectos (sonido.ts); sin ellos la píldora sale sin música
};

export type Pedido = { emergencia_id: string; generada_por: string } & ({ evento_id: string } | { fecha: string });

export type Resultado =
  | { ok: true; id: string; estado: "BORRADOR"; mp4: string; repetida?: boolean; voz?: boolean; aviso?: string }
  | { ok: false; id?: string; motivo: string; problemas?: string[] };

const VERIFICADOR = "verificador";

export async function generar(p: Pedido, d: Deps): Promise<Resultado> {
  const e = p.emergencia_id;
  const clave = "evento_id" in p ? { evento_id: p.evento_id } : { fecha_resumen: p.fecha };
  if ("fecha" in p && !/^\d{4}-\d{2}-\d{2}$/.test(p.fecha)) return { ok: false, motivo: `fecha inválida: ${p.fecha} (AAAA-MM-DD)` };
  const previa = await d.fuente.existente(e, clave);
  if (previa && previa.estado !== "RECHAZADA") return { ok: true, id: previa.id, estado: "BORRADOR", mp4: previa.mp4, repetida: true };

  let datos: Datos, entrada: EntradaClaude;
  let prohibidos: { nit: string; razon_social: string }[] | undefined; // SECOP: el proveedor del contrato, que el texto no puede nombrar
  if (e === PILDORA_SECOP.emergencia) {
    // Observación externa (secop.ts): evento_id = id de la alerta (p. ej. «C4:CO1.PCCNTR.123»), fecha = panorama.
    if (!d.fuente.secop || !d.fuente.panorama) return { ok: false, motivo: "esta fuente no lee SECOP" };
    try {
      if ("evento_id" in p) {
        const a = await d.fuente.secop(p.evento_id);
        if (!a) return { ok: false, motivo: `la señal ${p.evento_id} no existe o ya no está abierta` };
        ({ datos, entrada, prohibidos } = datosDeSecop(a));
      } else {
        ({ datos, entrada } = datosDePanorama(await d.fuente.panorama(p.fecha, PILDORA_SECOP.ventana_panorama_dias)));
        prohibidos = [];
      }
    } catch (err) { return { ok: false, motivo: (err as Error).message }; }
  } else if ("evento_id" in p) {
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
  const proveedores = prohibidos ?? await d.fuente.proveedores(e);
  const permitido = { numeros: numerosDe(datos), proveedores };
  const problemas = verificarTexto(texto, permitido);
  // Hook (ADR 0036): el primero de los tres que pasa la verificación; las tres propuestas quedan en `datos` para auditar.
  // Si el texto base no pasó, igual se guardan las propuestas con la fila rechazada.
  const hook = problemas.length ? { hooks: texto.hooks ?? [] } : elegirHook(texto.hooks, datos, permitido);
  datos = { ...datos, ...hook };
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
  // Voz en off (ADR 0036): lee el texto ya verificado y la cifra en palabras. Si falla (red, cuota, guion largo), la
  // píldora sale muda y el aviso lo dice: la voz mejora la píldora, nunca la bloquea.
  let audio: VozPapel | undefined, adjuntos: Adjunto[] = [];
  const avisos: string[] = [];
  if (hook.hooks?.length && (hook as { hook_elegido?: number }).hook_elegido === -1)
    avisos.push("Ningún hook pasó la verificación: el video abre con el titular");
  if (d.locutor) {
    try {
      const narracion = await d.locutor.narrar(guionNarrado(datos, texto));
      audio = { src: "./assets/voz.mp3", duracion_s: narracion.duracion_s, tiempos: narracion.tiempos };
      adjuntos = [{ nombre: "voz.mp3", datos: narracion.mp3 }];
    } catch (err) {
      avisos.push(`Sin voz en off: ${(err as Error).message}`);
    }
  }
  const modelo = audio && d.locutor ? `${d.redactor.modelo} + ${d.locutor.modelo}` : d.redactor.modelo;
  const sonido = !!d.sonidos?.length;
  const mp4 = await d.renderizar(htmlPapel(datos, texto, audio, sonido), id, [...(d.sonidos ?? []), ...adjuntos]);
  await d.insertar(filaNueva({ ...base, modelo, estado: "BORRADOR", usuario: p.generada_por, mp4 }));
  return { ok: true, id, estado: "BORRADOR", mp4, ...(audio ? { voz: true } : {}), ...(avisos.length ? { aviso: avisos.join(". ") } : {}) };
}
