"use client";
import { useActionState, useRef, useState, startTransition, type ReactNode } from "react";
import {
  AlertTriangle, ArrowRight, Building2, CalendarClock, Check, CheckCircle2, FileText, HardHat, Loader2, ShieldAlert,
  ShieldCheck, Truck, UploadCloud, UserRound, XCircle,
} from "lucide-react";
import { analizar, registrar, type Analisis } from "./acciones";

type Tipo = "PROVEEDOR" | "CONTRATISTA";

const TIPOS: { id: Tipo; titulo: string; texto: string; icono: typeof Truck; ejemplos: string }[] = [
  { id: "PROVEEDOR", titulo: "Soy proveedor", texto: "Vendo bienes o servicios para la atención de la emergencia.", icono: Truck, ejemplos: "Agua, kits de higiene, carpas, alimentos, transporte" },
  { id: "CONTRATISTA", titulo: "Soy contratista", texto: "Ejecuto proyectos y obras de respuesta o reconstrucción.", icono: HardHat, ejemplos: "Vías, viviendas, acueductos, albergues, obras civiles" },
];

const ESTADO_VISTA = {
  EN_REVISION: { titulo: "Lista para revisión", texto: "No encontramos hallazgos. Un validador revisará tu empresa para habilitarla.", clase: "border-primary/30 bg-primary/5 text-primary", icono: ShieldCheck },
  CON_ALERTA: { titulo: "Con alertas", texto: "Puedes registrarte, pero un validador decidirá con justificación.", clase: "border-warning/50 bg-warning/15 text-foreground", icono: AlertTriangle },
  INVALIDA: { titulo: "Inválida", texto: "Con estos hallazgos la empresa no puede contratar en la emergencia.", clase: "border-destructive/30 bg-destructive/10 text-destructive", icono: XCircle },
  HABILITADA: { titulo: "Habilitada", texto: "", clase: "border-success/30 bg-success/10 text-success", icono: CheckCircle2 },
  RECHAZADA: { titulo: "Rechazada", texto: "", clase: "border-destructive/30 bg-destructive/10 text-destructive", icono: XCircle },
} as const;

const fechaLarga = (iso: string) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" }) : "—";

function antiguedad(dias: number) {
  if (dias < 0) return "sin fecha";
  const a = Math.floor(dias / 365), m = Math.floor((dias % 365) / 30);
  return a ? `${a} ${a === 1 ? "año" : "años"}${m ? ` y ${m} ${m === 1 ? "mes" : "meses"}` : ""}` : `${m} ${m === 1 ? "mes" : "meses"} (${dias} días)`;
}

