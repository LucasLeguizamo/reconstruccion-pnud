"use client";
import { useActionState, useEffect, useRef, useState, startTransition } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassButton, GlassSlideToConfirm, GlassTabs } from "@/components/liquid-glass";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassInput, GlassInputError } from "@/components/liquid-glass/glass-input";
import { GlassDialog, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogClose, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { toast } from "@/components/liquid-glass/glass-toast";
import { asignar, presupuesto, type Resultado } from "./acciones";

// Regla 3: todo veredicto dice su regla y su motivo. Un rechazo se queda en pantalla hasta que lo cierran.
function avisar(r: NonNullable<Resultado>) {
  if (r.aceptado) toast.success("Registrado en el libro", { description: r.motivo });
  else toast.error(`Rechazado por ${r.regla}`, { description: r.motivo, duration: Infinity });
}

const panel = "rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm";
const etiqueta = "text-sm font-medium text-white/90";

type Firmante = { id: string; nombre: string; roles: string[] };

export function Asignar({ e, rubros, proveedores, falta, firmantes, solicitante }: {
  e: string;
  rubros: { value: string; label: string }[];
  proveedores: { nit: string; razon_social: string; estado: string }[];
  falta: string | null; // null = el rol permite asignar; si no, el texto del botón deshabilitado
  firmantes: Firmante[];
  solicitante: string | null;
}) {
  // Último envío: la segunda firma reenvía exactamente lo que se pidió, aunque el usuario toque el formulario.
  const ultimo = useRef<FormData | null>(null);
  const [r, accion, pendiente] = useActionState(asignar, null);
  // El modal se abre cuando la compuerta pide otra firma y se cierra al cancelar o al firmar (sin efecto: derivado).
  const [cerrado, setCerrado] = useState<Resultado>(null);
  const abierto = !!r?.pideFirma && cerrado !== r;
  useEffect(() => { if (r && !r.pideFirma) avisar(r); }, [r]);

  function firmar(datos: FormData) {
    const f = new FormData();
    for (const [k, v] of ultimo.current ?? []) f.set(k, v);
    f.set("aprobador", String(datos.get("aprobador") ?? ""));
    f.set("pin_aprobador", String(datos.get("pin_aprobador") ?? ""));
    f.set("reenvio_de", r?.rechazo_id ?? ""); // el RECHAZO sin firma ya está en el libro: el firmado lo referencia
    setCerrado(r);
    startTransition(() => accion(f));
  }

  const otros = firmantes.filter((u) => u.id !== solicitante);
  return (
    <>
    {/* onSubmit en vez de action: así React no limpia el formulario tras cada veredicto. */}
    <form className={panel} onSubmit={(ev) => {
      ev.preventDefault();
      const f = new FormData(ev.currentTarget);
      ultimo.current = f;
      startTransition(() => accion(f));
    }}>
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
        <p className="text-sm text-white/75">Si la compuerta exige segunda firma, se pide al aprobador aquí mismo.</p>
        <GlassButton type="submit" size="lg" material="tinted" className="bg-white text-[#0468B1]" disabled={pendiente || !!falta}>
          {falta ?? (pendiente ? "Evaluando…" : "Asignar")}
        </GlassButton>
      </div>
    </form>

      {/* ponytail: segunda firma en el mismo equipo (usuario + PIN de demo). Producción: el aprobador firma desde su
          sesión OIDC (Entra ID + MFA) sobre una cola de pendientes. El servidor revalida PIN, rol y que no sea el solicitante. */}
      <GlassDialog open={abierto} onOpenChange={(o) => { if (!o) setCerrado(r); }}>
        <GlassDialogContent>
          <GlassDialogTitle>Segunda firma</GlassDialogTitle>
          <GlassDialogDescription>{r?.motivo}. Un usuario con rol APROBADOR, distinto de quien solicita, firma con su PIN.</GlassDialogDescription>
          <form action={firmar} className="flex flex-col gap-3">
            <GlassSelect name="aprobador" label={<span className="text-sm font-medium">Aprobador</span>} defaultValue={otros.find((u) => u.roles.includes("APROBADOR"))?.id ?? firmantes[0]?.id ?? null}
              options={firmantes.map((u) => ({ value: u.id, label: `${u.nombre} · ${u.roles.join(", ") || "sin rol aquí"}` }))} className="w-full" />
            <Field name="pin_aprobador" className="flex flex-col gap-1.5">
              <FieldLabel className="text-sm font-medium">PIN del aprobador</FieldLabel>
              <GlassInput type="password" inputMode="numeric" autoComplete="off" required clearable={false} className="w-full" />
            </Field>
            <GlassDialogFooter>
              <GlassDialogClose type="button">Cancelar</GlassDialogClose>
              <GlassDialogClose variant="solid" type="submit">Firmar y asignar</GlassDialogClose>
            </GlassDialogFooter>
          </form>
        </GlassDialogContent>
      </GlassDialog>
    </>
  );
}

export type ActorOpcion = { id: string; nombre: string; tipo: string; estado: string; compromiso: number; aportado: number };
const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");

// Adición o recorte del total. La adición viene de un actor (PARAMETROS §8): la compuerta solo la acepta de un actor
// VERIFICADO y dentro de su compromiso, y sobre adicion_monto_segunda_firma pide la firma de un APROBADOR.
export function Presupuesto({ e, falta, actores, firmantes, solicitante }: {
  e: string; falta: Record<"ADICION" | "REDUCCION", string | null>; actores: ActorOpcion[]; firmantes: Firmante[]; solicitante: string | null;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [tipo, setTipo] = useState("REDUCCION");
  const [firma, setFirma] = useState<{ datos: FormData; motivo: string; rechazo_id?: string } | null>(null);
  const recorte = tipo === "REDUCCION";
  const bloqueo = falta[recorte ? "REDUCCION" : "ADICION"];
  // La barra muestra el trabajo real: si la compuerta rechaza, el pulgar vuelve y queda el motivo en el aviso.
  async function confirmar() {
    const f = new FormData(form.current!);
    f.set("tipo", tipo);
    const r = await presupuesto(null, f);
    if (r?.pideFirma) {
      setFirma({ datos: f, motivo: r.motivo, rechazo_id: r.rechazo_id });
      throw new Error(r.motivo);
    }
    if (r) avisar(r);
    if (!r?.aceptado) throw new Error(r?.motivo);
  }
  async function firmar(datos: FormData) {
    if (!firma) return;
    const f = new FormData();
    for (const [k, v] of firma.datos) f.set(k, v);
    f.set("aprobador", String(datos.get("aprobador") ?? ""));
    f.set("pin_aprobador", String(datos.get("pin_aprobador") ?? ""));
    f.set("reenvio_de", firma.rechazo_id ?? "");
    setFirma(null);
    const r = await presupuesto(null, f);
    if (r) avisar(r);
  }
  const otros = firmantes.filter((u) => u.id !== solicitante);
  return (
    <>
    <form ref={form} className={panel} onSubmit={(ev) => ev.preventDefault()}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Cambiar el total · todos los topes se recalculan</h2>
        <GlassTabs aria-label="Tipo de cambio" size="md" value={tipo} onValueChange={setTipo}
          options={[{ value: "REDUCCION", label: "Recortar" }, { value: "ADICION", label: "Adicionar" }]} />
      </div>
      <input type="hidden" name="e" value={e} />
      <div className="flex flex-wrap items-end gap-3">
        {/* key: al cambiar de recortar a adicionar, el actor sugerido cambia (quien aportó / quien tiene saldo de compromiso). */}
        <GlassSelect key={tipo} name="actor" label={<span className={etiqueta}>{recorte ? "Actor que retira" : "Actor que aporta"}</span>} className="w-full"
          defaultValue={(recorte ? actores.find((a) => a.aportado > 0) : actores.find((a) => a.estado === "VERIFICADO" && a.compromiso > a.aportado))?.id ?? actores[0]?.id ?? null}
          options={actores.map((a) => ({ value: a.id, label: `${a.nombre} · ${a.estado} · aportó ${cop(a.aportado)} de ${cop(a.compromiso)}` }))} />
        <Field name="monto" className="flex flex-col gap-1.5">
          <FieldLabel className={etiqueta}>Monto (COP)</FieldLabel>
          <GlassInput size="lg" inputMode="numeric" required defaultValue="400000000" clearable={false} className="w-48 tabular-nums" />
        </Field>
        <Field name="motivo" className="flex flex-1 flex-col gap-1.5">
          <FieldLabel className={etiqueta}>Motivo</FieldLabel>
          <GlassInput size="lg" placeholder={recorte ? "El cooperante retira su compromiso" : "Nuevo aporte del cooperante"} clearLabel="Borrar motivo" className="w-full" />
        </Field>
      </div>
      {bloqueo ? (
        <GlassButton type="button" size="lg" material="tinted" className="mt-4 w-full bg-white/85 text-[#0468B1]" disabled>{bloqueo}</GlassButton>
      ) : (
      <GlassSlideToConfirm key={tipo} className="mt-4 rounded-full bg-white/85" shimmer={false} size="md" resetAfter={2500} onConfirm={confirmar}
        fillClassName={recorte ? "bg-red-600 text-white" : "bg-emerald-600 text-white"}
        pendingLabel="Recalculando topes" successLabel={recorte ? "Recorte registrado" : "Adición registrada"} errorLabel="Rechazado o pide firma, ver el aviso">
        {recorte ? "Desliza para recortar el total" : "Desliza para adicionar al total"}
      </GlassSlideToConfirm>
      )}
    </form>

      {/* ponytail: segunda firma en el mismo equipo (usuario + PIN de demo); el servidor revalida PIN, rol y que no sea el solicitante. */}
      <GlassDialog open={!!firma} onOpenChange={(o) => { if (!o) setFirma(null); }}>
        <GlassDialogContent>
          <GlassDialogTitle>Segunda firma</GlassDialogTitle>
          <GlassDialogDescription>{firma?.motivo}. Un usuario con rol APROBADOR, distinto de quien solicita, firma con su PIN.</GlassDialogDescription>
          <form action={firmar} className="flex flex-col gap-3">
            <GlassSelect name="aprobador" label={<span className="text-sm font-medium">Aprobador</span>} defaultValue={otros.find((u) => u.roles.includes("APROBADOR"))?.id ?? firmantes[0]?.id ?? null}
              options={firmantes.map((u) => ({ value: u.id, label: `${u.nombre} · ${u.roles.join(", ") || "sin rol aquí"}` }))} className="w-full" />
            <Field name="pin_aprobador" className="flex flex-col gap-1.5">
              <FieldLabel className="text-sm font-medium">PIN del aprobador</FieldLabel>
              <GlassInput type="password" inputMode="numeric" autoComplete="off" required clearable={false} className="w-full" />
            </Field>
            <GlassDialogFooter>
              <GlassDialogClose type="button">Cancelar</GlassDialogClose>
              <GlassDialogClose variant="solid" type="submit">Firmar y registrar</GlassDialogClose>
            </GlassDialogFooter>
          </form>
        </GlassDialogContent>
      </GlassDialog>
    </>
  );
}
