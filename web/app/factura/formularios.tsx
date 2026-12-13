"use client";
import { useActionState, useEffect, useState, startTransition, type ReactNode } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { cargarFactura, pagar, registrarRecibido, resolverAlerta, type Resultado } from "./acciones";
import { FormularioConFirma } from "../cuadre/sobregiro";

export type AsignacionOpcion = { id: string; rubro: string; nit: string; razon: string; saldo: number };
export type Item = { codigo: string; nombre: string; unidad: string; techo: number | null };
export type FacturaOpcion = { id: string; numero: string; nit: string; total: number; causado: number; pagado: number; estado: string;
  lineas: { linea: number; item: string; cantidad: number; precio: number }[] };

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");
const panel = "rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur-sm";
const etiqueta = "text-sm font-medium text-white/90";

// Regla 3: todo veredicto dice su regla y su motivo. Un rechazo se queda en pantalla hasta que lo cierran.
function avisar(r: NonNullable<Resultado>) {
  if (r.aceptado) toast.success("Registrado en el libro", { description: r.motivo });
  else toast.error(`Rechazado por ${r.regla}`, { description: r.motivo, duration: Infinity });
}

function Formulario({ accion, enviar, falta, children }: {
  accion: (p: Resultado, f: FormData) => Promise<Resultado>; enviar: string; falta: string | null; children: ReactNode;
}) {
  const [r, ejecutar, pendiente] = useActionState(accion, null);
  useEffect(() => { if (r) avisar(r); }, [r]);
  // onSubmit en vez de action: React no limpia el formulario tras cada veredicto (se puede reintentar el ataque).
  return (
    <form className="flex flex-col gap-3" onSubmit={(ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget); startTransition(() => ejecutar(f)); }}>
      {children}
      <GlassButton type="submit" size="lg" material="tinted" className="self-end bg-accent text-accent-foreground" disabled={pendiente || !!falta}>
        {falta ?? (pendiente ? "Evaluando…" : enviar)}
      </GlassButton>
    </form>
  );
}

function Campo({ name, label, defaultValue, placeholder, numerico, type, className = "" }: {
  name: string; label: string; defaultValue?: string; placeholder?: string; numerico?: boolean; type?: string; className?: string;
}) {
  return (
    <Field name={name} className={`flex flex-col gap-1.5 ${className}`}>
      <FieldLabel className={etiqueta}>{label}</FieldLabel>
      <GlassInput size="md" type={type} inputMode={numerico ? "decimal" : undefined} defaultValue={defaultValue} placeholder={placeholder}
        clearable={false} className={`w-full ${numerico ? "tabular-nums" : ""}`} />
    </Field>
  );
}

export function Ciclo({ e, asignaciones, items, facturas, falta }: {
  e: string; asignaciones: AsignacionOpcion[]; items: Item[]; facturas: FacturaOpcion[];
  falta: Record<"FACTURA" | "RECIBIDO" | "PAGO", string | null>;
}) {
  const [paso, setPaso] = useState("FACTURA");
  return (
    <div className={panel}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Cada paso pasa por la compuerta y queda en el libro</h2>
        <GlassTabs aria-label="Paso del ciclo" size="md" className="bg-white/85" value={paso} onValueChange={setPaso}
          options={[{ value: "FACTURA", label: "1 · Cargar factura" }, { value: "RECIBIDO", label: "2 · Registrar recibido" }, { value: "PAGO", label: "3 · Pagar" }]} />
      </div>
      {paso === "FACTURA" && <CargarFactura e={e} asignaciones={asignaciones} items={items} falta={falta.FACTURA} />}
      {paso === "RECIBIDO" && <Recibido e={e} facturas={facturas.filter((f) => f.estado === "PENDIENTE_SOPORTE")} items={items} falta={falta.RECIBIDO} />}
      {paso === "PAGO" && <Pagar e={e} facturas={facturas.filter((f) => f.estado !== "RECHAZADA" && f.estado !== "CARGADA")} falta={falta.PAGO} />}
    </div>
  );
}

