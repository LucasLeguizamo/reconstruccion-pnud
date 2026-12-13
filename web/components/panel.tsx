// Piezas de layout de los paneles por actor (ADR 0029). Server components planos con UI SDK: cifras y alertas tienen
// que leerse bien en un proyector y en un celular de 390 px.
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function Encabezado({ antetitulo, titulo, bajada, children }: { antetitulo: string; titulo: string; bajada?: string; children?: ReactNode }) {
  return (
    <section className="bg-gradient-to-br from-[#0468B1] via-[#0b4f8a] to-[#0f766e] text-white">
      <div className="mx-auto max-w-7xl px-4 pt-6 pb-6 sm:px-6 sm:pt-8">
        <p className="text-xs font-medium tracking-wide text-white/75 uppercase sm:text-sm">{antetitulo}</p>
        <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">{titulo}</h1>
        {bajada && <p className="mt-1 max-w-2xl text-white/85">{bajada}</p>}
        {children && <div className="mt-5">{children}</div>}
      </div>
    </section>
  );
}

// Veredicto de la última acción (viene en ?ok= o ?err=). Todo rechazo dice su regla y su motivo (AGENTS.md regla 3).
export function Veredicto({ ok, err }: { ok?: string; err?: string }) {
  if (!ok && !err) return null;
  return (
    <div role={err ? "alert" : "status"} className={`rounded-lg border-l-4 p-4 text-base ${err ? "border-red-700 bg-red-50 text-red-950" : "border-emerald-700 bg-emerald-50 text-emerald-950"}`}>
      <strong>{err ? "Rechazado · " : "Registrado · "}</strong>{err ?? ok}
    </div>
  );
}

export function Kpi({ etiqueta, valor, tono = "neutro", nota }: { etiqueta: string; valor: string; tono?: "neutro" | "bien" | "mal"; nota?: string }) {
  const color = tono === "mal" ? "text-red-700" : tono === "bien" ? "text-emerald-700" : "text-foreground";
  return (
    <Card size="sm">
      <CardContent>
        <p className="text-sm text-muted-foreground">{etiqueta}</p>
        <p className={`text-2xl font-semibold tabular-nums sm:text-3xl ${color}`}>{valor}</p>
        {nota && <p className="mt-1 text-xs text-muted-foreground">{nota}</p>}
      </CardContent>
    </Card>
  );
}

export function Seccion({ id, titulo, children, accion }: { id: string; titulo: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">{titulo}</h2>
        {accion}
      </div>
      {children}
    </section>
  );
}

export function Tarjeta({ titulo, children, className = "" }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader><CardTitle>{titulo}</CardTitle></CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

// Estado → color. El texto va siempre escrito: el color nunca es la única señal.
const TONO: Record<string, string> = {
  ABIERTO: "bg-emerald-600 text-white", ALERTA: "bg-yellow-400 text-yellow-950", CRITICO: "bg-orange-500 text-white",
  BLOQUEADO: "bg-red-600 text-white", SOBREGIRADO: "bg-red-900 text-white",
  VALIDADO: "bg-emerald-600 text-white", VALIDADO_CON_ALERTA: "bg-yellow-400 text-yellow-950", NO_VALIDADO: "bg-red-600 text-white", PENDIENTE: "bg-zinc-500 text-white",
  APROBADA: "bg-emerald-600 text-white", BLOQUEADA: "bg-red-600 text-white", ASIGNADA: "bg-[#0468B1] text-white",
  ANUNCIADA: "bg-zinc-500 text-white", RECIBIDA: "bg-yellow-400 text-yellow-950", CONCILIADA: "bg-emerald-600 text-white",
  SIN_VERIFICAR: "bg-zinc-500 text-white", EN_REVISION: "bg-yellow-400 text-yellow-950", CONFIRMADO: "bg-red-700 text-white", DESCARTADO: "bg-zinc-300 text-zinc-900",
  OK: "bg-emerald-600 text-white", NO_REGISTRADO: "bg-red-600 text-white", SOBRECUPO: "bg-red-600 text-white", FUERA_DE_RUBRO: "bg-orange-500 text-white",
  RUBRO_MAL_ASIGNADO: "bg-orange-500 text-white", DIFERENCIA_VALOR: "bg-yellow-400 text-yellow-950",
  BLOQUEA: "bg-red-600 text-white", INFO: "bg-zinc-500 text-white", ABIERTA: "bg-yellow-400 text-yellow-950", RESUELTA: "bg-emerald-600 text-white",
  PENDIENTE_SOPORTE: "bg-yellow-400 text-yellow-950", PAGADA: "bg-emerald-700 text-white", RECHAZADA: "bg-red-600 text-white",
};
export const Sello = ({ estado }: { estado: string }) => <Badge className={TONO[estado] ?? "bg-zinc-500 text-white"}>{estado}</Badge>;

export function Pestanas({ base, e, actual, items }: { base: string; e: string; actual: string; items: [string, string][] }) {
  return (
    <nav aria-label="Secciones" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
      {items.map(([v, etiqueta]) => (
        <Link key={v} href={`${base}?e=${encodeURIComponent(e)}&v=${v}`} aria-current={actual === v ? "page" : undefined}
          className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${actual === v ? "border-white bg-white text-[#0468B1]" : "border-white/40 text-white hover:bg-white/10"}`}>
          {etiqueta}
        </Link>
      ))}
    </nav>
  );
}

// Controles de formulario nativos con el mismo estilo (el formulario lo maneja una server action).
export const campo = "w-full rounded-lg border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
export const etiqueta = "flex flex-col gap-1.5 text-sm font-medium";
export const boton = "inline-flex items-center justify-center rounded-lg bg-[#0468B1] px-4 py-2 text-sm font-medium text-white hover:bg-[#03558f] disabled:opacity-50";
export const botonPeligro = "inline-flex items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800";
export const botonSecundario = "inline-flex items-center justify-center rounded-lg border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-muted";

export function SinSesion({ rol, volver }: { rol: string; volver: string }) {
  return (
    <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
      Leer es público. Para operar aquí hace falta el rol <strong>{rol}</strong>:{" "}
      <Link className="underline underline-offset-4" href={`/login?volver=${encodeURIComponent(volver)}`}>ingresar</Link>.
    </p>
  );
}
