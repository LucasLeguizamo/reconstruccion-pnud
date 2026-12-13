// Rubros, % y presupuesto (PARAMETROS §25): presupuesto general y por rubro (con subrubros), definición y creación de
// rubros con su % y una emergencia nueva con su presupuesto. Todo cambio pasa por la compuerta con doble firma.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { cliente, q } from "@/lib/ch.ts";
import { leerEstado } from "@/lib/libro.ts";
import { usuarioActual, usuariosDemo } from "@/lib/sesion.ts";
import { rolesEn } from "@/lib/permisos.ts";
import { cop, cuadre, emergencia, uno, VISIBLES, type SP } from "@/lib/paneles.ts";
import { PLANTILLA_RUBROS, type FilaRubro } from "@/lib/rubros.ts";
import { EditorRubros } from "@/components/editor-rubros";
import { Encabezado, SinSesion, Tarjeta, Veredicto, boton, campo, etiqueta } from "@/components/panel";
import { crearEmergencia, definirRubros } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="px-6 py-10 text-muted-foreground">Leyendo el libro…</p>}><Rubros searchParams={searchParams} /></Suspense>
    </main>
  );
}

const ESTADO_CHIP: Record<string, string> = {
  ABIERTO: "bg-success/10 text-success", ALERTA: "bg-amber-100 text-amber-900", CRITICO: "bg-orange-100 text-orange-800",
  BLOQUEADO: "bg-destructive/10 text-destructive", SOBREGIRADO: "bg-destructive text-white",
};

