"use client";
import { startTransition, useActionState, useEffect, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassButton } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { decidirPqr, prepararPqr, type Resultado } from "./acciones";

function avisar(r: NonNullable<Resultado>, exito: string) {
  if (r.ok) toast.success(exito, { description: r.motivo });
  else toast.error(`Rechazado por ${r.regla}`, { description: r.motivo, duration: Infinity });
}

// Botón «Preparar PQR a la Contraloría» de una anomalía. `falta` = motivo para deshabilitarlo (la barrera real es el
// servidor). Si la anomalía ya tiene PQR viva, muestra su estado y lleva a /pqr.
export function PrepararPqr({ e, origen, origen_id, falta, existente }: {
  e: string; origen: "ALERTA" | "RECHAZO"; origen_id: string; falta: string | null; existente?: { id: string; estado: string } | null;
}) {
  const [pendiente, empezar] = useTransition();
  if (existente)
    return <Link href={`/pqr?e=${encodeURIComponent(e)}#${existente.id}`} className="text-sm font-medium underline underline-offset-4">PQR {existente.estado} · ver en /pqr</Link>;
  return (
    <GlassButton type="button" size="sm" material="tinted" disabled={pendiente || !!falta} className="bg-amber-700 text-white"
      title={falta ?? "Arma el borrador con los datos del libro. No se envía nada: un SUPERVISOR lo firma y una persona lo radica en el canal oficial."}
      onClick={() => empezar(async () => { const r = await prepararPqr(e, origen, origen_id); if (r) avisar(r, "PQR preparada"); })}>
      {falta ?? (pendiente ? "Armando borrador…" : "Preparar PQR a la Contraloría")}
    </GlassButton>
  );
}

export function Copiar({ texto }: { texto: string }) {
  return (
    <GlassButton type="button" size="sm" material="tinted" className="bg-[#0468B1] text-white"
      onClick={async () => {
        try { await navigator.clipboard.writeText(texto); toast.success("Borrador copiado", { description: "Pegalo en el formulario del canal oficial." }); }
        catch { toast.error("No se pudo copiar", { description: "Seleccioná el texto y copialo a mano." }); }
      }}>
      Copiar texto
    </GlassButton>
  );
}

function Paso({ e, id, paso, enviar, clase, children }: { e: string; id: string; paso: string; enviar: string; clase: string; children?: ReactNode }) {
  const [r, ejecutar, pendiente] = useActionState(decidirPqr, null);
  useEffect(() => { if (r) avisar(r, "Registrado"); }, [r]);
  return (
    <form className="flex flex-col gap-2" onSubmit={(ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget); startTransition(() => ejecutar(f)); }}>
      <input type="hidden" name="e" value={e} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="paso" value={paso} />
      {children}
      <GlassButton type="submit" size="md" material="tinted" className={clase} disabled={pendiente}>{pendiente ? "Registrando…" : enviar}</GlassButton>
    </form>
  );
}

const Campo = ({ name, label, placeholder, type }: { name: string; label: string; placeholder?: string; type?: string }) => (
  <Field name={name} className="flex flex-col gap-1.5">
    <FieldLabel className="text-sm font-medium">{label}</FieldLabel>
    <GlassInput size="md" type={type} placeholder={placeholder} clearable={false} className="w-full" />
  </Field>
);

// Acciones del SUPERVISOR según el estado. `falta` deshabilita con su motivo (rol o separación de funciones).
export function Decidir({ e, id, estado, falta }: { e: string; id: string; estado: string; falta: string | null }) {
  if (estado === "RADICADA" || estado === "DESCARTADA") return null;
  if (falta) return <GlassButton type="button" size="md" disabled className="w-full">{falta}</GlassButton>;
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {estado === "BORRADOR" && (
        <Paso e={e} id={id} paso="FIRMAR" enviar="Firmar (revisé el borrador)" clase="bg-emerald-700 text-white" />
      )}
      {estado === "FIRMADA" && (
        <Paso e={e} id={id} paso="RADICAR" enviar="Registrar radicado" clase="bg-emerald-700 text-white">
          <Campo name="radicado" label="Número de radicado del canal oficial" placeholder="p. ej. 2026ER0123456" />
          <Campo name="radicado_fecha" label="Fecha de radicación" type="date" />
        </Paso>
      )}
      <Paso e={e} id={id} paso="DESCARTAR" enviar="Descartar" clase="bg-red-700 text-white">
        <Campo name="motivo" label="Justificación (obligatoria)" placeholder="p. ej. la alerta fue un error de carga ya corregido" />
      </Paso>
    </div>
  );
}
