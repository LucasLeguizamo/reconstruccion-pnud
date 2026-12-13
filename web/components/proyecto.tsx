// Piezas de los proyectos: columnas del tablero, chip de estado y nombres legibles de los eventos del registro.
import type { EstadoProyecto } from "@/lib/proyectos/reglas.ts";

export const COLUMNAS_PROYECTO: Record<EstadoProyecto, { titulo: string; punto: string; chip: string }> = {
  RADICADO: { titulo: "Radicado", punto: "bg-slate-400", chip: "bg-slate-100 text-slate-700" },
  EN_REVISION: { titulo: "En revisión", punto: "bg-blue-600", chip: "bg-blue-50 text-blue-800" },
  OBSERVADO: { titulo: "Observado", punto: "bg-amber-500", chip: "bg-amber-50 text-amber-900" },
  APROBADO: { titulo: "Aprobado", punto: "bg-emerald-600", chip: "bg-emerald-50 text-emerald-800" },
  EN_EJECUCION: { titulo: "En ejecución", punto: "bg-cyan-600", chip: "bg-cyan-50 text-cyan-900" },
  FINALIZADO: { titulo: "Finalizado", punto: "bg-violet-600", chip: "bg-violet-50 text-violet-800" },
  PAGO_AUTORIZADO: { titulo: "Pago autorizado", punto: "bg-teal-600", chip: "bg-teal-50 text-teal-900" },
  CERRADO: { titulo: "Cerrado", punto: "bg-zinc-700", chip: "bg-zinc-100 text-zinc-800" },
  BLOQUEADO: { titulo: "Bloqueado", punto: "bg-red-600", chip: "bg-red-50 text-red-800" },
  RECHAZADO: { titulo: "Rechazado", punto: "bg-rose-800", chip: "bg-rose-50 text-rose-900" },
};

export function ChipProyecto({ estado }: { estado: EstadoProyecto }) {
  const c = COLUMNAS_PROYECTO[estado];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${c.chip}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${c.punto}`} aria-hidden />{c.titulo}
    </span>
  );
}

export const INSTANCIA: Record<string, string> = { CONTRALORIA: "la Contraloría", PROCURADURIA: "la Procuraduría", VEEDURIA: "la veeduría ciudadana" };
const ESTADO_APELACION: Record<string, string> = { RADICADA: "en trámite", CONFIRMA: "confirmada la decisión", REVOCA: "revocada la decisión" };
export const estadoApelacion = (e: string) => ESTADO_APELACION[e] ?? e;

export const NOMBRE_EVENTO: Record<string, string> = {
  RADICADO: "Radicado",
  ASIGNADO: "Validador asignado",
  REASIGNADO: "Validador reasignado",
  CONFLICTO: "Conflicto de interés",
  ALERTA_VINCULADO: "Alerta sobre vinculados de la empresa",
  BLOQUEO_AUTOMATICO: "Bloqueo automático",
  DECISION: "Decisión",
  PAGO_AUTORIZADO: "Pago autorizado por Pagos",
  SCORE_PROVEEDOR: "Score del proveedor",
  ALERTA_SIMILAR: "Alerta de compra similar",
  CUPO_COMPROMETIDO: "Cupo comprometido en el libro",
  CUPO_RECHAZADO: "La compuerta no comprometió el cupo",
  MARCA_SIMILAR: "Marca del validador sobre la compra similar",
  URGENCIA: "Marcado urgente",
  EXCEPCION_SOLICITADA: "Excepción de pago rápido solicitada",
  EXCEPCION_APROBADA: "Excepción de pago rápido aprobada",
  EXCEPCION_NEGADA: "Excepción de pago rápido negada",
  APELACION: "Apelación",
  APELACION_RESUELTA: "Apelación resuelta",
  AUDITORIA: "Auditoría de la Contraloría",
};

// Estadísticas por validador con ID anónimo (controles internos y Transparencia).
export function Estadisticas({ filas }: { filas: { id: string; casos: number; decisiones: number; descartes: number; excepciones: number; horas_promedio: number | null; tu?: boolean }[] }) {
  if (!filas.length) return <p className="rounded-2xl border border-dashed p-5 text-sm text-muted-foreground">Sin actividad de validadores todavía.</p>;
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-left text-xs uppercase tracking-[0.08em] text-muted-foreground">
          <tr><th className="px-4 py-2.5">Validador</th><th className="px-4 py-2.5 text-right">Casos</th><th className="px-4 py-2.5 text-right">Decisiones</th>
            <th className="px-4 py-2.5 text-right">Descartes</th><th className="px-4 py-2.5 text-right">Excepciones</th><th className="px-4 py-2.5 text-right">Horas a la 1.ª decisión</th></tr>
        </thead>
        <tbody>{filas.map((f) => (
          <tr key={f.id} className="border-t">
            <td className="px-4 py-2.5 font-mono font-bold">{f.id}{f.tu ? <span className="ml-2 font-sans text-xs text-primary">(tú)</span> : null}</td>
            <td className="px-4 py-2.5 text-right tabular-nums">{f.casos}</td><td className="px-4 py-2.5 text-right tabular-nums">{f.decisiones}</td>
            <td className="px-4 py-2.5 text-right tabular-nums">{f.descartes}</td><td className="px-4 py-2.5 text-right tabular-nums">{f.excepciones}</td>
            <td className="px-4 py-2.5 text-right tabular-nums">{f.horas_promedio === null ? "—" : f.horas_promedio.toLocaleString("es-CO", { maximumFractionDigits: 1 })}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