function CargarFactura({ e, asignaciones, items, falta }: { e: string; asignaciones: AsignacionOpcion[]; items: Item[]; falta: string | null }) {
  const [asig, setAsig] = useState(asignaciones[0]?.id ?? "");
  const [n, setN] = useState(1);
  const a = asignaciones.find((x) => x.id === asig);
  if (!asignaciones.length) return <p className="text-white/85">No hay asignaciones con saldo por facturar. Asigná primero en el cuadre.</p>;
  return (
    <Formulario accion={cargarFactura} enviar="Cargar factura" falta={falta}>
      <input type="hidden" name="e" value={e} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <GlassSelect name="asignacion" label={<span className={etiqueta}>Asignación (de ella cuelga la factura)</span>} value={asig} onValueChange={(v) => setAsig(v ?? "")}
          options={asignaciones.map((x) => ({ value: x.id, label: `${x.id} · ${x.rubro} · ${x.razon} · por facturar ${cop(x.saldo)}` }))} className="w-full md:col-span-2" />
        {/* key: al cambiar de asignación el NIT sugerido cambia; se puede editar para probar el ataque de otro proveedor */}
        <Campo key={a?.nit} name="nit" label="NIT del emisor" defaultValue={a?.nit ?? ""} />
        <Campo name="numero" label="Número de factura" placeholder="FE-1001" />
        <Campo name="cufe" label="CUFE (DIAN)" placeholder="código único de la factura electrónica" className="md:col-span-2" />
        <Campo name="fecha" label="Fecha de emisión" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
        <Field className="flex flex-col gap-1.5">
          <FieldLabel className={etiqueta}>PDF o XML (opcional, SHA-256 para D3)</FieldLabel>
          <input type="file" name="archivo" accept=".pdf,.xml" className="rounded-xl bg-white/85 px-3 py-2 text-sm text-neutral-900" />
        </Field>
      </div>
      <fieldset className="mt-1 space-y-2">
        <legend className={`${etiqueta} mb-1`}>Líneas</legend>
        {Array.from({ length: n }, (_, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <GlassSelect name={`item_${i}`} label={<span className={etiqueta}>Ítem del catálogo</span>} defaultValue={items[0]?.codigo ?? null} className="w-full"
              options={items.map((it) => ({ value: it.codigo, label: `${it.nombre} · techo ${it.techo ? cop(it.techo) : "sin techo"} / ${it.unidad}` }))} />
            <Campo name={`cantidad_${i}`} label="Cantidad" defaultValue="10" numerico />
            <Campo name={`precio_${i}`} label="Precio unitario (COP)" defaultValue={String(items[0]?.techo ?? "")} numerico />
          </div>
        ))}
        <div className="flex gap-2">
          {n < 5 && <GlassButton type="button" size="sm" onClick={() => setN(n + 1)}>Agregar línea</GlassButton>}
          {n > 1 && <GlassButton type="button" size="sm" onClick={() => setN(n - 1)}>Quitar línea</GlassButton>}
        </div>
      </fieldset>
    </Formulario>
  );
}

