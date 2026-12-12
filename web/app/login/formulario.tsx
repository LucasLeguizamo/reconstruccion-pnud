"use client";
import { useActionState } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassButton } from "@/components/liquid-glass";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { entrar } from "./acciones";

export function Entrar({ id, nombre, roles, actual, volver }: { id: string; nombre: string; roles: string[]; actual: boolean; volver: string }) {
  const [r, accion, pendiente] = useActionState(entrar, null);
  return (
    <form action={accion} className="flex flex-col gap-3 rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm">
      <input type="hidden" name="usuario" value={id} />
      <input type="hidden" name="volver" value={volver} />
      <div>
        <p className="font-semibold">{nombre}{actual && <span className="ml-2 text-xs font-normal text-white/75">(sesión actual)</span>}</p>
        <p className="font-mono text-xs text-white/75">{id}</p>
        <p className="mt-1 text-sm text-white/90">{roles.join(", ")}</p>
      </div>
      <div className="flex items-end gap-2">
        <Field name="pin" className="flex min-w-0 flex-1 flex-col gap-1.5">
          <FieldLabel className="text-sm font-medium text-white/90">PIN</FieldLabel>
          <GlassInput type="password" inputMode="numeric" autoComplete="off" required clearable={false} className="w-full" />
        </Field>
        <GlassButton type="submit" material="tinted" className="bg-white text-[#0468B1]" disabled={pendiente}>
          {pendiente ? "Verificando…" : "Entrar"}
        </GlassButton>
      </div>
      {r?.error && <p role="alert" className="text-sm font-medium text-red-100">{r.error}</p>}
    </form>
  );
}
