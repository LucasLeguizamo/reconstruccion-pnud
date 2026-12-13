// Cambios por rubro (ADR 0029): adición, reducción, traslado y cambio de %, con vista previa del impacto (sin escribir),
// motivo + evidencia y doble aprobación de otra entidad. La vista previa usa la misma evaluar() que la compuerta.
import { Suspense } from "react";
import { io } from "next/cache";
import { cliente, q } from "@/lib/ch.ts";
import { leerEstado } from "@/lib/libro.ts";
import { usuarioActual, usuariosDemo } from "@/lib/sesion.ts";
import { rolesEn } from "@/lib/permisos.ts";
import { impacto, motivoComprometido, pedidoDe } from "@/lib/presupuesto.ts";
import { cop, emergencia, uno, type SP } from "@/lib/paneles.ts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { Encabezado, SinSesion, Tarjeta, Veredicto, boton, botonSecundario, campo, etiqueta } from "@/components/panel";
import { cambioDe, registrarCambio } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-4 py-10 text-muted-foreground">Leyendo el libro…</p>}><Presupuesto searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Presupuesto({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const [estado, u, usuarios, rubros, actores, entidades] = await Promise.all([
    leerEstado(cliente(), e), usuarioActual(), usuariosDemo(),
    q<{ codigo: string; nombre: string }>(`SELECT codigo, nombre FROM rubros FINAL WHERE emergencia_id = {e:String} ORDER BY orden`, { e }),
    q<{ id: string; nombre: string; estado: string }>(`SELECT id, nombre, toString(estado) AS estado FROM actores FINAL WHERE emergencia_id = {e:String} ORDER BY id`, { e }),
    q<{ usuario_id: string; entidad: string }>(`SELECT usuario_id, entidad FROM usuarios_entidad_vigente`),
  ]);
  const ent = new Map(entidades.map((x) => [x.usuario_id, x.entidad]));
  const params = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const hayPrevia = !!uno(sp.tipo);
  const cambio = hayPrevia ? await cambioDe(params) : null;
  const s = cambio ? pedidoDe(estado, cambio, { id: "vista-previa", usuario: u?.id ?? "anonimo", motivo: "vista previa", aprobaciones: ["vista-previa"] }) : null;
  // En la vista previa se supone la segunda firma (aprobadores incluye el marcador) para mostrar el impacto real del cambio.
  const imp = s && !("error" in s) ? impacto({ ...estado, aprobadores: [...estado.aprobadores, "vista-previa"] }, s) : null;
  const aprobadores = usuarios.filter((x) => rolesEn(x.roles, e).includes("APROBADOR") && x.id !== u?.id);
  const opciones = rubros.map((r) => <option key={r.codigo} value={r.codigo}>{r.codigo} · {r.nombre}</option>);
  const puede = !!u && rolesEn(u.roles, e).includes("COORDINADOR");
  const sel = (k: string) => uno(sp[k]);

  return (
    <>
      <Encabezado antetitulo={`Presupuesto · ${e}`} titulo="Cambios por rubro con doble aprobación"
        bajada="Adición, reducción, traslado o cambio de %. Primero la vista previa; después se registra con motivo, evidencia y la firma de un aprobador de otra entidad." />
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
        <Tarjeta titulo="1 · Vista previa del impacto (no escribe nada)">
          <form className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input type="hidden" name="e" value={e} />
            <label className={etiqueta}>Tipo<select name="tipo" defaultValue={sel("tipo") || "TRASLADO"} className={campo}>
              <option value="ADICION">Adición</option><option value="REDUCCION">Reducción</option><option value="TRASLADO">Traslado entre rubros</option><option value="PORCENTAJE">Cambio de %</option></select></label>
            <label className={etiqueta}>Monto (COP; adición, reducción o traslado)<input name="monto" inputMode="numeric" defaultValue={sel("monto")} className={campo} /></label>
            <label className={etiqueta}>Actor (adición o reducción)<select name="actor" defaultValue={sel("actor")} className={campo}><option value="">—</option>
              {actores.map((a) => <option key={a.id} value={a.id}>{a.nombre} · {a.estado}</option>)}</select></label>
            <label className={etiqueta}>Traslado: de<select name="de" defaultValue={sel("de")} className={campo}>{opciones}</select></label>
            <label className={etiqueta}>Traslado: a<select name="a" defaultValue={sel("a")} className={campo}>{opciones}</select></label>
            <span />
            <label className={etiqueta}>Cambio de %: rubro<select name="rubro" defaultValue={sel("rubro")} className={campo}>{opciones}</select></label>
            <label className={etiqueta}>Nuevo % del total<input name="pct" inputMode="decimal" defaultValue={sel("pct")} className={campo} /></label>
            <label className={etiqueta}>Contrapartida (sube o baja para sumar 100 %)<select name="contrapartida" defaultValue={sel("contrapartida")} className={campo}>{opciones}</select></label>
            <div><button className={botonSecundario}>Ver impacto</button></div>
          </form>
          {s && "error" in s && <p className="text-sm text-red-700">{s.error}</p>}
          {imp && (
            <div className="space-y-2">
              <p className={`text-sm font-medium ${imp.decision.aceptado && !imp.bajo_comprometido.length ? "text-emerald-700" : "text-red-700"}`}>
                {!imp.decision.aceptado ? `La compuerta lo rechazaría por ${imp.decision.regla}: ${imp.decision.motivo}`
                  : imp.bajo_comprometido.length ? `Se rechazará: ${motivoComprometido(imp)}`
                  : `Pasa la compuerta. Total ${cop(imp.total_antes)} → ${cop(imp.total_despues)}`}
              </p>
              <Card className="overflow-x-auto py-0"><Table>
                <TableHeader><TableRow><TableHead>Rubro</TableHead><TableHead className="text-right">Tope antes</TableHead><TableHead className="text-right">Tope después</TableHead>
                  <TableHead className="text-right">Comprometido</TableHead><TableHead className="text-right">Disponible después</TableHead></TableRow></TableHeader>
                <TableBody>{imp.filas.map((f) => (
                  <TableRow key={f.rubro} className={f.queda_bajo_comprometido ? "bg-red-50" : f.tope_despues !== f.tope_antes ? "bg-yellow-50" : ""}>
                    <TableCell>{f.rubro}</TableCell><TableCell className="text-right tabular-nums">{cop(f.tope_antes)}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{cop(f.tope_despues)}</TableCell><TableCell className="text-right tabular-nums">{cop(f.comprometido)}</TableCell>
                    <TableCell className="text-right tabular-nums">{cop(f.disponible_despues)}</TableCell></TableRow>
                ))}</TableBody></Table></Card>
            </div>
          )}
        </Tarjeta>

        <Tarjeta titulo="2 · Registrar con motivo, evidencia y doble aprobación">
          {!puede ? <SinSesion rol="COORDINADOR" volver={`/tenant/presupuesto?e=${e}`} /> : !hayPrevia ? (
            <p className="text-sm text-muted-foreground">Primero mirá la vista previa: el registro usa exactamente ese cambio.</p>
          ) : (
            <form action={registrarCambio} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input type="hidden" name="e" value={e} />
              {["tipo", "monto", "actor", "de", "a", "rubro", "pct", "contrapartida"].map((k) => <input key={k} type="hidden" name={k} value={sel(k)} />)}
              <label className={`${etiqueta} sm:col-span-2`}>Motivo (obligatorio)<textarea name="motivo" required rows={2} className={campo} /></label>
              <label className={etiqueta}>Evidencia: referencia<input name="evidencia" className={campo} placeholder="acta-junta-005.pdf" /></label>
              <label className={etiqueta}>o archivo<input type="file" name="evidencia_archivo" className={campo} /></label>
              <label className={etiqueta}>Aprobador de otra entidad<select name="aprobador" className={campo}>
                {aprobadores.map((x) => <option key={x.id} value={x.id}>{x.nombre} · {ent.get(x.id) ?? "sin entidad"}</option>)}</select></label>
              <label className={etiqueta}>PIN del aprobador<input type="password" name="pin_aprobador" inputMode="numeric" autoComplete="off" required className={campo} /></label>
              <div className="sm:col-span-2"><button className={boton}>Registrar cambio</button></div>
            </form>
          )}
        </Tarjeta>
      </div>
    </>
  );
}
