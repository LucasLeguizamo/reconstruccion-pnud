"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import type { ProveedorDirectorio } from "@/lib/publico/datos.ts";

const ESTADOS: { clave: string; texto: string; punto: string; chip: string }[] = [
  { clave: "VALIDADO", texto: "Validado", punto: "bg-success", chip: "bg-success/12 text-success" },
  { clave: "VALIDADO_CON_ALERTA", texto: "Con alerta", punto: "bg-warning", chip: "bg-warning/20 text-amber-800" },
  { clave: "NO_VALIDADO", texto: "No validado", punto: "bg-destructive", chip: "bg-destructive/10 text-destructive" },
  { clave: "PENDIENTE", texto: "Pendiente", punto: "bg-muted-foreground", chip: "bg-muted text-muted-foreground" },
];
const POR_CLAVE = new Map(ESTADOS.map((x) => [x.clave, x]));
const PASO = 40;

export function Directorio({ filas, alerta, rechazo }: { filas: ProveedorDirectorio[]; alerta: number; rechazo: number }) {
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState("");
  const [visibles, setVisibles] = useState(PASO);

  const conteo = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of filas) m.set(f.estado, (m.get(f.estado) ?? 0) + 1);
    return m;
  }, [filas]);

  const lista = useMemo(() => {
    const t = texto.trim().toLowerCase();
    return filas.filter((f) => (!estado || f.estado === estado) && (!t || f.razon_social.toLowerCase().includes(t) || f.nit.includes(t)));
  }, [filas, texto, estado]);

  const elegir = (v: string) => { setEstado(v); setVisibles(PASO); };

  return (
    <section aria-labelledby="directorio-titulo" className="rounded-[1.5rem] border bg-card p-5 shadow-xs md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-primary">Todas las emergencias</p>
          <h2 id="directorio-titulo" className="mt-1 text-2xl font-extrabold tracking-tight">Todos los proveedores y su score</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Una fila por proveedor con su última evaluación S1–S8. Menos de {alerta} valida, desde {alerta} pide segunda firma y desde {rechazo} no se le asigna.
          </p>
        </div>
        <label className="relative w-full sm:w-72">
          <span className="sr-only">Buscar proveedor</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={texto}
            onChange={(ev) => { setTexto(ev.target.value); setVisibles(PASO); }}
            placeholder="Buscar por nombre o NIT"
            className="h-10 w-full rounded-full border bg-background pr-4 pl-9 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
        </label>
      </div>

      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
        <button type="button" onClick={() => elegir("")} aria-pressed={!estado}
          className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${!estado ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary"}`}>
          Todos · {filas.length}
        </button>
        {ESTADOS.filter((x) => conteo.get(x.clave)).map((x) => (
          <button key={x.clave} type="button" onClick={() => elegir(estado === x.clave ? "" : x.clave)} aria-pressed={estado === x.clave}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${estado === x.clave ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary"}`}>
            <span className={`h-2 w-2 rounded-full ${x.punto}`} /> {x.texto} · {conteo.get(x.clave)}
          </button>
        ))}
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2.5 pr-3 font-semibold">Proveedor</th>
              <th className="py-2.5 pr-3 font-semibold">Score</th>
              <th className="py-2.5 pr-3 font-semibold">Estado</th>
              <th className="py-2.5 pr-3 font-semibold">RUES</th>
              <th className="py-2.5 pr-3 text-right font-semibold">Emergencias</th>
              <th className="py-2.5 font-semibold">Última evaluación</th>
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, visibles).map((f, i) => {
              const est = POR_CLAVE.get(f.estado);
              const tono = f.score >= rechazo ? "bg-destructive" : f.score >= alerta ? "bg-warning" : "bg-success";
              return (
                <tr key={`${f.nit || "pn"}-${f.razon_social}-${i}`} className="border-b last:border-0 hover:bg-secondary/40">
                  <td className="py-3 pr-3">
                    <p className="font-semibold">{f.razon_social}</p>
                    <p className="font-mono text-xs text-muted-foreground">{f.nit ? `NIT ${f.nit}` : "Documento reservado (Ley 1581)"}{f.ciiu ? ` · CIIU ${f.ciiu}` : ""}</p>
                  </td>
                  <td className="py-3 pr-3">
                    <div className="flex items-center gap-2.5">
                      <span className="w-8 text-right font-display text-lg font-extrabold tabular-nums">{f.score}</span>
                      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-secondary">
                        <span className={`block h-full rounded-full ${tono}`} style={{ width: `${Math.max(3, f.score)}%` }} />
                      </span>
                    </div>
                    {f.score_max > f.score && <p className="mt-0.5 text-[11px] text-muted-foreground">máximo histórico {f.score_max}</p>}
                  </td>
                  <td className="py-3 pr-3">
                    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${est?.chip ?? "bg-muted"}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${est?.punto ?? "bg-muted-foreground"}`} /> {est?.texto ?? f.estado}
                    </span>
                  </td>
                  <td className="py-3 pr-3 text-muted-foreground">{f.estado_rues || "—"}</td>
                  <td className="py-3 pr-3 text-right tabular-nums">{f.emergencias}</td>
                  <td className="py-3">
                    <Link href={`/proveedores?e=${encodeURIComponent(f.ultima_emergencia)}`} className="font-mono text-xs whitespace-nowrap text-primary hover:underline">
                      {f.ultima_emergencia}
                    </Link>
                    <p className="text-[11px] text-muted-foreground tabular-nums">{f.fecha_inscripcion}</p>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!lista.length && <p className="py-8 text-center text-sm text-muted-foreground">Ningún proveedor coincide con la búsqueda.</p>}
      </div>

      {lista.length > visibles && (
        <div className="mt-4 flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">Mostrando {visibles} de {lista.length}</span>
          <button type="button" onClick={() => setVisibles((v) => v + PASO * 2)}
            className="rounded-full border px-4 py-2 font-bold transition hover:border-primary hover:text-primary">
            Ver más
          </button>
        </div>
      )}
    </section>
  );
}
