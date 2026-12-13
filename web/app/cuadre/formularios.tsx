"use client";
import { useActionState, useEffect, useRef, useState, startTransition, type ReactNode } from "react";
import { toast } from "@/components/liquid-glass/glass-toast";
import { boton, botonSecundario, campo } from "@/components/panel";
import { asignar, presupuesto, type Resultado } from "./acciones";

// Regla 3: todo veredicto dice su regla y su motivo. Un rechazo se queda en pantalla hasta que lo cierran.
function avisar(r: NonNullable<Resultado>) {
  if (r.aceptado) toast.success("Registrado en el libro", { description: r.motivo });
  else toast.error(`Rechazado por ${r.regla}`, { description: r.motivo, duration: Infinity });
}

const panel = "rounded-2xl bg-card p-4 text-card-foreground shadow-sm";
const etiqueta = "flex flex-col gap-1.5 text-sm font-medium";
const botonAcento = "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-bold text-accent-foreground transition hover:brightness-105 disabled:pointer-events-none disabled:opacity-50";

type Firmante = { id: string; nombre: string; roles: string[] };

// Segunda firma en el mismo equipo (usuario + PIN). El servidor revalida PIN, rol y que no sea el solicitante.
function SegundaFirma({ abierto, motivo, firmantes, solicitante, accion, cerrar, enviar }: {
  abierto: boolean; motivo?: string; firmantes: Firmante[]; solicitante: string | null;
  accion: (datos: FormData) => void; cerrar: () => void; enviar: ReactNode;
}) {
  if (!abierto) return null;
  const otros = firmantes.filter((u) => u.id !== solicitante);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={cerrar}>
      <div role="dialog" aria-modal="true" aria-labelledby="segunda-firma" className="w-full max-w-md rounded-2xl bg-card p-5 text-card-foreground shadow-xl"
        onClick={(ev) => ev.stopPropagation()}>
        <h2 id="segunda-firma" className="text-lg font-bold">Segunda firma</h2>
        <p className="mt-1 text-sm text-muted-foreground">{motivo}. Un usuario con rol APROBADOR, distinto de quien solicita, firma con su PIN.</p>
        <form action={accion} className="mt-4 flex flex-col gap-3">
          <label className={etiqueta}>Aprobador
            <select name="aprobador" className={campo} defaultValue={otros.find((u) => u.roles.includes("APROBADOR"))?.id ?? firmantes[0]?.id}>
              {firmantes.map((u) => <option key={u.id} value={u.id}>{u.nombre} · {u.roles.join(", ") || "sin rol aquí"}</option>)}
            </select>
          </label>
          <label className={etiqueta}>PIN del aprobador
            <input name="pin_aprobador" type="password" inputMode="numeric" autoComplete="off" required className={campo} />
          </label>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" className={botonSecundario} onClick={cerrar}>Cancelar</button>
            <button type="submit" className={boton}>{enviar}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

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
        <label className={etiqueta}>Rubro
          <select name="rubro" className={campo} defaultValue={rubros[0]?.value}>
            {rubros.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Monto (COP)
          <input name="monto" inputMode="numeric" required pattern="[0-9.\s$]+" title="Solo números" placeholder="0" className={`${campo} tabular-nums sm:w-48`} />
        </label>
        <label className={`${etiqueta} sm:col-span-2`}>Proveedor
          <select name="nit" className={campo} defaultValue={proveedores[0]?.nit}>
            {proveedores.map((p) => <option key={p.nit} value={p.nit}>{p.razon_social} · {p.estado}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Si la compuerta exige segunda firma, se pide al aprobador aquí mismo.</p>
        <button type="submit" className={botonAcento} disabled={pendiente || !!falta}>
          {falta ?? (pendiente ? "Evaluando…" : "Asignar")}
        </button>
      </div>
    </form>
    <SegundaFirma abierto={abierto} motivo={r?.motivo} firmantes={firmantes} solicitante={solicitante} accion={firmar}
      cerrar={() => setCerrado(r)} enviar="Firmar y asignar" />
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
  const [tipo, setTipo] = useState("REDUCCION");
  const [firma, setFirma] = useState<{ datos: FormData; motivo: string; rechazo_id?: string } | null>(null);
  const [pendiente, setPendiente] = useState(false);
  const recorte = tipo === "REDUCCION";
  const bloqueo = falta[recorte ? "REDUCCION" : "ADICION"];
  async function confirmar(f: FormData) {
    f.set("tipo", tipo);
    setPendiente(true);
    const r = await presupuesto(null, f).finally(() => setPendiente(false));
    if (r?.pideFirma) setFirma({ datos: f, motivo: r.motivo, rechazo_id: r.rechazo_id });
    else if (r) avisar(r);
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
  const pestana = (v: string, texto: string) => (
    <button type="button" role="tab" aria-selected={tipo === v} onClick={() => setTipo(v)}
      className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${tipo === v ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
      {texto}
    </button>
  );
  return (
    <>
    <form className={panel} onSubmit={(ev) => { ev.preventDefault(); confirmar(new FormData(ev.currentTarget)); }}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Cambiar el total · todos los topes se recalculan</h2>
        <div role="tablist" aria-label="Tipo de cambio" className="flex gap-1 rounded-xl bg-muted p-1">
          {pestana("REDUCCION", "Recortar")}
          {pestana("ADICION", "Adicionar")}
        </div>
      </div>
      <input type="hidden" name="e" value={e} />
      <div className="flex flex-wrap items-end gap-3">
        {/* key: al cambiar de recortar a adicionar, el actor sugerido cambia (quien aportó / quien tiene saldo de compromiso). */}
        <label className={`${etiqueta} w-full`}>{recorte ? "Actor que retira" : "Actor que aporta"}
          <select key={tipo} name="actor" className={campo}
            defaultValue={(recorte ? actores.find((a) => a.aportado > 0) : actores.find((a) => a.estado === "VERIFICADO" && a.compromiso > a.aportado))?.id ?? actores[0]?.id}>
            {actores.map((a) => <option key={a.id} value={a.id}>{a.nombre} · {a.estado} · aportó {cop(a.aportado)} de {cop(a.compromiso)}</option>)}
          </select>
        </label>
        <label className={etiqueta}>Monto (COP)
          <input name="monto" inputMode="numeric" required placeholder="0" className={`${campo} w-48 tabular-nums`} />
        </label>
        <label className={`${etiqueta} flex-1`}>Motivo
          <input name="motivo" placeholder={recorte ? "Por qué baja el compromiso del actor" : "Soporte del nuevo aporte"} className={campo} />
        </label>
      </div>
      <button type="submit" disabled={!!bloqueo || pendiente}
        className={`${boton} mt-4 w-full ${bloqueo ? "" : recorte ? "bg-red-600 shadow-none" : "bg-emerald-600 shadow-none"}`}>
        {bloqueo ?? (pendiente ? "Recalculando topes…" : recorte ? "Recortar el total" : "Adicionar al total")}
      </button>
    </form>
    <SegundaFirma abierto={!!firma} motivo={firma?.motivo} firmantes={firmantes} solicitante={solicitante} accion={firmar}
      cerrar={() => setFirma(null)} enviar="Firmar y registrar" />
    </>
  );
}
