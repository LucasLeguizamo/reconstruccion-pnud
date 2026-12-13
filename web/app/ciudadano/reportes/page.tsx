// Reportes ciudadanos (ADR 0037, PARAMETROS §25): elegir proyecto o contrato y tomar o subir evidencia (foto con EXIF,
// video o documento); fecha y hora del servidor y geolocalización automáticas; radicado + hash como comprobante;
// seguimiento por radicado. Las marcas del control antifraude las ve el validador, no quien reporta.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { ciudadanoActual } from "@/lib/ciudadano-sesion.ts";
import { estadoRespuesta } from "@/lib/ciudadano.ts";
import { objetivos as abiertos } from "@/lib/ciudadano-objetivos.ts";
import { cop, emergencia, uno, VISIBLES, type SP } from "@/lib/paneles.ts";
import { Card } from "@/components/ui/card";
import { Encabezado, Sello, Tarjeta, Veredicto, boton, botonSecundario, campo, etiqueta } from "@/components/panel";
import { apelarReporte, reportar, salirCiudadano } from "../acciones";
import { Geo } from "./geo";
import { Enviar } from "@/components/enviar";

const PLAZO_RESPUESTA_H = 48; // PARAMETROS §25: derecho_respuesta_plazo_horas

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Ciudadanía · veeduría" titulo="Reportar lo que viste"
        bajada="Tu reporte entra sin verificar, nadie ve quién lo hizo y el señalado tiene derecho de respuesta. Solo los hallazgos confirmados se publican." />
      <Suspense fallback={<p className="mx-auto max-w-3xl px-4 py-6 text-muted-foreground">Cargando…</p>}><Reportes searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Reportes({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  if (uno(sp.v) === "seguimiento") return <Seguimiento radicado={uno(sp.radicado)} />;
  const yo = await ciudadanoActual();
  const e = await emergencia(sp);
  if (!yo) return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
      <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
      <p>Para reportar hace falta una cuenta verificada con tu cédula y tu celular.</p>
      <div className="flex flex-wrap gap-2"><Link className={boton} href="/ciudadano/login">Ingresar</Link><Link className={botonSecundario} href="/ciudadano/registro">Crear cuenta</Link>
        <Link className={botonSecundario} href="/ciudadano/reportes?v=seguimiento">Seguir un radicado</Link></div>
    </div>
  );
  const [emergencias, objetivos, mios] = await Promise.all([
    q<{ id: string; nombre: string }>(`SELECT id, nombre FROM emergencias FINAL WHERE ${VISIBLES} ORDER BY ts DESC LIMIT 12`),
    abiertos(e),
    q<{ radicado: string; estado: string; hash: string; ts: string; descripcion: string; gravedad: string }>(
      `SELECT radicado, toString(estado) AS estado, hash, toString(ts_servidor) AS ts, descripcion, toString(gravedad) AS gravedad
       FROM reportes_vigentes WHERE ciudadano_id = {c:String} ORDER BY ts_servidor DESC`,
      { c: yo.id }),
  ]);
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>{yo.identidad === "VERIFICADA" ? "Identidad verificada" : "Identidad sin verificar"} · celular {yo.celular_mascara}</span>
        <form action={salirCiudadano}><button className={botonSecundario}>Salir</button></form></div>
      <Tarjeta titulo="Nuevo reporte">
        <form className="mb-2 flex items-end gap-2">
          <label className={`${etiqueta} flex-1`}>Emergencia<select name="e" defaultValue={e} className={campo}>{emergencias.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
          <button className={botonSecundario}>Cambiar</button>
        </form>
        {yo.identidad !== "VERIFICADA" ? (
          <p className="text-sm">Tu cuenta se creó antes de la verificación de identidad. Para reportar, <Link className="underline" href="/ciudadano/registro">creá tu cuenta de nuevo</Link> con tu cédula: la cruzamos con la Registraduría.</p>
        ) : objetivos.length === 0 ? (
          <p className="text-sm">Esta emergencia todavía no tiene proyectos ni contratos abiertos a reportes.</p>
        ) : (
        <form action={reportar} encType="multipart/form-data" className="flex flex-col gap-3">
          <input type="hidden" name="e" value={e} />
          <label className={etiqueta}>Proyecto o contrato<select name="objetivo" required defaultValue={uno(sp.o) || undefined} className={campo}>
            {objetivos.map((o) => <option key={o.id} value={o.id}>{o.tipo === "PROYECTO" ? "Proyecto" : "Contrato"} · {o.nombre.slice(0, 60)}{o.municipio ? ` · ${o.municipio}` : ""} · {cop(o.monto)}</option>)}</select></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={etiqueta}>Tipo<select name="tipo" className={campo}><option value="HALLAZGO">Hallazgo</option><option value="EVIDENCIA">Evidencia de entrega</option><option value="OTRO">Otro</option></select></label>
            <label className={etiqueta}>Gravedad<select name="gravedad" className={campo}><option value="NORMAL">Normal</option><option value="GRAVE">Grave (obra inexistente, riesgo para la vida, fraude)</option></select></label>
          </div>
          <label className={etiqueta}>¿Qué viste?<textarea name="descripcion" required minLength={20} rows={4} className={campo} placeholder="Qué, dónde y cuándo. Sin datos personales de terceros." /></label>
          <fieldset className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
            <legend className="px-1 text-sm font-medium">Evidencia</legend>
            <label className={etiqueta}>Tomar foto ahora (recomendado)
              <input type="file" name="camara" accept="image/*" capture="environment" className={campo} /></label>
            <label className={etiqueta}>O subir foto, video o PDF
              <input type="file" name="evidencia" accept="image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime,video/webm,application/pdf" className={campo} /></label>
            <p className="text-xs text-muted-foreground sm:col-span-2">Una foto tomada en el lugar, con la ubicación del celular activada, es la evidencia más fuerte. Fotos editadas, generadas o de otro lugar pierden peso.</p>
          </fieldset>
          <Geo />
          <p className="text-xs text-muted-foreground">La fecha y la hora las pone el servidor. Recibirás un radicado y un hash como comprobante. Un reporte falso confirmado suspende la cuenta.</p>
          <Enviar className={`${boton} w-full sm:w-auto`} pendiente="Revisando la evidencia…">Enviar reporte</Enviar>
        </form>
        )}
      </Tarjeta>
      {mios.length > 0 && (
        <Tarjeta titulo="Mis reportes">
          {mios.map((m) => (
            <Card key={m.radicado} size="sm" className="space-y-1 px-3">
              <p><Sello estado={m.estado} /> <span className="font-medium">{m.radicado}</span>{m.gravedad === "GRAVE" && <span className="text-xs font-medium text-red-700"> · grave</span>} <span className="text-xs text-muted-foreground">{m.ts.slice(0, 16)}</span></p>
              <p className="text-sm">{m.descripcion}</p>
              <p className="font-mono text-xs break-all text-muted-foreground">hash {m.hash}</p>
              {m.estado === "DESCARTADO" && (
                <form action={apelarReporte} className="mt-2 grid gap-2 rounded-lg border border-dashed p-2 sm:grid-cols-[1fr_170px_auto] sm:items-end">
                  <input type="hidden" name="radicado" value={m.radicado} />
                  <label className={etiqueta}>Apelar ante segunda instancia<input name="motivo" required minLength={15} className={campo} placeholder="Por qué no debió descartarse" /></label>
                  <label className={etiqueta}>Instancia<select name="instancia" className={campo}><option value="CONTRALORIA">Contraloría</option>
                    <option value="PROCURADURIA">Procuraduría</option><option value="VEEDURIA">Veeduría</option></select></label>
                  <button className={botonSecundario}>Apelar</button>
                </form>
              )}
            </Card>
          ))}
        </Tarjeta>
      )}
    </div>
  );
}

