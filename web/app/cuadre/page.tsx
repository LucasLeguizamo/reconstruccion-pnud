import { Suspense } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { q } from "@/lib/ch.ts";
import { Asignar, Presupuesto } from "./formularios";

// El cálculo del cuadre es el de db/queries/01_cuadre_actual.sql: una sola fuente, la misma que prueba verificar.sh.
const CUADRE = readFileSync(join(process.cwd(), "../db/queries/01_cuadre_actual.sql"), "utf8");
const COLOR: Record<string, string> = {
  ABIERTO: "bg-emerald-500", ALERTA: "bg-yellow-400", CRITICO: "bg-orange-500", BLOQUEADO: "bg-red-600", SOBREGIRADO: "bg-red-900",
};
const cop = (n: number | string) => "$" + Math.round(Number(n)).toLocaleString("es-CO");
const mill = (n: number | string) => "$" + (Number(n) / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " M";

type SP = Record<string, string | string[] | undefined>;

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 py-8">
      <p className="text-sm uppercase tracking-wide text-zinc-500">Control integrado · la regla impide gastar</p>
      <h1 className="mb-6 text-3xl font-semibold">Cuadre por rubro</h1>
      <Suspense fallback={<p className="text-zinc-500">Leyendo el libro…</p>}>
        <Cuadre searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Cuadre({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const e = (Array.isArray(sp.e) ? sp.e[0] : sp.e) || "sismo-demo";
  const [rubros, proveedores, libro] = await Promise.all([
    q<{ rubro: string; nombre: string; total_vigente: string; tope: string; comprometido: string; causado: string; pagado: string; disponible: string; sobregiro: string; uso_pct: number; estado: string }>(CUADRE, { emergencia_id: e }),
    q<{ nit: string; razon_social: string; estado: string }>(
      `SELECT nit, razon_social, toString(e) AS estado FROM (SELECT nit, razon_social, estado AS e FROM proveedores FINAL WHERE emergencia_id = {e:String}) ORDER BY e, nit`, { e }),
    q<{ ts: string; tipo: string; rubro: string; monto: string; regla: string; motivo: string; usuario: string }>(
      `SELECT toString(ts) AS ts, toString(tipo) AS tipo, rubro, monto, regla, motivo, usuario FROM eventos_libro
       WHERE emergencia_id = {e:String} ORDER BY ts DESC, id DESC LIMIT 12`, { e }),
  ]);
  if (!rubros.length) return <p>No hay emergencia «{e}». Cargar la demo: <code>db/apply.sh pnud db/semilla_demo.sql</code></p>;

  return (
    <>
      <p className="mb-4 text-lg">Total vigente <b className="tabular-nums">{cop(rubros[0].total_vigente)}</b> · tope = total × peso del rubro, se deriva del libro en cada lectura</p>
      <section className="mb-6 grid grid-cols-1 gap-3 md:grid-cols-3">
        {rubros.map((r) => {
          const pct = Math.min(100, r.uso_pct);
          return (
            <div key={r.rubro} className="rounded-lg border p-4">
              <div className="flex items-baseline justify-between">
                <span className="font-semibold">{r.rubro} · {r.nombre}</span>
                <span className={`rounded px-2 py-0.5 text-xs font-bold text-white ${COLOR[r.estado]}`}>{r.estado}</span>
              </div>
              <div className="my-2 h-3 w-full rounded bg-zinc-200 dark:bg-zinc-800">
                <div className={`h-3 rounded ${COLOR[r.estado]}`} style={{ width: `${pct}%` }} />
              </div>
              <div className="grid grid-cols-2 text-sm tabular-nums">
                <span className="text-zinc-500">Tope</span><span className="text-right">{mill(r.tope)}</span>
                <span className="text-zinc-500">Comprometido</span><span className="text-right">{mill(r.comprometido)} ({r.uso_pct} %)</span>
                <span className="text-zinc-500">Disponible</span><span className="text-right">{mill(r.disponible)}</span>
                {Number(r.sobregiro) > 0 && (<><span className="text-red-700">Sobregiro</span><span className="text-right text-red-700">{mill(r.sobregiro)}</span></>)}
              </div>
            </div>
          );
        })}
      </section>
      <section className="mb-6 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Asignar e={e} rubros={rubros.map((r) => r.rubro)} proveedores={proveedores} />
        <Presupuesto e={e} />
      </section>
      <h2 className="mb-2 font-semibold">Libro (últimos movimientos, rechazos incluidos)</h2>
      <table className="w-full text-sm">
        <tbody>
          {libro.map((v, i) => (
            <tr key={i} className="border-b align-top">
              <td className="py-1 pr-3 whitespace-nowrap text-zinc-500">{v.ts.slice(0, 19)}</td>
              <td className={`pr-3 font-medium ${v.tipo === "RECHAZO" || v.tipo === "SOBREGIRO" ? "text-red-700" : ""}`}>{v.tipo}{v.regla ? ` · ${v.regla}` : ""}</td>
              <td className="pr-3">{v.rubro}</td>
              <td className="pr-3 text-right tabular-nums">{Number(v.monto) ? cop(v.monto) : ""}</td>
              <td className="pr-3">{v.motivo}</td>
              <td className="text-zinc-500">{v.usuario}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