function Recibido({ e, facturas, items, falta }: { e: string; facturas: FacturaOpcion[]; items: Item[]; falta: string | null }) {
  const [id, setId] = useState(facturas[0]?.id ?? "");
  const f = facturas.find((x) => x.id === id);
  const nombre = (c: string) => items.find((it) => it.codigo === c)?.nombre ?? c;
  if (!facturas.length) return <p className="text-white/85">No hay facturas aceptadas pendientes de soporte.</p>;
  return (
    <Formulario accion={registrarRecibido} enviar="Registrar constancia" falta={falta}>
      <input type="hidden" name="e" value={e} />
      <GlassSelect name="factura" label={<span className={etiqueta}>Factura pendiente de soporte</span>} value={id} onValueChange={(v) => setId(v ?? "")} className="w-full"
        options={facturas.map((x) => ({ value: x.id, label: `${x.numero} · NIT ${x.nit} · ${cop(x.total)}` }))} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Campo name="lugar" label="Dónde se recibió" placeholder="Bodega municipal de Quibdó" className="md:col-span-2" />
        <Campo name="municipio" label="Municipio (DANE)" defaultValue="27001" />
      </div>
      <div key={id} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {f?.lineas.map((l) => (
          <Campo key={l.linea} name={`recibida_${l.linea}`} label={`Recibidas · línea ${l.linea}: ${nombre(l.item)} (facturadas ${l.cantidad})`} defaultValue={String(l.cantidad)} numerico />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Campo name="evidencia" label="Firma o referencia de la foto" placeholder="Firma de quien entrega · acta 0045" />
        <Field className="flex flex-col gap-1.5">
          <FieldLabel className={etiqueta}>Foto (opcional)</FieldLabel>
          <input type="file" name="foto" accept="image/*" className="rounded-xl bg-white/85 px-3 py-2 text-sm text-neutral-900" />
        </Field>
      </div>
    </Formulario>
  );
}

function Pagar({ e, facturas, falta }: { e: string; facturas: FacturaOpcion[]; falta: string | null }) {
  const [id, setId] = useState(facturas[0]?.id ?? "");
  const f = facturas.find((x) => x.id === id);
  if (!facturas.length) return <p className="text-white/85">No hay facturas aceptadas.</p>;
  return (
    <Formulario accion={pagar} enviar="Girar" falta={falta}>
      <input type="hidden" name="e" value={e} />
      {/* Se listan también las facturas sin recibido: la compuerta es la que dice que no (invariante 3), y queda en el libro. */}
      <GlassSelect name="factura" label={<span className={etiqueta}>Factura</span>} value={id} onValueChange={(v) => setId(v ?? "")} className="w-full"
        options={facturas.map((x) => ({ value: x.id, label: `${x.numero} · ${x.estado} · causado ${cop(x.causado)} · pagado ${cop(x.pagado)}` }))} />
      <Campo key={id} name="monto" label="Monto del giro (COP)" defaultValue={String(f ? Math.max(f.causado - f.pagado, 0) || f.total : "")} numerico />
    </Formulario>
  );
}

export type Retencion = { id: string; factura: string; regla: string; detalle: string };
type Firmante = { id: string; nombre: string; roles: string[] };

// Salida de un pago retenido (ADR 0007): REVISOR_COMPRAS propone RESUELTA o DESCARTADA con justificación y un APROBADOR
// distinto (y que no cargó la factura) firma con su PIN. Solo RESUELTA libera el giro; todo queda en el libro.
export function Retenciones({ e, filas, falta, firmantes, solicitante }: {
  e: string; filas: Retencion[]; falta: string | null; firmantes: Firmante[]; solicitante: string | null;
}) {
  if (!filas.length) return null;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {filas.map((r) => (
        <div key={r.id} className="rounded-md border border-ink-foreground/15 bg-ink p-4 text-ink-foreground">
          <p className="text-base font-semibold">{r.factura} · <span className="font-mono">{r.regla}</span> · pago retenido</p>
          <p className="mt-1 text-sm text-white/85">{r.detalle}</p>
          <div className="mt-3">
            <FormularioConFirma accion={resolverAlerta} enviar="Resolver con dos firmas" falta={falta} firmantes={firmantes} solicitante={solicitante}>
              <input type="hidden" name="e" value={e} />
              <input type="hidden" name="alerta" value={r.id} />
              <GlassSelect name="resolucion" label={<span className={etiqueta}>Resolución</span>} defaultValue="RESUELTA" className="w-full"
                options={[{ value: "RESUELTA", label: "RESUELTA · revisada y autorizada: libera el pago" }, { value: "DESCARTADA", label: "DESCARTADA · se cierra sin pagar la factura" }]} />
              <Campo name="motivo" label="Justificación (obligatoria)" placeholder="Cotización de emergencia adjunta; precio de flete incluido" />
            </FormularioConFirma>
          </div>
        </div>
      ))}
    </div>
  );
}