async function Rubros({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const [u, usuarios, estado, filas, fichas, emergencias, entidades] = await Promise.all([
    usuarioActual(), usuariosDemo(), leerEstado(cliente(), e), cuadre(e),
    q<{ codigo: string; nombre: string; subrubros: string }>(`SELECT codigo, nombre, subrubros FROM rubros FINAL WHERE emergencia_id = {e:String} ORDER BY orden`, { e }),
    q<{ id: string; nombre: string }>(`SELECT id, nombre FROM emergencias FINAL WHERE ${VISIBLES} ORDER BY ts DESC LIMIT 30`),
    q<{ usuario_id: string; entidad: string }>(`SELECT usuario_id, entidad FROM usuarios_entidad_vigente`),
  ]);
  const ent = new Map(entidades.map((x) => [x.usuario_id, x.entidad]));
  const puede = !!u && rolesEn(u.roles, e).includes("COORDINADOR");
  const aprobadores = usuarios.filter((x) => rolesEn(x.roles, e).includes("APROBADOR") && x.id !== u?.id && ent.get(x.id) !== ent.get(u?.id ?? ""));
  const sub = new Map(fichas.map((r) => [r.codigo, r]));
  const iniciales: FilaRubro[] = Object.keys(estado.pesos).map((r) => ({ codigo: r, nombre: sub.get(r)?.nombre ?? r, subrubros: sub.get(r)?.subrubros ?? "", pct: estado.pesos[r] / 10_000 }));
  const comprometido = filas.reduce((a, f) => a + Number(f.comprometido), 0);
  const firma = (
    <>
      <label className={etiqueta}>Aprobador de otra entidad<select name="aprobador" className={campo}>
        {aprobadores.map((x) => <option key={x.id} value={x.id}>{x.nombre} · {ent.get(x.id) ?? "sin entidad"}</option>)}</select></label>
      <label className={etiqueta}>PIN del aprobador<input type="password" name="pin_aprobador" inputMode="numeric" autoComplete="off" required className={campo} /></label>
    </>
  );

  return (
    <>
      <Encabezado antetitulo={`Rubros y presupuesto · ${e}`} titulo="Rubros, topes y presupuesto"
        bajada="Cada rubro tiene un % del presupuesto general y ese % es su tope: lo que no cabe en el cupo no se compromete. Cambiar % o crear rubros exige motivo y la firma de otra entidad.">
        <form className="flex flex-wrap items-end gap-2">
          <label className={etiqueta}>Emergencia<select name="e" defaultValue={e} className={`${campo} min-w-72`}>
            {emergencias.map((x) => <option key={x.id} value={x.id}>{x.nombre} · {x.id}</option>)}</select></label>
          <button className={boton}>Ver</button>
        </form>
      </Encabezado>
      <div className="space-y-6 px-4 py-6 sm:px-6">
        <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
        <div className="grid gap-3 sm:grid-cols-3">
          {[["Presupuesto general", cop(estado.total)], ["Comprometido", cop(comprometido)], ["Disponible", cop(estado.total - comprometido)]].map(([t, v]) => (
            <div key={t} className="rounded-2xl border bg-card p-4"><p className="text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">{t}</p>
              <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">{v}</p></div>
          ))}
        </div>

        <Tarjeta titulo="Presupuesto por rubro">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="text-left text-xs uppercase tracking-[0.08em] text-muted-foreground"><tr>
                <th className="py-2 pr-3">Rubro</th><th className="py-2 pr-3">Subrubros</th><th className="py-2 pr-3 text-right">%</th><th className="py-2 pr-3 text-right">Tope</th>
                <th className="py-2 pr-3 text-right">Comprometido</th><th className="py-2 pr-3 text-right">Disponible</th><th className="py-2">Estado</th></tr></thead>
              <tbody>{filas.map((f) => (
                <tr key={f.rubro} className="border-t">
                  <td className="py-2 pr-3 font-semibold"><span className="font-mono text-xs text-muted-foreground">{f.rubro}</span> {sub.get(f.rubro)?.nombre ?? f.nombre}</td>
                  <td className="max-w-md py-2 pr-3 text-xs text-muted-foreground">{sub.get(f.rubro)?.subrubros || "—"}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{((estado.pesos[f.rubro] ?? 0) / 10_000).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{cop(f.tope)}</td><td className="py-2 pr-3 text-right tabular-nums">{cop(f.comprometido)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums font-semibold">{cop(f.disponible)}</td>
                  <td className="py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${ESTADO_CHIP[f.estado] ?? "bg-muted"}`}>{f.estado}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Adiciones, reducciones y traslados con vista previa: <Link className="font-bold text-primary" href={`/tenant/presupuesto?e=${e}`}>Presupuesto</Link>.</p>
        </Tarjeta>

        <Tarjeta titulo="Definir y crear rubros de esta emergencia">
          {!puede ? <SinSesion rol="COORDINADOR" volver={`/tenant/rubros?e=${e}`} /> : (
            <form action={definirRubros} className="space-y-3">
              <input type="hidden" name="e" value={e} />
              <EditorRubros iniciales={iniciales} plantilla={PLANTILLA_RUBROS} total={estado.total} fijos={Object.keys(estado.pesos)} />
              <p className="text-xs text-muted-foreground">Los rubros existentes no se borran (el libro es append-only): para retirarlos, dejalos en 0 %. Ningún rubro puede quedar con tope menor que lo comprometido.</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className={`${etiqueta} sm:col-span-3`}>Motivo<textarea name="motivo" required minLength={15} rows={2} className={campo} placeholder="Acta de junta, necesidad priorizada…" /></label>
                {firma}
                <div className="flex items-end"><button className={boton}>Registrar rubros</button></div>
              </div>
            </form>
          )}
        </Tarjeta>

        <Tarjeta titulo="Nueva emergencia con presupuesto general y rubros">
          {!puede ? <SinSesion rol="COORDINADOR" volver="/tenant/rubros" /> : (
            <form action={crearEmergencia} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className={`${etiqueta} sm:col-span-3`}>Nombre de la emergencia<input name="nombre" required minLength={8} className={campo} placeholder="Inundaciones La Mojana 2026" /></label>
                <label className={etiqueta}>Financiador<input name="financiador" required className={campo} placeholder="UNGRD · Fondo Nacional de Gestión del Riesgo" /></label>
                <label className={etiqueta}>Tipo<select name="tipo_actor" className={campo}><option value="PUBLICO">Público</option><option value="COOPERANTE">Cooperante</option>
                  <option value="ONG">ONG</option><option value="PRIVADO">Privado</option></select></label>
                <label className={etiqueta}>NIT (opcional)<input name="nit" inputMode="numeric" className={campo} /></label>
                <label className={etiqueta}>Soporte<select name="soporte_tipo" className={campo}><option value="CDP">CDP</option><option value="CONVENIO">Convenio</option>
                  <option value="ACTO">Acto administrativo</option></select></label>
                <label className={`${etiqueta} sm:col-span-2`}>Referencia del soporte<input name="soporte" required className={campo} placeholder="CDP 2026-0142" /></label>
              </div>
              <EditorRubros iniciales={[]} plantilla={PLANTILLA_RUBROS} total={0} />
              <div className="grid gap-3 sm:grid-cols-3">
                <label className={`${etiqueta} sm:col-span-3`}>Motivo (opcional)<input name="motivo" className={campo} /></label>
                {firma}
                <div className="flex items-end"><button className={boton}>Crear emergencia</button></div>
              </div>
            </form>
          )}
        </Tarjeta>
      </div>
    </>
  );
}
