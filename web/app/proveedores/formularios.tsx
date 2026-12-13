"use client";
import { useActionState, useEffect, startTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassButton } from "@/components/liquid-glass";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassInput, GlassInputError } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { validar } from "./acciones";

export function Selector({ e, opciones }: { e: string; opciones: { value: string; label: string }[] }) {
  const router = useRouter();
  return (
    <GlassSelect label={<span className="text-sm font-medium text-white/90">Emergencia</span>} value={e} options={opciones}
      onValueChange={(v) => v && v !== e && router.push(`/proveedores?e=${encodeURIComponent(v)}`)} />
  );
}

// Validar un NIT: rol REVISOR_COMPRAS. El servidor decide (exigir + caché + tope de créditos); aquí solo se muestra.
export function Validar({ e, falta, costo }: { e: string; falta: string | null; costo: string }) {
  const [r, accion, pendiente] = useActionState(validar, null);
  useEffect(() => {
    if (!r) return;
    if (r.ok) toast.success("Proveedor validado", { description: r.motivo });
    else toast.error(`No validado${r.regla ? ` (${r.regla})` : ""}`, { description: r.motivo, duration: Infinity });
  }, [r]);
  return (
    <form className="rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm" onSubmit={(ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      startTransition(() => accion(f));
    }}>
      <h2 className="mb-3 font-semibold">Validar proveedor · SECOP y RUES vía Croma</h2>
      <input type="hidden" name="e" value={e} />
      <div className="flex flex-wrap items-end gap-3">
        <Field name="nit" className="flex flex-col gap-1.5">
          <FieldLabel className="text-sm font-medium text-white/90">NIT (sin dígito de verificación)</FieldLabel>
          <GlassInput size="lg" inputMode="numeric" required pattern="[0-9.\s\-]+" placeholder="890900608" clearable={false} className="w-56 tabular-nums" />
          <GlassInputError match="valueMissing">Escribe el NIT.</GlassInputError>
          <GlassInputError match="patternMismatch">Solo números.</GlassInputError>
        </Field>
        <GlassButton type="submit" size="lg" material="tinted" className="bg-accent text-accent-foreground" disabled={pendiente || !!falta}>
          {falta ?? (pendiente ? "Consultando…" : "Validar")}
        </GlassButton>
      </div>
      <p className="mt-3 text-sm text-white/75">{costo}</p>
      {r && (
        <p role={r.ok ? "status" : "alert"} className={`mt-3 rounded-xl p-3 text-sm font-medium ${r.ok ? "bg-white/90 text-emerald-800" : "bg-white/90 text-red-700"}`}>
          {r.motivo}
        </p>
      )}
    </form>
  );
}