// Seguimiento público por radicado: estado, hash y si el señalado respondió. Nunca quién reportó.
async function Seguimiento({ radicado }: { radicado: string }) {
  const [r] = radicado ? await q<{ id: string; radicado: string; estado: string; hash: string; ts: string; respondio: number }>(
    `SELECT r.id AS id, r.radicado AS radicado, toString(r.estado) AS estado, r.hash AS hash, toString(r.ts_servidor) AS ts, ifNull(x.n, 0) > 0 AS respondio
     FROM (SELECT * FROM reportes_vigentes WHERE radicado = {r:String}) AS r
     LEFT JOIN (SELECT reporte_id, count() AS n FROM respuestas_reporte GROUP BY reporte_id) AS x ON x.reporte_id = r.id`, { r: radicado }) : [];
  // eslint-disable-next-line react-hooks/purity -- página dinámica: se renderiza en cada pedido, la hora es la del pedido
  const resp = r ? estadoRespuesta(r.ts.replace(" ", "T") + "Z", !!r.respondio, Date.now(), PLAZO_RESPUESTA_H) : null;
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-6">
      <Tarjeta titulo="Seguir un radicado">
        <form className="flex items-end gap-2"><input type="hidden" name="v" value="seguimiento" />
          <label className={`${etiqueta} flex-1`}>Radicado<input name="radicado" defaultValue={radicado} required placeholder="RC-20261212-ABC123" className={campo} /></label>
          <button className={boton}>Buscar</button></form>
        {radicado && !r && <p className="text-sm text-red-700">No hay un reporte con ese radicado.</p>}
        {r && (
          <div className="space-y-1 text-sm">
            <p><Sello estado={r.estado} /> <strong>{r.radicado}</strong> · recibido {r.ts.slice(0, 16)} (hora del servidor, UTC)</p>
            <p className="font-mono text-xs break-all">hash {r.hash}</p>
            <p>Derecho de respuesta: {resp === "RESPONDIO" ? "el señalado respondió" : resp === "NO_RESPONDIO" ? "no respondió en el plazo" : "en plazo"}</p>
          </div>
        )}
      </Tarjeta>
    </div>
  );
}
