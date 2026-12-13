// Piezas de presentación de una empresa registrada, compartidas por «Mi empresa» y el módulo de entidades revisoras.
import { AlertTriangle, CheckCircle2, Clock3, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import type { TerceroGuardado } from "@/lib/empresas/lectura.ts";

export const ESTADOS = {
  EN_REVISION: { titulo: "En revisión", texto: "Sin hallazgos. Espera la habilitación de un validador.", tono: "bg-primary/10 text-primary border-primary/25", punto: "bg-primary", icono: Clock3 },
  CON_ALERTA: { titulo: "Con alertas", texto: "Un validador decide con justificación.", tono: "bg-warning/20 text-foreground border-warning/50", punto: "bg-warning", icono: AlertTriangle },
  INVALIDA: { titulo: "Inválida", texto: "No puede contratar en la emergencia.", tono: "bg-destructive/10 text-destructive border-destructive/25", punto: "bg-destructive", icono: XCircle },
  HABILITADA: { titulo: "Habilitada", texto: "Puede participar en convocatorias y proyectos.", tono: "bg-success/10 text-success border-success/25", punto: "bg-success", icono: CheckCircle2 },
  RECHAZADA: { titulo: "Rechazada", texto: "Un validador rechazó el registro.", tono: "bg-destructive/10 text-destructive border-destructive/25", punto: "bg-destructive", icono: XCircle },
} as const;

export function ChipEstado({ estado, grande = false }: { estado: keyof typeof ESTADOS; grande?: boolean }) {
  const v = ESTADOS[estado];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border font-bold ${v.tono} ${grande ? "px-3.5 py-1.5 text-sm" : "px-2.5 py-0.5 text-[11px]"}`}>
      <v.icono className={grande ? "h-4 w-4" : "h-3 w-3"} />{v.titulo}
    </span>
  );
}

export function antiguedadTexto(dias: number) {
  if (dias < 0) return "Sin fecha";
  const a = Math.floor(dias / 365), m = Math.floor((dias % 365) / 30);
  return a ? `${a} ${a === 1 ? "año" : "años"}${m ? ` y ${m} ${m === 1 ? "mes" : "meses"}` : ""}` : `${m} ${m === 1 ? "mes" : "meses"} (${dias} días)`;
}

export const fechaLarga = (iso: string) => iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" }) : "—";

export function ListaTerceros({ terceros, empresa }: { terceros: TerceroGuardado[]; empresa?: { nombre: string; nit: string; estado: string; hallazgos: string[] } | null }) {
  const filas = [...(empresa ? [{ rol: "La empresa", nombre: empresa.nombre, tipo_documento: "NIT", documento: empresa.nit, estado: empresa.estado, hallazgos: empresa.hallazgos }] : []), ...terceros];
  return (
    <ul className="divide-y rounded-2xl border bg-card">
      {filas.map((t) => {
        const tono = t.estado === "BLOQUEA" ? "bg-destructive/10 text-destructive" : t.estado === "ALERTA" ? "bg-warning/20 text-foreground" : "bg-success/10 text-success";
        const texto = t.estado === "BLOQUEA" ? "Con impedimento" : t.estado === "ALERTA" ? "Revisar" : "Sin hallazgos";
        const Icono = t.estado === "BLOQUEA" ? ShieldAlert : t.estado === "ALERTA" ? AlertTriangle : ShieldCheck;
        return (
          <li key={`${t.documento}-${t.rol}`} className="flex flex-wrap items-start gap-3 p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-bold text-primary">
              {t.nombre.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("")}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">{t.nombre}</p>
              <p className="text-xs text-muted-foreground">{t.rol} · {t.tipo_documento} {t.documento}</p>
              {t.hallazgos.length > 0 && <ul className="mt-1.5 space-y-0.5 text-xs">{t.hallazgos.map((h) => <li key={h}>• {h}</li>)}</ul>}
            </div>
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${tono}`}><Icono className="h-3.5 w-3.5" />{texto}</span>
          </li>
        );
      })}
    </ul>
  );
}
