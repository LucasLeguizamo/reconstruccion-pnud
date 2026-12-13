"use client";
import { useActionState, useEffect, useTransition } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassButton } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { decidirPildora, generarPildora, type Resultado } from "./acciones";

function avisar(r: NonNullable<Resultado>, exito: string) {
  if (r.ok) toast.success(exito, { description: r.motivo });
  else toast.error(`No se generó: ${r.regla}`, { description: r.motivo, duration: Infinity });
}

// Botón «Generar píldora» de un evento del libro. `falta` = motivo para deshabilitarlo (la barrera real es el servidor).
export function GenerarPildora({ e, evento_id, falta, claro = false }: { e: string; evento_id: string; falta: string | null; claro?: boolean }) {
  const [pendiente, empezar] = useTransition();
  return (
    <GlassButton type="button" size="sm" material="tinted" disabled={pendiente || !!falta} title={falta ?? "Claude redacta el texto; las cifras salen del libro. Queda en borrador hasta que COMUNICACIONES la apruebe."}
      className={claro ? "bg-accent text-accent-foreground" : "bg-primary text-primary-foreground"}
      onClick={() => empezar(async () => { const r = await generarPildora(e, evento_id); if (r) avisar(r, "Píldora generada"); })}>
      {falta ?? (pendiente ? "Generando video…" : "Generar píldora")}
    </GlassButton>
  );
}

// Aprobar o rechazar un borrador. Rechazar exige motivo; ambos quedan como filas nuevas en `pildoras`.
export function Decidir({ e, id, falta }: { e: string; id: string; falta: string | null }) {
  const [r, accion, pendiente] = useActionState(decidirPildora, null);
  useEffect(() => {
    if (!r) return;
    if (r.ok) toast.success("Decisión registrada", { description: r.motivo });
    else toast.error(`Rechazado por ${r.regla}`, { description: r.motivo, duration: Infinity });
  }, [r]);
  if (falta) return <GlassButton type="button" size="md" disabled className="w-full">{falta}</GlassButton>;
  return (
    <form action={accion} className="flex flex-col gap-3">
      <input type="hidden" name="e" value={e} />
      <input type="hidden" name="id" value={id} />
      <Field name="motivo" className="flex flex-col gap-1.5">
        <FieldLabel className="text-sm font-medium">Motivo (obligatorio para rechazar)</FieldLabel>
        <GlassInput placeholder="p. ej. el titular puede confundir" clearLabel="Borrar motivo" className="w-full" />
      </Field>
      <div className="flex gap-3">
        <GlassButton type="submit" name="decision" value="APROBADA" size="md" material="tinted" className="flex-1 bg-emerald-700 text-white" disabled={pendiente}>
          Aprobar y publicar
        </GlassButton>
        <GlassButton type="submit" name="decision" value="RECHAZADA" size="md" material="tinted" className="flex-1 bg-red-700 text-white" disabled={pendiente}>
          Rechazar
        </GlassButton>
      </div>
    </form>
  );
}
