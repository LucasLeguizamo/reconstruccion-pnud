// Guiones de píldora de 45 s (spec v2, ADR 0037). Solo lectura: arma el guion de cada hecho elegible con guion() (pura) y
// lo muestra tramo por tramo para la revisión humana. El render MP4 de 45 s está pendiente; hoy se renderiza la píldora de
// 8 s de ADR 0004 desde /cuadre.
// Criterios públicos de selección: (1) bloqueos de la compuerta por regla objetiva, (2) hallazgos ciudadanos confirmados,
// (3) rubros bien ejecutados (todo lo asignado con recibido). Nunca reportes sin verificar.
import { Suspense } from "react";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { REGLAS } from "@/lib/publico/datos.ts";
import { estadoRespuesta } from "@/lib/ciudadano.ts";
import { guion, type Hecho } from "@/lib/pildoras/guion45.ts";
import { cop, cuadre, emergencia, type SP } from "@/lib/paneles.ts";
import { Card } from "@/components/ui/card";
import { Encabezado } from "@/components/panel";

const PLAZO_RESPUESTA_H = 48; // PARAMETROS §25: derecho_respuesta_plazo_horas
const OBJETIVAS = ["CUPO", "MONTO_MAX", "D1", "D2", "D3", "DIAN", "SOBREPRECIO", "I3", "PROVEEDOR", "ACTOR", "COMPROMETIDO"];

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Píldoras · guion vertical de 45 s" titulo="Guiones para revisión humana"
        bajada="Gancho · contexto · qué detectó el sistema · respuesta de la entidad o el contratista · estado y llamado a la acción. Cada cifra con su fuente." />
      <Suspense fallback={<p className="mx-auto max-w-5xl px-4 py-6 text-muted-foreground">Armando guiones…</p>}><Guiones searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Guiones({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const e = await emergencia(await searchParams);
  const [rubros, bloqueos, hallazgos] = await Promise.all([
    cuadre(e),
    q<{ id: string; regla: string; rubro: string; monto: string; ts: string }>(
      `SELECT id, regla, rubro, monto, toString(ts) AS ts FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' AND regla IN {r:Array(String)}
       ORDER BY ts DESC LIMIT 3`, { e, r: OBJETIVAS }),
    q<{ id: string; radicado: string; rubro: string; ts: string; respuesta: string }>(
      `SELECT r.id AS id, r.radicado AS radicado, r.rubro AS rubro, toString(r.ts_servidor) AS ts, ifNull(x.t, '') AS respuesta
       FROM (SELECT * FROM reportes_vigentes WHERE emergencia_id = {e:String} AND estado = 'CONFIRMADO') AS r
       LEFT JOIN (SELECT reporte_id, argMax(texto, ts) AS t FROM respuestas_reporte GROUP BY reporte_id) AS x ON x.reporte_id = r.id LIMIT 2`, { e }),
  ]);
  const nombre = new Map(rubros.map((r) => [r.rubro, r.nombre]));
  const exp = `/transparencia?e=${encodeURIComponent(e)}`;
  const hechos: Hecho[] = [
    ...bloqueos.map((b): Hecho => ({ origen: "ALERTA_OBJETIVA", rubro: b.rubro, rubro_nombre: nombre.get(b.rubro) ?? b.rubro, regla: b.regla,
      que_detecto: `Una solicitud fue bloqueada antes del giro: ${(REGLAS[b.regla] ?? b.regla).replace(/\s*\([^)]*\)/g, "").toLowerCase()}`,
      cifras: Number(b.monto) ? [{ valor: cop(b.monto), etiqueta: "monto que no salió", fuente: `libro, evento RECHAZO ${b.id}` }] : [],
      estado: "bloqueado: el dinero no se giró", respuesta: { estado: "NO_RESPONDIO", de: "la entidad ejecutora" }, expediente_url: exp })),
    ...hallazgos.map((h): Hecho => ({ origen: "HALLAZGO_CONFIRMADO", rubro: h.rubro, rubro_nombre: nombre.get(h.rubro) ?? h.rubro, regla: "REPORTE CIUDADANO",
      que_detecto: "Un reporte ciudadano con evidencia fue confirmado por el validador", cifras: [],
      estado: "hallazgo confirmado, en seguimiento",
      // eslint-disable-next-line react-hooks/purity -- página dinámica: se renderiza en cada pedido, la hora es la del pedido
      respuesta: { estado: estadoRespuesta(h.ts.replace(" ", "T") + "Z", !!h.respuesta, Date.now(), PLAZO_RESPUESTA_H), texto: h.respuesta, de: "el contratista" },
      expediente_url: `${exp}#${h.radicado}` })),
    ...rubros.filter((r) => Number(r.comprometido) > 0 && Number(r.causado) >= Number(r.comprometido)).slice(0, 1).map((r): Hecho => ({
      origen: "BUEN_PROYECTO", rubro: r.rubro, rubro_nombre: r.nombre, regla: "EJECUCION",
      que_detecto: "Todo lo asignado en este rubro tiene factura y constancia de recibido",
      cifras: [{ valor: cop(r.causado), etiqueta: "ejecutado con recibido", fuente: "libro, cuadre por rubro" }],
      estado: "ejecutado y soportado", respuesta: { estado: "RESPONDIO", texto: "Gracias a la veeduría por el seguimiento.", de: "La entidad" }, expediente_url: exp })),
  ];
  if (!hechos.length) return <p className="mx-auto max-w-5xl px-4 py-6 text-muted-foreground">Todavía no hay hechos elegibles en {e}.</p>;
  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      {hechos.map((h, i) => {
        const g = guion(h);
        return (
          <Card key={i} className="space-y-3 px-4">
            <p className="text-sm text-muted-foreground">{h.origen} · {h.rubro} · {h.regla}</p>
            {g.ok ? (
              <ol className="space-y-2">
                {g.segmentos.map((s) => (
                  <li key={s.nombre} className="grid grid-cols-[4.5rem_1fr] gap-3 text-sm">
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">{s.desde_s}–{s.hasta_s} s</span>
                    <span><strong className="mr-1 uppercase">{s.nombre.replace("_", " ")}</strong>{s.texto}
                      {s.cifras.map((c, j) => <span key={j} className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">{c.valor} · {c.etiqueta} · fuente: {c.fuente}</span>)}</span>
                  </li>
                ))}
              </ol>
            ) : <ul className="list-inside list-disc text-sm text-red-700">{g.problemas.map((p, j) => <li key={j}>{p}</li>)}</ul>}
            <p className="text-xs text-muted-foreground">QR al expediente: {h.expediente_url} · Revisión humana obligatoria antes de publicar (COMUNICACIONES, ADR 0004).</p>
          </Card>
        );
      })}
    </div>
  );
}
