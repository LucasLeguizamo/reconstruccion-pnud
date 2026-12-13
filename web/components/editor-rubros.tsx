"use client";
// Editor de rubros: código, nombre, subrubros y %, con la suma y el monto en COP de cada rubro en vivo. Envía las filas
// como JSON en el campo «rubros»; la acción del servidor vuelve a validar todo y la compuerta decide.
import { useState } from "react";
import { Plus, Trash2, Wand2 } from "lucide-react";
import type { FilaRubro } from "@/lib/rubros.ts";

const campo = "min-h-10 w-full rounded-lg border border-input bg-card px-2.5 py-1.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15";
const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");

export function EditorRubros({ iniciales, plantilla, total, fijos = [] }: { iniciales: FilaRubro[]; plantilla: FilaRubro[]; total: number; fijos?: string[] }) {
  const [filas, setFilas] = useState<FilaRubro[]>(iniciales.length ? iniciales : plantilla);
  const [monto, setMonto] = useState(total);
  const suma = filas.reduce((a, f) => a + (Number.isFinite(f.pct) ? f.pct : 0), 0);
  const cuadra = Math.abs(suma - 100) < 1e-6;
  const cambiar = (i: number, k: keyof FilaRubro, v: string) =>
    setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, [k]: k === "pct" ? Number(v.replace(",", ".")) : k === "codigo" ? v.toUpperCase() : v } : f)));
  const cargarPlantilla = () => setFilas((fs) => [...fs.filter((f) => fijos.includes(f.codigo) && !plantilla.some((p) => p.codigo === f.codigo)).map((f) => ({ ...f, pct: 0 })), ...plantilla]);

  return (
    <div className="space-y-3">
      <input type="hidden" name="rubros" value={JSON.stringify(filas)} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={cargarPlantilla} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/30 px-3 text-sm font-bold text-primary hover:bg-secondary">
          <Wand2 className="h-4 w-4" />Cargar plantilla R01–R08</button>
        <button type="button" onClick={() => setFilas((fs) => [...fs, { codigo: `R${String(fs.length + 1).padStart(2, "0")}`, nombre: "", subrubros: "", pct: 0 }])}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-bold hover:bg-muted"><Plus className="h-4 w-4" />Agregar rubro</button>
        {total === 0 && (
          <label className="ml-auto flex items-center gap-2 text-sm font-semibold">Presupuesto general (COP)
            <input name="monto" inputMode="numeric" required value={monto ? monto.toLocaleString("es-CO") : ""} onChange={(ev) => setMonto(Number(ev.target.value.replace(/\D/g, "")))}
              className={`${campo} w-48 text-right tabular-nums`} placeholder="10.000.000.000" /></label>
        )}
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-[0.08em] text-muted-foreground">
            <tr><th className="w-24 px-2 py-2">Código</th><th className="w-52 px-2 py-2">Rubro</th><th className="px-2 py-2">Subrubros</th>
              <th className="w-24 px-2 py-2 text-right">%</th><th className="w-40 px-2 py-2 text-right">Monto</th><th className="w-10" /></tr>
          </thead>
          <tbody>{filas.map((f, i) => {
            const fijo = fijos.includes(f.codigo);
            return (
              <tr key={i} className="border-t align-top">
                <td className="p-1.5"><input value={f.codigo} readOnly={fijo} onChange={(ev) => cambiar(i, "codigo", ev.target.value)} className={`${campo} font-mono ${fijo ? "bg-muted" : ""}`} aria-label="Código" /></td>
                <td className="p-1.5"><input value={f.nombre} onChange={(ev) => cambiar(i, "nombre", ev.target.value)} className={campo} aria-label="Rubro" /></td>
                <td className="p-1.5"><input value={f.subrubros} onChange={(ev) => cambiar(i, "subrubros", ev.target.value)} className={campo} aria-label="Subrubros" /></td>
                <td className="p-1.5"><input inputMode="decimal" value={Number.isFinite(f.pct) ? f.pct : ""} onChange={(ev) => cambiar(i, "pct", ev.target.value)} className={`${campo} text-right tabular-nums`} aria-label="Porcentaje" /></td>
                <td className="p-1.5 pt-3.5 text-right tabular-nums text-muted-foreground">{cop((monto * (f.pct || 0)) / 100)}</td>
                <td className="p-1.5 pt-2.5">{!fijo && <button type="button" onClick={() => setFilas((fs) => fs.filter((_, j) => j !== i))} aria-label={`Quitar ${f.codigo}`}
                  className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" /></button>}</td>
              </tr>
            );
          })}</tbody>
          <tfoot><tr className="border-t bg-muted/40 font-bold">
            <td className="px-2 py-2" colSpan={3}>{filas.length} rubros</td>
            <td className={`px-2 py-2 text-right tabular-nums ${cuadra ? "text-success" : "text-destructive"}`}>{suma.toLocaleString("es-CO", { maximumFractionDigits: 4 })} %</td>
            <td className="px-2 py-2 text-right tabular-nums">{cop(monto)}</td><td />
          </tr></tfoot>
        </table>
      </div>
      {!cuadra && <p className="text-sm font-semibold text-destructive">Los porcentajes deben sumar 100 % (faltan {(100 - suma).toLocaleString("es-CO", { maximumFractionDigits: 4 })} puntos).</p>}
    </div>
  );
}
