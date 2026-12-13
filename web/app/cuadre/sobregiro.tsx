"use client";
// Cola de reprogramación (SPEC §2): cada rubro SOBREGIRADO con su cifra exacta y las tres salidas, todas al libro.
import { useActionState, useEffect, useRef, useState, startTransition, type ReactNode } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassDialog, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogClose, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { toast } from "@/components/liquid-glass/glass-toast";
import { aceptarSobregiro, liberar, moverPeso, type Resultado } from "./acciones";

type Firmante = { id: string; nombre: string; roles: string[] };
type Accion = (prev: Resultado, f: FormData) => Promise<Resultado>;

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");
const etiqueta = "text-sm font-medium";

function avisar(r: NonNullable<Resultado>) {
  if (r.aceptado) toast.success("Registrado en el libro", { description: r.motivo });
  else toast.error(`Rechazado por ${r.regla}`, { description: r.motivo, duration: Infinity });
}

// Formulario que pasa por la compuerta y, si ella exige otra firma, abre el modal del aprobador y reenvía lo mismo.
// ponytail: segunda firma en el mismo equipo (usuario + PIN de demo); producción: cola de pendientes con sesión propia.
export function FormularioConFirma({ accion, children, enviar, falta, firmantes, solicitante }: {
  accion: Accion; children: ReactNode; enviar: string; falta: string | null; firmantes: Firmante[]; solicitante: string | null;
}) {
  const ultimo = useRef<FormData | null>(null);
  const [r, ejecutar, pendiente] = useActionState(accion, null);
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
    startTransition(() => ejecutar(f));
  }
  const otros = firmantes.filter((u) => u.id !== solicitante);
  return (
    <>
      <form className="flex flex-col gap-3" onSubmit={(ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget);
        ultimo.current = f;
        startTransition(() => ejecutar(f));
      }}>
        {children}
        <GlassButton type="submit" size="md" material="tinted" className="self-end bg-accent text-accent-foreground" disabled={pendiente || !!falta}>
          {falta ?? (pendiente ? "Evaluando…" : enviar)}
        </GlassButton>
      </form>
      <GlassDialog open={abierto} onOpenChange={(o) => { if (!o) setCerrado(r); }}>
        <GlassDialogContent>
          <GlassDialogTitle>Segunda firma</GlassDialogTitle>
          <GlassDialogDescription>{r?.motivo}. Un usuario con rol APROBADOR, distinto de quien solicita, firma con su PIN.</GlassDialogDescription>
          <form action={firmar} className="flex flex-col gap-3">
            <GlassSelect name="aprobador" label={<span className={etiqueta}>Aprobador</span>}
              defaultValue={otros.find((u) => u.roles.includes("APROBADOR"))?.id ?? firmantes[0]?.id ?? null}
              options={firmantes.map((u) => ({ value: u.id, label: `${u.nombre} · ${u.roles.join(", ") || "sin rol aquí"}` }))} className="w-full" />
            <Field name="pin_aprobador" className="flex flex-col gap-1.5">
              <FieldLabel className={etiqueta}>PIN del aprobador</FieldLabel>
              <GlassInput type="password" inputMode="numeric" autoComplete="off" required clearable={false} className="w-full" />
            </Field>
            <GlassDialogFooter>
              <GlassDialogClose type="button">Cancelar</GlassDialogClose>
              <GlassDialogClose variant="solid" type="submit">Firmar</GlassDialogClose>
            </GlassDialogFooter>
          </form>
        </GlassDialogContent>
      </GlassDialog>
    </>
  );
}

function Monto({ defecto, etiquetaTexto = "Monto (COP)" }: { defecto: number; etiquetaTexto?: string }) {
  return (
    <Field name="monto" className="flex flex-col gap-1.5">
      <FieldLabel className={etiqueta}>{etiquetaTexto}</FieldLabel>
      <GlassInput size="md" inputMode="numeric" required pattern="[0-9.\s$]+" defaultValue={String(defecto)} clearable={false} className="w-full tabular-nums" />
    </Field>
  );
}

export type FilaSobregiro = { rubro: string; nombre: string; tope: number; comprometido: number; sobregiro: number; aceptado: number };
export type Origen = { rubro: string; nombre: string; disponible: number };
export type Liberable = { id: string; rubro: string; proveedor: string; liberable: number };

