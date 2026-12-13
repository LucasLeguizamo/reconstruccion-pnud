// Reportes ciudadanos (ADR 0029): elegir contrato o proyecto y subir evidencia (foto con EXIF, video o documento); fecha
// y hora del servidor y geolocalización automáticas; radicado + hash como comprobante; seguimiento por radicado.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { ciudadanoActual } from "@/lib/ciudadano-sesion.ts";
import { estadoRespuesta } from "@/lib/ciudadano.ts";
import { cop, emergencia, uno, type SP } from "@/lib/paneles.ts";
import { Card } from "@/components/ui/card";
import { Encabezado, Sello, Tarjeta, Veredicto, boton, botonSecundario, campo, etiqueta } from "@/components/panel";
import { reportar, salirCiudadano } from "../acciones";
import { Geo } from "./geo";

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
    q<{ id: string; nombre: string }>(`SELECT id, nombre FROM emergencias FINAL ORDER BY ts DESC LIMIT 12`),
    q<{ id: string; rubro: string; razon: string; monto: string; motivo: string }>(
      `SELECT a.id AS id, a.rubro AS rubro, ifNull(p.razon_social, a.proveedor_nit) AS razon, a.monto AS monto, a.motivo AS motivo
       FROM (SELECT id, rubro, proveedor_nit, monto, motivo FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION') AS a
       LEFT JOIN (SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = {e:String}) AS p ON p.nit = a.proveedor_nit ORDER BY a.rubro`, { e }),
    q<{ radicado: string; estado: string; hash: string; ts: string; descripcion: string; marcas: string[] }>(
      `SELECT radicado, toString(estado) AS estado, hash, toString(ts_servidor) AS ts, descripcion, marcas FROM reportes_vigentes WHERE ciudadano_id = {c:String} ORDER BY ts_servidor DESC`,
      { c: yo.id }),
  ]);
  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
      <div className="flex items-center justify-between gap-2 text-sm"><span>Cuenta verificada · celular {yo.celular_mascara}</span>
        <form action={salirCiudadano}><button className={botonSecundario}>Salir</button></form></div>
      <Tarjeta titulo="Nuevo reporte">
        <form className="mb-2 flex items-end gap-2">
          <label className={`${etiqueta} flex-1`}>Emergencia<select name="e" defaultValue={e} className={campo}>{emergencias.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
          <button className={botonSecundario}>Cambiar</button>
        </form>
        <form action={reportar} encType="multipart/form-data" className="flex flex-col gap-3">
          <input type="hidden" name="e" value={e} />
          <label className={etiqueta}>Contrato o proyecto<select name="objetivo" required className={campo}>
            {objetivos.map((o) => <option key={o.id} value={o.id}>{o.rubro} · {o.razon} · {cop(o.monto)} · {o.motivo.slice(0, 60)}</option>)}</select></label>
          <label className={etiqueta}>Tipo<select name="tipo" className={campo}><option value="HALLAZGO">Hallazgo</option><option value="EVIDENCIA">Evidencia de entrega</option><option value="OTRO">Otro</option></select></label>
          <label className={etiqueta}>¿Qué viste?<textarea name="descripcion" required minLength={20} rows={4} className={campo} /></label>
          <label className={etiqueta}>Evidencia: foto (con fecha y ubicación), video o documento
            <input type="file" name="evidencia" required accept="image/*,video/*,application/pdf" className={campo} /></label>
          <Geo />
          <p className="text-xs text-muted-foreground">La fecha y la hora las pone el servidor. Recibirás un radicado y un hash como comprobante.</p>
          <button className={boton}>Enviar reporte</button>
        </form>
      </Tarjeta>
      {mios.length > 0 && (
        <Tarjeta titulo="Mis reportes">
          {mios.map((m) => (
            <Card key={m.radicado} size="sm" className="space-y-1 px-3">
              <p><Sello estado={m.estado} /> <span className="font-medium">{m.radicado}</span> <span className="text-xs text-muted-foreground">{m.ts.slice(0, 16)}</span></p>
              <p className="text-sm">{m.descripcion}</p>
              <p className="font-mono text-xs break-all text-muted-foreground">hash {m.hash}</p>
              {m.marcas.length > 0 && <p className="text-xs text-orange-800">Para revisión: {m.marcas.join("; ")}</p>}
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