export function AsistenteRegistro() {
  const form = useRef<HTMLFormElement>(null);
  const [tipo, setTipo] = useState<Tipo | null>(null);
  const [archivos, setArchivos] = useState<{ rut?: string; camara?: string }>({});
  const [analisis, analizarAccion, analizando] = useActionState(analizar, null as Analisis);
  const [resultado, registrarAccion, registrando] = useActionState(registrar, null);

  const elegirArchivo = (campo: "rut" | "camara", nombre?: string) => {
    const sig = { ...archivos, [campo]: nombre };
    setArchivos(sig);
    if (sig.rut && sig.camara && form.current) {
      const fd = new FormData(form.current);
      startTransition(() => analizarAccion(fd));
    }
  };

  const listo = analisis?.ok ? analisis : null;
  const paso = !tipo ? 1 : !listo ? 2 : 3;

  return (
    <form ref={form} onSubmit={(ev) => { ev.preventDefault(); const fd = new FormData(ev.currentTarget); startTransition(() => registrarAccion(fd)); }} className="space-y-6">
      <ol className="flex items-center gap-2 text-xs font-bold" aria-label="Pasos del registro">
        {["Tipo de empresa", "RUT y Cámara de Comercio", "Revisión y acceso"].map((t, i) => (
          <li key={t} className="flex flex-1 items-center gap-2">
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${paso > i + 1 ? "bg-success text-white" : paso === i + 1 ? "bg-primary text-white shadow-md shadow-primary/30" : "bg-muted text-muted-foreground"}`}>
              {paso > i + 1 ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
            </span>
            <span className={`hidden sm:inline ${paso === i + 1 ? "text-foreground" : "text-muted-foreground"}`}>{t}</span>
            {i < 2 && <span className={`h-0.5 flex-1 rounded-full ${paso > i + 1 ? "bg-success" : "bg-border"}`} />}
          </li>
        ))}
      </ol>

      <Bloque numero={1} titulo="¿Cómo participas en la emergencia?">
        <input type="hidden" name="tipo" value={tipo ?? ""} />
        <div className="grid gap-3 sm:grid-cols-2">
          {TIPOS.map((t) => {
            const on = tipo === t.id;
            return (
              <button key={t.id} type="button" onClick={() => setTipo(t.id)} aria-pressed={on}
                className={`flex gap-4 rounded-2xl border p-4 text-left transition ${on ? "border-primary bg-primary/[0.06] ring-2 ring-primary/20" : "bg-card hover:border-primary/40 hover:shadow-sm"}`}>
                <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${on ? "bg-primary text-white" : "bg-secondary text-primary"}`}><t.icono className="h-6 w-6" /></span>
                <span>
                  <span className="block font-bold">{t.titulo}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{t.texto}</span>
                  <span className="mt-2 block text-xs text-muted-foreground/80">{t.ejemplos}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Bloque>

      <Bloque numero={2} titulo="Adjunta el RUT y el certificado de Cámara de Comercio" apagado={!tipo}
        bajada="Los dos son obligatorios. Leemos los datos de la empresa y de las personas vinculadas para llenar el formulario por ti.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Anexo nombre="rut" titulo="RUT" detalle="PDF descargado de la DIAN" archivo={archivos.rut} onCambio={(n) => elegirArchivo("rut", n)} />
          <Anexo nombre="camara" titulo="Cámara de Comercio" detalle="Certificado de existencia y representación legal (menos de 30 días)" archivo={archivos.camara} onCambio={(n) => elegirArchivo("camara", n)} />
        </div>
        {analizando && (
          <div className="mt-4 flex items-center gap-3 rounded-2xl border bg-card p-4 text-sm animate-in fade-in">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <div>
              <p className="font-bold">Analizando los anexos…</p>
              <p className="text-muted-foreground">Leemos NIT, fechas y terceros, y consultamos Procuraduría, Contraloría, Policía, SECOP y OFAC.</p>
            </div>
          </div>
        )}
        {analisis && !analisis.ok && !analizando && <p role="alert" className="mt-4 rounded-xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive">{analisis.error}</p>}
      </Bloque>

      {listo && !analizando && <Revision a={listo} />}

      <Bloque numero={3} titulo="Datos de acceso" apagado={!listo || analizando}
        bajada="Con tu NIT y este PIN entras a tu panel para seguir el estado de tu empresa.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Correo de contacto"><input name="correo" type="email" required autoComplete="email" className={CAMPO} /></Campo>
          <Campo etiqueta="Teléfono"><input name="telefono" type="tel" inputMode="tel" autoComplete="tel" className={CAMPO} /></Campo>
          <Campo etiqueta="PIN (4 a 6 dígitos)"><input name="pin" type="password" inputMode="numeric" pattern="\d{4,6}" required autoComplete="new-password" className={CAMPO} /></Campo>
          <Campo etiqueta="Repite el PIN"><input name="pin2" type="password" inputMode="numeric" pattern="\d{4,6}" required autoComplete="new-password" className={CAMPO} /></Campo>
        </div>
        <label className="mt-4 flex items-start gap-3 rounded-xl bg-muted/60 p-3 text-sm">
          <input type="checkbox" name="ley1581" required className="mt-0.5 h-4 w-4 accent-primary" />
          <span>Autorizo el tratamiento de los datos de la empresa y de sus vinculados según la Ley 1581 de 2012. Los documentos de las personas no se publican.</span>
        </label>
        {resultado?.error && <p role="alert" className="mt-4 rounded-xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive">{resultado.error}</p>}
        <button disabled={!listo || registrando || analizando}
          className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 text-[15px] font-bold text-primary-foreground shadow-lg shadow-primary/25 transition hover:-translate-y-px hover:brightness-110 disabled:pointer-events-none disabled:opacity-50 sm:w-auto">
          {registrando ? <><Loader2 className="h-4 w-4 animate-spin" /> Registrando…</> : <>Registrar empresa <ArrowRight className="h-4 w-4" /></>}
        </button>
      </Bloque>
    </form>
  );
}

const CAMPO = "h-11 w-full rounded-xl border border-input bg-card px-3.5 text-base outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/15";

function Campo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return <label className="flex flex-col gap-1.5 text-sm font-semibold">{etiqueta}{children}</label>;
}

function Bloque({ numero, titulo, bajada, apagado, children }: { numero: number; titulo: string; bajada?: string; apagado?: boolean; children: ReactNode }) {
  return (
    <section className={`rounded-3xl border bg-card p-5 shadow-[0_10px_30px_rgba(25,35,85,0.05)] transition sm:p-6 ${apagado ? "pointer-events-none opacity-45" : ""}`} aria-disabled={apagado}>
      <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-civic">Paso {numero}</p>
      <h2 className="mt-1 font-display text-xl font-extrabold tracking-tight">{titulo}</h2>
      {bajada && <p className="mt-1 text-sm text-muted-foreground">{bajada}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Anexo({ nombre, titulo, detalle, archivo, onCambio }: { nombre: string; titulo: string; detalle: string; archivo?: string; onCambio: (n?: string) => void }) {
  return (
    <label className={`group relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition ${archivo ? "border-success/50 bg-success/5" : "border-border hover:border-primary/50 hover:bg-secondary/40"}`}>
      <input type="file" name={nombre} accept=".pdf,application/pdf" required className="sr-only" onChange={(e) => onCambio(e.target.files?.[0]?.name)} />
      <span className={`flex h-12 w-12 items-center justify-center rounded-xl ${archivo ? "bg-success text-white" : "bg-secondary text-primary group-hover:scale-105"} transition`}>
        {archivo ? <FileText className="h-6 w-6" /> : <UploadCloud className="h-6 w-6" />}
      </span>
      <span className="font-bold">{titulo} <span className="text-destructive">*</span></span>
      <span className="text-xs text-muted-foreground">{archivo ?? detalle}</span>
      {archivo && <span className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-success text-white"><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>}
    </label>
  );
}

function Revision({ a }: { a: Extract<NonNullable<Analisis>, { ok: true }> }) {
  const v = ESTADO_VISTA[a.evaluacion.estado];
  const f = a.ficha;
  return (
    <section className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
      <div className={`flex gap-4 rounded-3xl border p-5 ${v.clase}`}>
        <v.icono className="mt-0.5 h-7 w-7 shrink-0" />
        <div className="min-w-0">
          <p className="font-display text-lg font-extrabold">Resultado preliminar: {v.titulo}</p>
          <p className="text-sm opacity-90">{v.texto}</p>
          {a.evaluacion.motivos.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm text-foreground">
              {a.evaluacion.motivos.map((m) => <li key={m} className="flex gap-2"><span aria-hidden>•</span>{m}</li>)}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-3xl border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-xl font-extrabold tracking-tight"><Building2 className="h-5 w-5 text-primary" /> Datos leídos de los anexos</h2>
          <span className="rounded-full bg-secondary px-3 py-1 text-[11px] font-bold text-primary">{f.metodo === "REGLAS" ? "Lectura automática" : "Lectura automática + IA"}</span>
        </div>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Dato t="Razón social" v={f.razon_social} ancho />
          <Dato t="NIT" v={f.nit ? `${f.nit}${f.dv ? `-${f.dv}` : ""}` : ""} nota={f.nit_rut && f.nit_camara ? (f.nit_rut === f.nit_camara ? "Coincide en RUT y Cámara" : "No coincide entre anexos") : ""} />
          <Dato t="Constitución" v={fechaLarga(f.fecha_constitucion)} nota={f.fuente_fecha} />
          <Dato t="Antigüedad" v={antiguedad(a.evaluacion.antiguedad_dias)} icono={<CalendarClock className="h-4 w-4" />} mal={a.evaluacion.antiguedad_dias >= 0 && a.evaluacion.antiguedad_dias <= a.evaluacion.minimo_dias}
            nota={`Mínimo: más de ${a.evaluacion.minimo_dias} días`} />
          <Dato t="Matrícula" v={f.estado_matricula} />
          <Dato t="Actividad (CIIU)" v={[f.ciiu, f.actividad].filter(Boolean).join(" · ")} ancho />
          <Dato t="Domicilio" v={[f.direccion, f.municipio].filter(Boolean).join(", ")} ancho />
        </dl>
      </div>

      <div className="rounded-3xl border bg-card p-5 sm:p-6">
        <h2 className="flex items-center gap-2 font-display text-xl font-extrabold tracking-tight"><UserRound className="h-5 w-5 text-primary" /> Terceros relacionados ({a.terceros.length})</h2>
        <p className="mt-1 text-sm text-muted-foreground">Representantes, socios, junta directiva y revisor fiscal, con su revisión de antecedentes.</p>
        <ul className="mt-4 divide-y rounded-2xl border">
          {a.empresa && (
            <Fila nombre={f.razon_social} rol="La empresa" doc={`NIT ${f.nit}`} estado={a.empresa.estado} hallazgos={a.empresa.hallazgos} />
          )}
          {a.terceros.map((t) => <Fila key={`${t.documento}-${t.rol}`} nombre={t.nombre} rol={t.rol} doc={`${t.tipo_documento} ${t.documento}`} estado={t.estado} hallazgos={t.hallazgos} />)}
          {!a.terceros.length && <li className="p-4 text-sm text-muted-foreground">No se encontraron personas vinculadas en los anexos.</li>}
        </ul>
      </div>
    </section>
  );
}

function Dato({ t, v, nota, ancho, icono, mal }: { t: string; v: string; nota?: string; ancho?: boolean; icono?: ReactNode; mal?: boolean }) {
  return (
    <div className={`rounded-2xl bg-muted/50 p-3.5 ${ancho ? "sm:col-span-2 lg:col-span-1" : ""}`}>
      <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">{t}</dt>
      <dd className={`mt-1 flex items-center gap-1.5 font-bold ${mal ? "text-destructive" : ""} ${v ? "" : "text-muted-foreground"}`}>{icono}{v || "No encontrado"}</dd>
      {nota && <p className="mt-0.5 text-xs text-muted-foreground">{nota}</p>}
    </div>
  );
}

function Fila({ nombre, rol, doc, estado, hallazgos }: { nombre: string; rol: string; doc: string; estado: string; hallazgos: string[] }) {
  const tono = estado === "BLOQUEA" ? "bg-destructive/10 text-destructive" : estado === "ALERTA" ? "bg-warning/20 text-foreground" : "bg-success/10 text-success";
  const texto = estado === "BLOQUEA" ? "Con impedimento" : estado === "ALERTA" ? "Revisar" : "Sin hallazgos";
  const Icono = estado === "BLOQUEA" ? ShieldAlert : estado === "ALERTA" ? AlertTriangle : ShieldCheck;
  return (
    <li className="flex flex-wrap items-start gap-3 p-4">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-bold text-primary">
        {nombre.split(" ").slice(0, 2).map((p) => p[0]).join("")}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold">{nombre}</p>
        <p className="text-xs text-muted-foreground">{rol} · {doc}</p>
        {hallazgos.length > 0 && <ul className="mt-1.5 space-y-0.5 text-xs">{hallazgos.map((h) => <li key={h}>• {h}</li>)}</ul>}
      </div>
      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${tono}`}><Icono className="h-3.5 w-3.5" />{texto}</span>
    </li>
  );
}
