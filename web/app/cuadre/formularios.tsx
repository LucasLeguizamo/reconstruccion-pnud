"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassButton, GlassSlideToConfirm, GlassTabs } from "@/components/liquid-glass";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassInput, GlassInputError } from "@/components/liquid-glass/glass-input";
import { Checkbox } from "@/components/liquid-glass/controls/Checkbox";
import { toast } from "@/components/liquid-glass/glass-toast";
import { asignar, presupuesto, type Resultado } from "./acciones";

// Regla 3: todo veredicto dice su regla y su motivo. Un rechazo se queda en pantalla hasta que lo cierran.
function avisar(r: NonNullable<Resultado>) {
  if (r.aceptado) toast.success("Registrado en el libro", { description: r.motivo });
  else toast.error(`Rechazado por ${r.regla}`, { description: r.motivo, duration: Infinity });
}

const panel = "rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm";
const etiqueta = "text-sm font-medium text-white/90";

export function Asignar({ e, rubros, proveedores }: {
  e: string;
  rubros: { value: string; label: string }[];
  proveedores: { nit: string; razon_social: string; estado: string }[];
}) {
  const [r, accion, pendiente] = useActionState(asignar, null);
  const [segunda, setSegunda] = useState(false);
  useEffect(() => { if (r) avisar(r); }, [r]);
  return (
    <form action={accion} className={panel}>
      <h2 className="mb-3 font-semibold">Asignar · pasa por la compuerta</h2>
      <input type="hidden" name="e" value={e} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <GlassSelect name="rubro" label={<span className={etiqueta}>Rubro</span>} defaultValue={rubros[0]?.value ?? null} options={rubros} className="w-full" />
        <Field name="monto" className="flex flex-col gap-1.5">
          <FieldLabel className={etiqueta}>Monto (COP)</FieldLabel>
          <GlassInput size="lg" inputMode="numeric" required pattern="[0-9.\s$]+" defaultValue="30000000" clearable={false} className="w-48 tabular-nums" />
          <GlassInputError match="valueMissing">Escribe el monto.</GlassInputError>
          <GlassInputError match="patternMismatch">Solo números.</GlassInputError>
        </Field>
        <GlassSelect name="nit" label={<span className={etiqueta}>Proveedor</span>} defaultValue={proveedores[0]?.nit ?? null}
          options={proveedores.map((p) => ({ value: p.nit, label: `${p.razon_social} · ${p.estado}` }))} className="w-full sm:col-span-2" />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="dark"><Checkbox name="segunda" label="Segunda firma" description="coord-2 aprueba" checked={segunda} onChange={setSegunda} color="#34c759" theme="dark" /></div>
        <GlassButton type="submit" size="lg" material="tinted" className="bg-white text-[#0468B1]" disabled={pendiente}>
          {pendiente ? "Evaluando…" : "Asignar"}
        </GlassButton>
      </div>
    </form>
  );
}

export function Presupuesto({ e }: { e: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [tipo, setTipo] = useState("REDUCCION");
  const recorte = tipo === "REDUCCION";
  // La barra muestra el trabajo real: si la compuerta rechaza, el pulgar vuelve y queda el motivo en el aviso.
  async function confirmar() {
    const f = new FormData(form.current!);
    f.set("tipo", tipo);
    const r = await presupuesto(null, f);
    if (r) avisar(r);
    if (!r?.aceptado) throw new Error(r?.motivo);
  }
  return (
    <form ref={form} className={panel} onSubmit={(ev) => ev.preventDefault()}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Cambiar el total · todos los topes se recalculan</h2>
        <GlassTabs aria-label="Tipo de cambio" size="md" value={tipo} onValueChange={setTipo}
          options={[{ value: "REDUCCION", label: "Recortar" }, { value: "ADICION", label: "Adicionar" }]} />
      </div>
      <input type="hidden" name="e" value={e} />
      <div className="flex flex-wrap items-end gap-3">
        <Field name="monto" className="flex flex-col gap-1.5">
          <FieldLabel className={etiqueta}>Monto (COP)</FieldLabel>
          <GlassInput size="lg" inputMode="numeric" required defaultValue="400000000" clearable={false} className="w-48 tabular-nums" />
        </Field>
        <Field name="motivo" className="flex flex-1 flex-col gap-1.5">
          <FieldLabel className={etiqueta}>Motivo</FieldLabel>
          <GlassInput size="lg" placeholder={recorte ? "El cooperante retira su compromiso" : "Nuevo aporte del cooperante"} clearLabel="Borrar motivo" className="w-full" />
        </Field>
      </div>
      <GlassSlideToConfirm key={tipo} className="mt-4 rounded-full bg-white/85" shimmer={false} size="md" resetAfter={2500} onConfirm={confirmar}
        fillClassName={recorte ? "bg-red-600 text-white" : "bg-emerald-600 text-white"}
        pendingLabel="Recalculando topes" successLabel={recorte ? "Recorte registrado" : "Adición registrada"} errorLabel="Rechazado, ver el aviso">
        {recorte ? "Desliza para recortar el total" : "Desliza para adicionar al total"}
      </GlassSlideToConfirm>
    </form>
  );
}
