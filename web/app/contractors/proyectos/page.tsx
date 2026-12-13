// Mis proyectos (contratista): radicar un proyecto con su documento, ver en qué columna del tablero de las entidades
// validadoras va, por qué (registro de decisiones) y apelar ante segunda instancia.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { FileText, Flame, Gavel, ShieldAlert } from "lucide-react";
import { q } from "@/lib/ch.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { rolesEn } from "@/lib/permisos.ts";
import { cop, cuadre, emergencia, uno, VISIBLES, type SP } from "@/lib/paneles.ts";
import { empresaPorNit } from "@/lib/empresas/lectura.ts";
import { eventosDe, proyectos } from "@/lib/proyectos/datos.ts";
import { ChipProyecto, NOMBRE_EVENTO, INSTANCIA, estadoApelacion } from "@/components/proyecto";
import { ChipEstado } from "@/components/empresa";
import { Encabezado, SinSesion, Veredicto, boton, botonSecundario, campo, etiqueta } from "@/components/panel";
import { apelarProyecto, radicarProyecto } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Contratista · proyectos" titulo="Mis proyectos"
        bajada="Radica cada proyecto con su documento. Un validador asignado al azar lo revisa; cada decisión queda con justificación en un registro que nadie puede reescribir." />
      <Suspense fallback={<p className="px-6 py-10 text-muted-foreground">Leyendo tus proyectos…</p>}><Contenido searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Contenido({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const u = await usuarioActual();
  if (!u || !rolesEn(u.roles, e).includes("CONTRATISTA")) return <div className="px-4 py-6 sm:px-6"><SinSesion rol="CONTRATISTA" volver="/contractors/proyectos" /></div>;
  const [ue] = await q<{ nit: string }>(`SELECT nit FROM usuarios_entidad_vigente WHERE usuario_id = {u:String}`, { u: u.id });
  const [emp, rubros, emergencias, mios, apels] = await Promise.all([
    ue?.nit ? empresaPorNit(ue.nit) : null,
    cuadre(e),
    q<{ id: string; nombre: string }>(`SELECT id, nombre FROM emergencias FINAL WHERE ${VISIBLES} ORDER BY ts DESC LIMIT 30`),
    proyectos({ contratista: u.id }),
    q<{ objeto_id: string; id: string; estado: string; instancia: string; resolucion: string }>(
      `SELECT objeto_id, id, toString(estado) AS estado, toString(instancia) AS instancia, resolucion FROM apelaciones FINAL WHERE solicitante = {u:String}`, { u: u.id }),
  ]);
  const ver = uno(sp.ver);
  const habilitada = emp?.estado === "HABILITADA";

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
      {emp && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4">
          <div><p className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">Tu empresa</p><p className="font-bold">{emp.razon_social} · NIT {emp.nit}</p></div>
          <ChipEstado estado={emp.estado} />
        </div>
      )}

      <section className="rounded-3xl border bg-card p-5 shadow-sm sm:p-6">
        <h2 className="font-display text-xl font-extrabold tracking-tight">Radicar un proyecto</h2>
        {!habilitada ? (
          <p className="mt-2 text-sm text-muted-foreground">Solo una empresa habilitada por una entidad validadora radica proyectos. <Link className="font-bold text-primary" href="/empresa">Ver el estado de mi empresa</Link></p>
        ) : (
          <form action={radicarProyecto} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className={etiqueta}>Emergencia
              <select name="e" defaultValue={e} className={campo}>{emergencias.map((x) => <option key={x.id} value={x.id}>{x.nombre || x.id}</option>)}</select>
            </label>
            <label className={`${etiqueta} lg:col-span-2`}>Nombre del proyecto<input name="nombre" required minLength={5} className={campo} placeholder="Rehabilitación del acueducto veredal El Torno" /></label>
            <label className={`${etiqueta} sm:col-span-2 lg:col-span-3`}>Objeto<textarea name="objeto" required minLength={15} rows={2} className={campo}
              placeholder="Qué se va a hacer, para quién y dónde" /></label>
            <label className={etiqueta}>Rubro
              <select name="rubro" className={campo}>{rubros.map((r) => <option key={r.rubro} value={r.rubro}>{r.rubro} · {r.nombre} · disponible {cop(r.disponible)}</option>)}</select>
            </label>
            <label className={etiqueta}>Valor (COP)<input name="monto" required inputMode="numeric" className={campo} placeholder="85.000.000" /></label>
            <label className={etiqueta}>Municipio (código DANE)<input name="municipio" required defaultValue="70429" className={campo} /></label>
            <label className={`${etiqueta} sm:col-span-2`}>Documento del proyecto (PDF, obligatorio)<input type="file" name="documento" accept="application/pdf" required className={campo} /></label>
            <div className="self-end"><button className={boton}>Radicar proyecto</button></div>
          </form>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-extrabold tracking-tight">Mis proyectos ({mios.length})</h2>
        {!mios.length && <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">Todavía no radicaste proyectos.</p>}
        {mios.map((p) => {
          const apelacion = apels.find((a) => a.objeto_id === p.id);
          return (
            <article key={p.id} className="rounded-2xl border bg-card p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-muted-foreground">{p.id} · {p.rubro} · {p.emergencia_id}</p>
                  <p className="text-lg font-bold leading-tight">{p.nombre}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {p.urgente ? <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-bold text-destructive"><Flame className="h-3 w-3" />Urgente</span> : null}
                  <ChipProyecto estado={p.estado} />
                  <span className="font-display text-lg font-extrabold tabular-nums">{cop(p.monto)}</span>
                </div>
              </div>
              {p.bloqueos.length > 0 && <p className="mt-2 flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />Retenido: {p.bloqueos.join("; ")}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={`/anexos/${p.documento_sha256}`} target="_blank" className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold hover:bg-secondary"><FileText className="h-4 w-4 text-primary" />Documento</a>
                <Link href={`?${new URLSearchParams({ e: p.emergencia_id, ver: ver === p.id ? "" : p.id })}`} className="rounded-xl border px-3 py-1.5 text-sm font-semibold hover:bg-secondary">
                  {ver === p.id ? "Ocultar historial" : "Ver historial"}</Link>
              </div>
              {apelacion && <p className="mt-3 flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-sm"><Gavel className="mt-0.5 h-4 w-4 shrink-0" />Apelación {apelacion.id} ante {INSTANCIA[apelacion.instancia] ?? apelacion.instancia}: <strong>{estadoApelacion(apelacion.estado)}</strong>{apelacion.resolucion ? ` · ${apelacion.resolucion}` : ""}</p>}
              {!apelacion && ["RECHAZADO", "BLOQUEADO", "OBSERVADO"].includes(p.estado) && (
                <form action={apelarProyecto} className="mt-3 grid gap-3 rounded-xl border border-dashed p-3 sm:grid-cols-[1fr_200px_auto] sm:items-end">
                  <input type="hidden" name="e" value={p.emergencia_id} /><input type="hidden" name="proyecto" value={p.id} />
                  <label className={etiqueta}>Apelar ante segunda instancia<input name="motivo" required minLength={15} className={campo} placeholder="Por qué la decisión es incorrecta" /></label>
                  <label className={etiqueta}>Instancia<select name="instancia" className={campo}><option value="CONTRALORIA">Contraloría</option><option value="PROCURADURIA">Procuraduría</option><option value="VEEDURIA">Veeduría ciudadana</option></select></label>
                  <button className={botonSecundario}>Apelar</button>
                </form>
              )}
              {ver === p.id && <Historial id={p.id} />}
            </article>
          );
        })}
      </section>
    </div>
  );
}

async function Historial({ id }: { id: string }) {
  const ev = await eventosDe(id);
  return (
    <ol className="mt-4 space-y-2 border-l-2 border-primary/25 pl-4">
      {ev.filter((x) => x.tipo !== "CONFLICTO").map((x) => (
        <li key={x.id} className="text-sm">
          <p className="font-semibold">{NOMBRE_EVENTO[x.tipo] ?? x.tipo}{x.a_estado ? ` → ${x.a_estado.replace("_", " ").toLowerCase()}` : ""} <span className="font-normal text-muted-foreground">· {x.ts.slice(0, 16)}</span></p>
          <p className="text-muted-foreground">{x.tipo === "ASIGNADO" ? "Un validador fue asignado al azar entre los habilitados sin conflicto de interés." : x.justificacion}</p>
        </li>
      ))}
    </ol>
  );
}
