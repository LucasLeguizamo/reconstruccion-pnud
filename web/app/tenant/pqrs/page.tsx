// PQRS ciudadanas de la entidad (Ley 1755 de 2015, PARAMETROS §25): bandeja por vencimiento en días hábiles, contacto
// de quien radicó (solo si no es anónima) y trámite. Cada entidad ve las suyas; la Contraloría ve todas en solo lectura.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { NO_SIMULADA } from "@/lib/emergencias.ts";
import { TIPOS_PQRS } from "@/lib/ciudadano.ts";
import { COLUMNAS_PQRS, type FilaPqrs } from "@/lib/pqrs.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { entidadDe, uno, type SP } from "@/lib/paneles.ts";
import { Card } from "@/components/ui/card";
import { Encabezado, Kpi, Sello, Veredicto, boton, botonSecundario, campo, etiqueta } from "@/components/panel";
import { tramitarPqrs } from "./acciones";

const FILTROS: [string, string][] = [["abiertas", "Abiertas"], ["vencidas", "Vencidas"], ["cerradas", "Respondidas o trasladadas"]];

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-5xl px-4 py-10 text-muted-foreground">Leyendo las PQRS…</p>}><Bandeja searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Bandeja({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const u = await usuarioActual();
  if (!u) return (
    <div className="mx-auto max-w-xl space-y-3 px-4 py-10">
      <h1 className="text-2xl font-extrabold">PQRS ciudadanas</h1>
      <p>Las PQRS contienen datos de contacto: solo las ve la entidad a la que van dirigidas.</p>
      <Link className={boton} href="/tenant">Ingresar</Link>
    </div>
  );
  const { entidad } = await entidadDe(u.id);
  const control = u.roles.some((r) => r.rol === "CONTROL");
  const puede = u.roles.some((r) => r.rol === "COORDINADOR");
  const filas = await q<FilaPqrs>(`SELECT ${COLUMNAS_PQRS} FROM pqrs_vigentes WHERE ({todas:UInt8} = 1 OR entidad = {ent:String}) AND ${NO_SIMULADA} ORDER BY vence, radicada_ts`,
    { todas: control ? 1 : 0, ent: entidad });
  const ids = filas.map((p) => p.contacto_pii_id).filter(Boolean);
  const contactos = new Map((ids.length ? await q<{ id: string; email: string; telefono: string; nombre: string }>(
    `SELECT id, email, telefono, nombre FROM personas_pii FINAL WHERE id IN {i:Array(String)}`, { i: ids }) : []).map((c) => [c.id, c]));
  const todas = filas.map((p) => { const c = contactos.get(p.contacto_pii_id); return { ...p, email: c?.email ?? "", telefono: c?.telefono ?? "", nombre: c?.nombre ?? "" }; });
  const hoy = new Date().toISOString().slice(0, 10);
  const abierta = (p: FilaPqrs) => p.estado === "RADICADA" || p.estado === "EN_TRAMITE";
  const f = uno(sp.f) || "abiertas";
  const lista = todas.filter((p) => f === "cerradas" ? !abierta(p) : f === "vencidas" ? abierta(p) && p.vence < hoy : abierta(p));
  return (
    <div className="mx-auto max-w-5xl">
      <Encabezado embebido antetitulo={`Entidad · ${control ? "todas las entidades (solo lectura)" : entidad || "sin entidad"}`} titulo="PQRS ciudadanas"
        bajada="Responder de fondo dentro del plazo en días hábiles (Ley 1755 de 2015). Si no es competencia de la entidad, trasladar con motivo." />
      <div className="space-y-4 px-4 py-6 sm:px-6">
        <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
        <div className="grid grid-cols-3 gap-2">
          <Kpi etiqueta="Abiertas" valor={String(todas.filter(abierta).length)} />
          <Kpi etiqueta="Vencidas" valor={String(todas.filter((p) => abierta(p) && p.vence < hoy).length)} />
          <Kpi etiqueta="Cerradas" valor={String(todas.filter((p) => !abierta(p)).length)} />
        </div>
        <nav aria-label="Filtro" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          {FILTROS.map(([k, t]) => (
            <Link key={k} href={`/tenant/pqrs?f=${k}`} aria-current={f === k ? "page" : undefined}
              className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-bold ${f === k ? "bg-primary text-primary-foreground" : "border text-muted-foreground"}`}>{t}</Link>
          ))}
        </nav>
        {!lista.length && <p className="text-muted-foreground">No hay PQRS en esta bandeja.</p>}
        {lista.map((p) => {
          const vencida = abierta(p) && p.vence < hoy;
          return (
            <Card key={p.id} size="sm" className="space-y-2 px-4">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><Sello estado={p.estado} /> <span className="font-mono text-sm font-semibold">{p.radicado}</span>
                <span className="text-sm text-muted-foreground">{TIPOS_PQRS[p.tipo as keyof typeof TIPOS_PQRS]} · {p.entidad}</span>
                <span className={`text-xs font-medium ${vencida ? "text-red-700" : "text-muted-foreground"}`}>{vencida ? `vencida desde ${p.vence}` : `vence ${p.vence}`}</span></p>
              <p className="font-semibold">{p.asunto}</p>
              <p className="text-sm whitespace-pre-wrap">{p.descripcion}</p>
              {p.objetivo && <p className="text-xs text-muted-foreground">Sobre el proyecto o contrato {p.objetivo}</p>}
              <p className="text-xs">{p.anonima ? "Anónima: se responde por el seguimiento con radicado y código." :
                `Contacto: ${[p.nombre, p.email, p.telefono].filter(Boolean).join(" · ") || "sin datos"} (Ley 1581: solo para responder)`}</p>
              {p.respuesta && <p className="rounded-lg bg-muted p-2 text-sm">{p.traslado_a ? `Trasladada a ${p.traslado_a}: ` : "Respuesta: "}{p.respuesta}</p>}
              {puede && !control && abierta(p) && (
                <div className="space-y-2 border-t pt-2">
                  {p.estado === "RADICADA" && (
                    <form action={tramitarPqrs}><input type="hidden" name="pqrs" value={p.id} /><input type="hidden" name="paso" value="TRAMITE" />
                      <button className={botonSecundario}>Pasar a trámite</button></form>
                  )}
                  <form action={tramitarPqrs} className="flex flex-col gap-2">
                    <input type="hidden" name="pqrs" value={p.id} /><input type="hidden" name="paso" value="RESPONDER" />
                    <label className={etiqueta}>Respuesta de fondo<textarea name="respuesta" required minLength={20} rows={3} className={campo} /></label>
                    <button className={`${boton} w-full sm:w-auto`}>Responder</button>
                  </form>
                  <details className="rounded-lg border p-2">
                    <summary className="cursor-pointer text-sm font-semibold">Trasladar por competencia</summary>
                    <form action={tramitarPqrs} className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                      <input type="hidden" name="pqrs" value={p.id} /><input type="hidden" name="paso" value="TRASLADAR" />
                      <label className={etiqueta}>Entidad competente<input name="destino" required className={campo} placeholder="Ej.: Alcaldía de Majagual" /></label>
                      <label className={etiqueta}>Motivo<input name="respuesta" required minLength={10} className={campo} /></label>
                      <button className={botonSecundario}>Trasladar</button>
                    </form>
                  </details>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
