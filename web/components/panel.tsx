// Piezas de layout de los paneles por actor. Cifras y alertas tienen que leerse en un proyector y en un celular de 390 px.
import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function Encabezado({ antetitulo, titulo, bajada, children, embebido = false }: {
  antetitulo: string; titulo: string; bajada?: string; children?: ReactNode; embebido?: boolean;
}) {
  return (
    <section className={embebido ? "" : "relative overflow-hidden border-b bg-gradient-to-br from-card via-card to-secondary/70"}>
      {!embebido && <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-primary/10 blur-3xl" />}
      <div className={`${embebido ? "" : "relative mx-auto max-w-7xl"} px-4 py-6 sm:px-6 sm:py-8`}>
        <p className="inline-flex items-center gap-2 rounded-full bg-civic/10 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-civic">
          <span className="h-1.5 w-1.5 rounded-full bg-civic" aria-hidden />{antetitulo}
        </p>
        <h1 className={`mt-3 font-display font-extrabold tracking-tight text-foreground ${embebido ? "text-2xl sm:text-3xl" : "text-3xl sm:text-[2.6rem] sm:leading-[1.1]"}`}>{titulo}</h1>
        {bajada && <p className="mt-2 max-w-2xl text-[15px] leading-6 text-muted-foreground">{bajada}</p>}
        {children && <div className="mt-4">{children}</div>}
      </div>
    </section>
  );
}

export function Marco({ titulo, items, children, movil = true }: {
  titulo: string;
  items: { href: string; etiqueta: string; activo?: boolean }[];
  children: ReactNode;
  movil?: boolean;
}) {
  return (
    <div className="min-w-0">
      <nav aria-label={titulo} className={`${movil ? "flex" : "hidden md:flex"} gap-2 overflow-x-auto px-4 pt-4 sm:px-6`}>
        {items.map((it) => (
          <Link key={it.href + it.etiqueta} href={it.href} aria-current={it.activo ? "page" : undefined}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] ${it.activo ? "bg-primary font-bold text-primary-foreground" : "border bg-card font-semibold text-foreground hover:bg-secondary"}`}>
            {it.etiqueta}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}

export function Veredicto({ ok, err }: { ok?: string; err?: string }) {
  if (!ok && !err) return null;
  return (
    <div role={err ? "alert" : "status"} className={`rounded-xl border-l-4 p-4 text-sm ${err ? "border-destructive bg-destructive/10" : "border-success bg-success/10"}`}>
      <strong>{err ? "Rechazado · " : "Registrado · "}</strong>{err || ok}
    </div>
  );
}

export function Kpi({ etiqueta, valor, tono = "neutro", nota }: { etiqueta: string; valor: string; tono?: "neutro" | "bien" | "mal"; nota?: string }) {
  const color = tono === "mal" ? "text-destructive" : tono === "bien" ? "text-success" : "text-foreground";
  const barra = tono === "mal" ? "bg-destructive" : tono === "bien" ? "bg-success" : "bg-primary";
  return (
    <div className="relative overflow-hidden rounded-[1.35rem] border bg-card p-4 pl-5 shadow-[0_1px_2px_rgba(20,30,70,0.04),0_10px_30px_-18px_rgba(20,30,70,0.18)]">
      <span className={`absolute top-4 bottom-4 left-0 w-1 rounded-r-full ${barra}`} aria-hidden />
      <p className="text-[13px] font-semibold text-muted-foreground">{etiqueta}</p>
      <p className={`mt-1.5 font-display text-[1.9rem] leading-none font-extrabold tabular-nums ${color}`}>{valor}</p>
      {nota && <p className="mt-1.5 text-xs text-muted-foreground">{nota}</p>}
    </div>
  );
}

export function Seccion({ id, titulo, children, accion }: { id: string; titulo: string; children: ReactNode; accion?: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id={id} className="text-xl font-extrabold">{titulo}</h2>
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

const BIEN = new Set(["ABIERTO", "VALIDADO", "APROBADA", "CONCILIADA", "OK", "RESUELTA", "PAGADA", "ASIGNADA"]);
const MAL = new Set(["BLOQUEADO", "SOBREGIRADO", "NO_VALIDADO", "BLOQUEADA", "CONFIRMADO", "NO_REGISTRADO", "SOBRECUPO", "FUERA_DE_RUBRO", "RUBRO_MAL_ASIGNADO", "BLOQUEA", "RECHAZADA", "CRITICO", "ANTECEDENTES", "FACTURADO_SIN_SOPORTE"]);
const AVISO = new Set(["ALERTA", "VALIDADO_CON_ALERTA", "PENDIENTE", "RECIBIDA", "EN_REVISION", "DIFERENCIA_VALOR", "ABIERTA", "PENDIENTE_SOPORTE", "VALOR_ATIPICO", "FACTURA_PENDIENTE", "ESCALADA"]);
function tonoSello(estado: string) {
  if (BIEN.has(estado)) return "border-success/25 bg-success/10 text-success";
  if (MAL.has(estado)) return "border-destructive/25 bg-destructive/10 text-destructive";
  if (AVISO.has(estado)) return "border-warning/40 bg-warning/20 text-foreground";
  return "border-border bg-secondary text-muted-foreground";
}
export const Sello = ({ estado }: { estado: string }) => (
  <Badge className={`gap-1.5 rounded-sm border font-mono text-[9px] font-semibold uppercase tracking-[0.08em] ${tonoSello(estado)}`}>
    <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />{estado}
  </Badge>
);

export function Pestanas({ base, e, actual, items }: { base: string; e: string; actual: string; items: [string, string][] }) {
  return (
    <nav aria-label="Secciones" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 md:hidden">
      {items.map(([v, etiqueta]) => (
        <Link key={v} href={`${base}?e=${encodeURIComponent(e)}&v=${v}`} aria-current={actual === v ? "page" : undefined}
          className={`shrink-0 rounded-md px-3 py-1.5 text-sm font-bold ${actual === v ? "bg-primary text-primary-foreground" : "border text-muted-foreground"}`}>
          {etiqueta}
        </Link>
      ))}
    </nav>
  );
}

export const campo = "min-h-11 w-full rounded-xl border border-input bg-card px-3.5 py-2 text-base text-foreground shadow-xs outline-none transition placeholder:text-muted-foreground/60 focus:border-primary focus:ring-4 focus:ring-primary/15";
export const etiqueta = "flex flex-col gap-1.5 text-sm font-semibold";
export const boton = "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-sm shadow-primary/25 transition hover:-translate-y-px hover:brightness-110 active:translate-y-0 disabled:pointer-events-none disabled:opacity-50";
export const botonPeligro = "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-destructive px-5 text-sm font-bold text-white shadow-sm transition hover:brightness-110";
export const botonSecundario = "inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-primary/30 bg-card px-5 text-sm font-bold text-primary transition hover:border-primary hover:bg-secondary";

export function SinSesion({ rol, volver }: { rol: string; volver: string }) {
  return (
    <p className="rounded-xl border border-dashed bg-card p-4 text-sm text-muted-foreground">
      Leer es público. Para operar aquí hace falta el rol <strong className="text-foreground">{rol}</strong>:{" "}
      <Link className="font-bold text-primary underline-offset-4 hover:underline" href={`/login?volver=${encodeURIComponent(volver)}`}>ingresar</Link>.
    </p>
  );
}