export function ColaSobregiro({ e, filas, origenes, liberables, falta, firmantes, solicitante }: {
  e: string; filas: FilaSobregiro[]; origenes: Origen[]; liberables: Liberable[]; falta: string | null; firmantes: Firmante[]; solicitante: string | null;
}) {
  return (
    <section aria-labelledby="cola" className="space-y-3">
      <h2 id="cola" className="text-lg font-semibold">Cola de reprogramación · rubros sobregirados</h2>
      <p className="text-sm text-muted-foreground">Nada se cancela solo: el rubro queda bloqueado para asignaciones nuevas hasta que el coordinador elija una salida. Las tres quedan en el libro.</p>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {filas.map((f) => (
          <Salidas key={f.rubro} e={e} f={f} origenes={origenes.filter((o) => o.rubro !== f.rubro)}
            liberables={liberables.filter((l) => l.rubro === f.rubro)} falta={falta} firmantes={firmantes} solicitante={solicitante} />
        ))}
      </div>
    </section>
  );
}

function Salidas({ e, f, origenes, liberables, falta, firmantes, solicitante }: {
  e: string; f: FilaSobregiro; origenes: Origen[]; liberables: Liberable[]; falta: string | null; firmantes: Firmante[]; solicitante: string | null;
}) {
  const [salida, setSalida] = useState("mover");
  const aceptado = f.aceptado >= f.sobregiro;
  const comun = { falta, firmantes, solicitante };
  const mejor = origenes.reduce<Origen | null>((a, o) => (!a || o.disponible > a.disponible ? o : a), null);
  return (
    <div className="rounded-md border border-ink-foreground/15 bg-ink p-4 text-ink-foreground">
      <p className="text-base font-semibold">
        {f.nombre}: comprometido {cop(f.comprometido)}, tope {cop(f.tope)} → sobregiro {cop(f.sobregiro)}
      </p>
      <p className="mt-1 text-sm text-white/80">
        {aceptado ? `Sobregiro aceptado con dos firmas (${cop(f.aceptado)}); sigue bloqueado para asignaciones nuevas.` : "Pendiente de resolver."}
      </p>
      {!aceptado && (
        <div className="mt-3 space-y-3">
          <GlassTabs aria-label={`Salida para ${f.rubro}`} size="sm" className="bg-white/85" value={salida} onValueChange={setSalida}
            options={[{ value: "mover", label: "Mover peso" }, { value: "liberar", label: "Liberar saldo" }, { value: "aceptar", label: "Aceptar" }]} />
          {salida === "mover" && (
            <FormularioConFirma accion={moverPeso} enviar="Reprogramar" {...comun}>
              <input type="hidden" name="e" value={e} />
              <input type="hidden" name="a" value={f.rubro} />
              <GlassSelect name="de" label={<span className={etiqueta}>Desde el rubro</span>} defaultValue={mejor?.rubro ?? null} className="w-full"
                options={origenes.map((o) => ({ value: o.rubro, label: `${o.rubro} · ${o.nombre} · disponible ${cop(o.disponible)}` }))} />
              <Monto defecto={f.sobregiro} etiquetaTexto="Cupo a mover (COP)" />
              <GlassSelect name="marcar" label={<span className={etiqueta}>Si el origen queda por debajo de lo comprometido</span>} defaultValue="no" className="w-full"
                options={[{ value: "no", label: "Rechazar la reprogramación" }, { value: "si", label: "Dejarlo SOBREGIRADO (marcado explícitamente)" }]} />
            </FormularioConFirma>
          )}
          {salida === "liberar" && (liberables.length ? (
            <FormularioConFirma accion={liberar} enviar="Liberar" {...comun}>
              <input type="hidden" name="e" value={e} />
              <GlassSelect name="asignacion" label={<span className={etiqueta}>Asignación con saldo no facturado</span>} defaultValue={liberables[0].id} className="w-full"
                options={liberables.map((l) => ({ value: l.id, label: `${l.id} · NIT ${l.proveedor} · liberable ${cop(l.liberable)}` }))} />
              <Monto defecto={Math.min(f.sobregiro, liberables[0].liberable)} />
            </FormularioConFirma>
          ) : <p className="text-sm text-white/80">No hay asignaciones de {f.rubro} con saldo sin facturar.</p>)}
          {salida === "aceptar" && (
            <FormularioConFirma accion={aceptarSobregiro} enviar="Aceptar con dos firmas" {...comun}>
              <input type="hidden" name="e" value={e} />
              <input type="hidden" name="rubro" value={f.rubro} />
              <Field name="motivo" className="flex flex-col gap-1.5">
                <FieldLabel className={etiqueta}>Justificación</FieldLabel>
                <GlassInput size="md" required placeholder="Brigadas ya contratadas y en terreno" clearLabel="Borrar justificación" className="w-full" />
              </Field>
            </FormularioConFirma>
          )}
        </div>
      )}
    </div>
  );
}
