// Donaciones (ADR 0029): donante validado (RUES, OFAC, Procuraduría vía Croma), monto, moneda, destino y evidencia
// obligatoria. Estados anunciada → recibida → conciliada; solo la conciliada suma presupuesto.
import { Suspense } from "react";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { usuarioActual, usuariosDemo } from "@/lib/sesion.ts";
import { rolesEn } from "@/lib/permisos.ts";
import { cop, emergencia, uno, type SP } from "@/lib/paneles.ts";
import type { DecisionAntecedentes } from "@/lib/antecedentes.ts";
import { Card } from "@/components/ui/card";
import { Encabezado, SinSesion, Sello, Tarjeta, Veredicto, boton, botonSecundario, campo, etiqueta } from "@/components/panel";
import { anunciar, conciliar, recibir, validarDonante } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-4 py-10 text-muted-foreground">Leyendo donaciones…</p>}><Donaciones searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Donaciones({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const [u, usuarios, rubros, ds] = await Promise.all([usuarioActual(), usuariosDemo(),
    q<{ codigo: string; nombre: string }>(`SELECT codigo, nombre FROM rubros FINAL WHERE emergencia_id = {e:String} ORDER BY orden`, { e }),
    q<{ id: string; donante: string; donante_nit: string; estado: string; monto: string; moneda: string; monto_cop: string; destino_rubro: string;
        evidencia_nombre: string; antecedentes: string; ts: string }>(
      `SELECT id, donante, donante_nit, toString(estado) AS estado, monto, moneda, monto_cop, destino_rubro, evidencia_nombre, antecedentes, toString(ts) AS ts
       FROM donaciones_vigentes WHERE emergencia_id = {e:String} ORDER BY ts DESC`, { e })]);
  const puede = !!u && rolesEn(u.roles, e).includes("COORDINADOR");
  const aprobadores = usuarios.filter((x) => rolesEn(x.roles, e).includes("APROBADOR") && x.id !== u?.id);
  return (
    <>
      <Encabezado antetitulo={`Donaciones · ${e}`} titulo="Anunciada → recibida → conciliada"
        bajada="Una donación solo suma al presupuesto cuando está conciliada: evidencia del ingreso, donante sin bloqueos y adición por la compuerta." />
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
        {!puede && <SinSesion rol="COORDINADOR" volver={`/tenant/donaciones?e=${e}`} />}
        {puede && (
          <Tarjeta titulo="Anunciar una donación">
            <form action={anunciar} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input type="hidden" name="e" value={e} />
              <label className={etiqueta}>Donante (razón social)<input name="donante" required className={campo} /></label>
              <label className={etiqueta}>NIT<input name="nit" required inputMode="numeric" className={campo} /></label>
              <label className={etiqueta}>Tipo<select name="tipo" className={campo}><option>PRIVADO</option><option>ONG</option><option>COOPERANTE</option><option>PUBLICO</option></select></label>
              <label className={etiqueta}>Monto<input name="monto" required inputMode="numeric" className={campo} /></label>
              <label className={etiqueta}>Moneda<input name="moneda" defaultValue="COP" maxLength={3} className={campo} /></label>
              <label className={etiqueta}>Tasa a COP (si no es COP)<input name="tasa" inputMode="decimal" className={campo} /></label>
              <label className={etiqueta}>Destino<select name="destino" className={campo}><option value="">Sin destino</option>{rubros.map((r) => <option key={r.codigo} value={r.codigo}>{r.codigo} · {r.nombre}</option>)}</select></label>
              <label className={`${etiqueta} sm:col-span-2`}>Motivo<input name="motivo" className={campo} /></label>
              <div><button className={boton}>Anunciar</button></div>
            </form>
          </Tarjeta>
        )}
        {!ds.length && <p className="text-muted-foreground">Sin donaciones.</p>}
        {ds.map((d) => {
          const a = d.antecedentes ? (JSON.parse(d.antecedentes) as DecisionAntecedentes) : null;
          return (
            <Card key={d.id} className="space-y-3 px-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-medium">{d.donante} · NIT {d.donante_nit}</p><p className="text-xs text-muted-foreground">{d.id} · {d.ts.slice(0, 16)}</p></div>
                <div className="text-right"><Sello estado={d.estado} /><p className="text-lg font-semibold tabular-nums">{cop(d.monto_cop)}</p>
                  <p className="text-xs text-muted-foreground">{Number(d.monto).toLocaleString("es-CO")} {d.moneda} · destino {d.destino_rubro || "—"}</p></div>
              </div>
              <p className="text-sm">Evidencia: {d.evidencia_nombre || <span className="text-muted-foreground">pendiente</span>}</p>
              {a && <p className={`text-sm ${a.estado === "BLOQUEA" ? "text-red-700" : "text-emerald-700"}`}>Antecedentes: {a.estado}
                {[...a.bloquea, ...a.alertas].map((h, i) => <span key={i}> · {h.texto}{h.simulada ? " (SIMULADO)" : ""}</span>)}
                {a.faltan.length ? ` · sin consultar: ${a.faltan.join(", ")}` : ""}</p>}
              {puede && d.estado !== "CONCILIADA" && (
                <div className="flex flex-col gap-3 border-t pt-3">
                  {d.estado === "ANUNCIADA" && (
                    <form action={recibir} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                      <input type="hidden" name="e" value={e} /><input type="hidden" name="donacion" value={d.id} />
                      <label className={`${etiqueta} flex-1`}>Soporte del ingreso (obligatorio)<input type="file" name="evidencia" required className={campo} /></label>
                      <button className={boton}>Marcar recibida</button>
                    </form>
                  )}
                  <form action={validarDonante}><input type="hidden" name="e" value={e} /><input type="hidden" name="donacion" value={d.id} />
                    <button className={botonSecundario}>Validar donante (RUES, OFAC, Procuraduría)</button></form>
                  {d.estado === "RECIBIDA" && (
                    <form action={conciliar} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                      <input type="hidden" name="e" value={e} /><input type="hidden" name="donacion" value={d.id} />
                      <label className={etiqueta}>Segunda firma (si la pide la compuerta)<select name="aprobador" className={campo}><option value="">—</option>
                        {aprobadores.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
                      <label className={etiqueta}>PIN<input type="password" name="pin_aprobador" inputMode="numeric" autoComplete="off" className={campo} /></label>
                      <button className={boton}>Conciliar y sumar al total</button>
                    </form>
                  )}
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
