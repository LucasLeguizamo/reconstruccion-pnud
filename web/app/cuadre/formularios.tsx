"use client";
import { useActionState } from "react";
import { asignar, presupuesto, type Resultado } from "./acciones";

const campo = "rounded border px-2 py-1";

function Mensaje({ r }: { r: Resultado }) {
  if (!r) return null;
  return (
    <p role="status" className={`mt-2 rounded px-3 py-2 text-sm ${r.aceptado ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"}`}>
      {r.aceptado ? "✅ Registrado: " : `⛔ Rechazado por ${r.regla}: `}
      {r.motivo}
    </p>
  );
}

export function Asignar({ e, rubros, proveedores }: { e: string; rubros: string[]; proveedores: { nit: string; razon_social: string; estado: string }[] }) {
  const [r, accion, pendiente] = useActionState(asignar, null);
  return (
    <form action={accion} className="rounded-lg border p-4">
      <h2 className="mb-3 font-semibold">Asignar (pasa por la compuerta)</h2>
      <input type="hidden" name="e" value={e} />
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col">Rubro
          <select name="rubro" className={campo}>{rubros.map((x) => <option key={x}>{x}</option>)}</select>
        </label>
        <label className="flex flex-col">Proveedor
          <select name="nit" className={campo}>
            {proveedores.map((p) => <option key={p.nit} value={p.nit}>{p.razon_social} · {p.estado}</option>)}
          </select>
        </label>
        <label className="flex flex-col">Monto (COP)
          <input name="monto" inputMode="numeric" required defaultValue="30000000" className={`${campo} w-36`} />
        </label>
        <label className="flex items-center gap-1"><input type="checkbox" name="segunda" /> segunda firma</label>
        <button disabled={pendiente} className="rounded bg-zinc-900 px-3 py-1 text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
          {pendiente ? "Evaluando…" : "Asignar"}
        </button>
      </div>
      <Mensaje r={r} />
    </form>
  );
}

export function Presupuesto({ e }: { e: string }) {
  const [r, accion, pendiente] = useActionState(presupuesto, null);
  return (
    <form action={accion} className="rounded-lg border p-4">
      <h2 className="mb-3 font-semibold">Cambiar el total (todos los topes se recalculan)</h2>
      <input type="hidden" name="e" value={e} />
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col">Monto (COP)
          <input name="monto" inputMode="numeric" required defaultValue="400000000" className={`${campo} w-36`} />
        </label>
        <label className="flex flex-col">Motivo
          <input name="motivo" placeholder="El cooperante retira su compromiso" className={`${campo} w-64`} />
        </label>
        <button name="tipo" value="REDUCCION" disabled={pendiente} className="rounded border border-red-600 px-3 py-1 text-red-700 disabled:opacity-50">Recortar</button>
        <button name="tipo" value="ADICION" disabled={pendiente} className="rounded border border-emerald-600 px-3 py-1 text-emerald-700 disabled:opacity-50">Adicionar</button>
      </div>
      <Mensaje r={r} />
    </form>
  );
}
