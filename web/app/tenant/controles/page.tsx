// Controles sobre validadores (nadie se controla a sí mismo, PARAMETROS §26): cada control con la regla que lo hace
// cumplir y su cifra en vivo, los patrones detectados, la segunda instancia, la auditoría aleatoria de la Contraloría,
// las estadísticas por validador con ID anónimo y la huella del registro de decisiones.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { BarChart3, Fingerprint, Gavel, Lock, Radar, Scale, ScrollText, Shuffle, Sparkles, Users, Wallet, Zap } from "lucide-react";
import { q } from "@/lib/ch.ts";
import { NO_SIMULADA } from "@/lib/emergencias.ts";
import { usuarioActual, usuariosDemo } from "@/lib/sesion.ts";
import { uno, type SP } from "@/lib/paneles.ts";
import { nombrePersona } from "@/lib/roles-texto.ts";
import { ROLES_REVISORES } from "@/lib/empresas/lectura.ts";
import { decisiones, eventosEstadistica, proyectos, verificarRegistro } from "@/lib/proyectos/datos.ts";
import { CERRADOS, CONTROLES, estadisticas, idAnonimo, muestraAuditoria, patrones } from "@/lib/proyectos/reglas.ts";
import { ChipProyecto, Estadisticas, INSTANCIA } from "@/components/proyecto";
import { Encabezado, SinSesion, Veredicto, boton, botonPeligro, campo, etiqueta } from "@/components/panel";
import { registrarAuditoria, resolverApelacion } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Entidades validadoras · controles" titulo="Controles sobre validadores"
        bajada="Nadie se controla a sí mismo: los bloqueos, las excepciones y las decisiones de cada validador quedan sujetos a reglas automáticas, a otra entidad, a la Contraloría y a la ciudadanía." />
      <Suspense fallback={<p className="px-6 py-10 text-muted-foreground">Leyendo el registro…</p>}><Controles searchParams={searchParams} /></Suspense>
    </main>
  );
}

type Apelacion = { id: string; objeto_tipo: string; objeto_id: string; origen: string; instancia: string; motivo: string; estado: string; decision_apelada: string;
  resolucion: string; resuelve: string; ts: string };

async function Controles({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const u = await usuarioActual();
  if (!u || !u.roles.some((r) => (ROLES_REVISORES as readonly string[]).includes(r.rol)))
    return <div className="px-4 py-6 sm:px-6"><SinSesion rol="de entidad validadora" volver="/tenant/controles" /></div>;
  const esControl = u.roles.some((r) => r.rol === "CONTROL");
  const [todos, ds, ev, registro, apels, usuarios, conteos, auditados, [pagos]] = await Promise.all([
    proyectos(), decisiones(), eventosEstadistica(), verificarRegistro(),
    q<Apelacion>(`SELECT id, toString(objeto_tipo) AS objeto_tipo, objeto_id, toString(origen) AS origen, toString(instancia) AS instancia, motivo,
      toString(estado) AS estado, decision_apelada, resolucion, resuelve, toString(ts) AS ts FROM apelaciones FINAL WHERE ${NO_SIMULADA} ORDER BY ts DESC LIMIT 100`),
    usuariosDemo(),
    q<{ tipo: string; n: string; con_evidencia: string; dos_firmas: string; bloquea: string }>(`SELECT tipo, count() AS n, countIf(evidencia != '') AS con_evidencia,
      countIf(length(firmas) >= 2) AS dos_firmas, countIf(position(detalle, '"bloquea":true') > 0) AS bloquea FROM proyecto_eventos WHERE proyecto_id IN (SELECT id FROM proyectos FINAL WHERE ${NO_SIMULADA}) GROUP BY tipo`),
    q<{ proyecto_id: string; justificacion: string; ts: string }>(`SELECT proyecto_id, justificacion, toString(ts) AS ts FROM proyecto_eventos WHERE tipo = 'AUDITORIA' AND proyecto_id IN (SELECT id FROM proyectos FINAL WHERE ${NO_SIMULADA})`),
    q<{ propios: string; frenados: string }>(`SELECT
      (SELECT count() FROM proyecto_eventos WHERE tipo = 'DECISION' AND a_estado = 'PAGO_AUTORIZADO' AND proyecto_id IN (SELECT id FROM proyectos FINAL WHERE ${NO_SIMULADA})) AS propios,
      (SELECT count() FROM alertas FINAL WHERE regla = 'R1' AND ${NO_SIMULADA} AND JSONExtractString(evidencia, 'accion') = 'autorizar pago de un proyecto que validó') AS frenados`),
  ]);
  const n = (t: string, k: "n" | "con_evidencia" | "dos_firmas" | "bloquea" = "n") => Number(conteos.find((x) => x.tipo === t)?.[k] ?? 0);
  const nombres = new Map(usuarios.map((x) => [x.id, nombrePersona(x.nombre)]));
  const pats = patrones(ds);
  const stats = estadisticas(ev);
  const secreto = process.env.SESION_SECRETO ?? "";
  const cerrados = todos.filter((p) => CERRADOS.includes(p.estado));
  const muestra = muestraAuditoria(cerrados.map((p) => p.id));
  const pendientes = apels.filter((a) => a.estado === "RADICADA");

  const controles = [
    { icono: Lock, titulo: "Bloqueos automáticos que no levanta un solo validador", regla: "Cupo, rubro bloqueado, CUFE duplicado o sanciones retienen el proyecto; avanzar exige dos firmas de entidades distintas.",
      cifra: `${todos.filter((p) => p.estado === "BLOQUEADO").length} retenidos · ${n("DECISION", "dos_firmas")} decisiones con dos firmas` },
    { icono: Zap, titulo: "Excepciones con doble aprobación de otra entidad", regla: "El pago rápido de un proyecto urgente lo pide un validador y lo aprueba un aprobador de otra entidad. Se publica en Transparencia.",
      cifra: `${n("EXCEPCION_APROBADA")} aprobadas · ${todos.filter((p) => p.excepcion === "SOLICITADA").length} pendientes · ${n("EXCEPCION_NEGADA")} negadas`, href: "/transparencia#excepciones" },
    { icono: Shuffle, titulo: "Casos asignados al azar con rotación por rubro y zona", regla: "Entre los validadores sin conflicto, se elige al azar entre los de menor carga abierta en el mismo rubro y municipio.",
      cifra: `${n("ASIGNADO")} asignaciones · ${n("REASIGNADO")} reasignaciones` },
    { icono: Users, titulo: "Conflicto de interés automático", regla: "Cédula del validador contra los vinculados de la empresa (Cámara de Comercio / RUES), SECOP, SIGEP y PEP. Si hay conflicto, queda excluido del caso.",
      cifra: `${n("CONFLICTO", "bloquea")} exclusiones por conflicto · ${n("ALERTA_VINCULADO")} alertas PEP` },
    { icono: ScrollText, titulo: "Toda decisión con justificación y evidencia", regla: `Mínimo ${CONTROLES.justificacion_min_caracteres} caracteres y una referencia o archivo con su SHA-256. Queda en un registro append-only.`,
      cifra: `${n("DECISION")} decisiones · ${n("DECISION", "con_evidencia")} con evidencia` },
    { icono: Fingerprint, titulo: "Huella digital diaria del registro", regla: "Cada decisión encadena su hash con la anterior; la huella de cada día se publica y ni el administrador puede reescribirla sin que se note.",
      cifra: registro.ok ? `Íntegro · ${registro.eventos} eventos` : "Alterado", mal: !registro.ok, href: "/transparencia#integridad" },
    { icono: Gavel, titulo: "Apelación a segunda instancia", regla: "El contratista (sobre su proyecto) o el ciudadano (sobre su reporte descartado) apela ante Contraloría, Procuraduría o veeduría.",
      cifra: `${pendientes.length} pendientes · ${apels.length - pendientes.length} resueltas` },
    { icono: Radar, titulo: "Detección de patrones", regla: `Descartar todo de un contratista (≥ ${CONTROLES.patron_descarte_min_casos} casos), aprobar por ≥ ${CONTROLES.patron_limite_cupo * 100} % del disponible del rubro o decidir fuera de ${CONTROLES.horario_desde}–${CONTROLES.horario_hasta} h.`,
      cifra: `${pats.length} patrones detectados`, mal: pats.length > 0 },
    { icono: Scale, titulo: "Auditoría aleatoria de la Contraloría", regla: `Solo lectura sobre el ${CONTROLES.auditoria_muestra * 100} % de los casos cerrados, elegidos por hash: nadie decide cuáles.`,
      cifra: `${muestra.length} de ${cerrados.length} casos cerrados en la muestra · ${auditados.length} auditados` },
    { icono: BarChart3, titulo: "Estadísticas públicas por validador", regla: "Casos, descartes, excepciones y tiempos por validador con un ID anónimo estable.",
      cifra: `${stats.length} validadores con actividad`, href: "/transparencia#validadores" },
    { icono: Wallet, titulo: "Quien valida no autoriza el pago", regla: "El pago lo autoriza Pagos y nunca el validador asignado, quien movió el proyecto de columna ni quien firmó su excepción de pago rápido.",
      cifra: `${n("PAGO_AUTORIZADO")} pagos autorizados por Pagos · ${Number(pagos.frenados)} intentos frenados${Number(pagos.propios) ? ` · ${pagos.propios} autorizados por su validador antes del control` : ""}`,
      mal: Number(pagos.propios) > 0 },
  ];

  return (
    <div className="space-y-8 px-4 py-6 sm:px-6">
      <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {controles.map((c, i) => (
          <article key={c.titulo} className="flex flex-col rounded-3xl border bg-card p-5 shadow-xs">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><c.icono className="h-5 w-5" /></span>
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Control {i + 1} · activo</p>
                <h2 className="font-bold leading-tight">{c.titulo}</h2>
              </div>
            </div>
            <p className="mt-3 flex-1 text-sm text-muted-foreground">{c.regla}</p>
            <p className={`mt-3 rounded-xl px-3 py-2 text-sm font-bold ${c.mal ? "bg-destructive/10 text-destructive" : "bg-success/10 text-success"}`}>{c.cifra}</p>
            {c.href && <Link href={c.href} className="mt-2 text-xs font-bold text-primary">Ver publicado →</Link>}
          </article>
        ))}
      </div>

      <section id="patrones" className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-extrabold"><Radar className="h-5 w-5 text-primary" />Patrones detectados</h2>
        {!pats.length ? <p className="rounded-2xl border border-dashed p-5 text-sm text-muted-foreground">Sin patrones en {ds.length} decisiones.</p> : (
          <ul className="grid gap-2">{pats.map((x, i) => (
            <li key={i} className="rounded-2xl border border-warning/40 bg-warning/10 p-3 text-sm"><strong>{x.regla.replace("_", " ").toLowerCase()}</strong> · {idAnonimo(x.validador, secreto)} ({nombres.get(x.validador) ?? x.validador}): {x.texto}</li>
          ))}</ul>
        )}
      </section>

      <section id="apelaciones" className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-extrabold"><Gavel className="h-5 w-5 text-primary" />Segunda instancia</h2>
        {!apels.length && <p className="rounded-2xl border border-dashed p-5 text-sm text-muted-foreground">Sin apelaciones.</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          {apels.map((a) => (
            <article key={a.id} className="space-y-2 rounded-2xl border bg-card p-4">
              <p className="text-xs font-bold text-muted-foreground">{a.id} · {a.origen === "CIUDADANO" ? "Ciudadano" : "Contratista"} · ante {INSTANCIA[a.instancia] ?? a.instancia} · {a.ts.slice(0, 16)}</p>
              <p className="font-semibold">{a.objeto_tipo === "PROYECTO" ? <Link className="text-primary" href={`/tenant/proyectos?ver=${a.objeto_id}#detalle`}>{a.objeto_id}</Link> : `Reporte ${a.objeto_id.slice(0, 8)}`} · apela «{a.decision_apelada}»</p>
              <p className="text-sm">{a.motivo}</p>
              {a.estado !== "RADICADA" ? <p className="rounded-xl bg-muted/60 p-2 text-sm"><strong>{a.estado === "REVOCA" ? "Revocada" : "Confirmada"}</strong> por {nombres.get(a.resuelve) ?? a.resuelve}: {a.resolucion}</p>
                : esControl ? (
                  <form action={resolverApelacion} className="grid gap-2">
                    <input type="hidden" name="apelacion" value={a.id} />
                    <label className={etiqueta}>Resolución<textarea name="resolucion" required minLength={15} rows={2} className={campo} /></label>
                    <div className="flex flex-wrap gap-2"><button name="decision" value="CONFIRMA" className={boton}>Confirmar decisión</button>
                      <button name="decision" value="REVOCA" className={botonPeligro}>Revocar</button></div>
                  </form>
                ) : <p className="text-xs text-muted-foreground">Pendiente: la resuelve la segunda instancia (Contraloría).</p>}
            </article>
          ))}
        </div>
      </section>

      <section id="auditoria" className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-extrabold"><Scale className="h-5 w-5 text-primary" />Auditoría aleatoria de la Contraloría</h2>
        <p className="text-sm text-muted-foreground">Muestra: los {muestra.length} casos cerrados con menor SHA-256 de su identificador ({CONTROLES.auditoria_muestra * 100} % de {cerrados.length}). Es reproducible por cualquiera.</p>
        {!muestra.length && <p className="rounded-2xl border border-dashed p-5 text-sm text-muted-foreground">Todavía no hay casos cerrados.</p>}
        <div className="grid gap-3 lg:grid-cols-2">
          {muestra.map((id) => {
            const p = todos.find((x) => x.id === id)!;
            const hecha = auditados.filter((x) => x.proyecto_id === id);
            return (
              <article key={id} className="space-y-2 rounded-2xl border bg-card p-4">
                <div className="flex items-center justify-between gap-2"><p className="font-semibold">{p.id} · {p.nombre}</p><ChipProyecto estado={p.estado} /></div>
                {hecha.map((h, i) => <p key={i} className="rounded-xl bg-muted/60 p-2 text-sm">Auditado {h.ts.slice(0, 16)}: {h.justificacion}</p>)}
                {esControl && !hecha.length && (
                  <form action={registrarAuditoria} className="grid gap-2">
                    <input type="hidden" name="proyecto" value={id} />
                    <label className={etiqueta}>Nota de auditoría<textarea name="nota" required minLength={15} rows={2} className={campo} /></label>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="hallazgo" value="si" /> Con hallazgo</label>
                    <button className={boton}>Registrar auditoría</button>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section id="estadisticas" className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-extrabold"><BarChart3 className="h-5 w-5 text-primary" />Estadísticas por validador</h2>
        <Estadisticas filas={stats.map((s) => ({ ...s, id: idAnonimo(s.validador, secreto), tu: s.validador === u.id }))} />
      </section>

      <section id="huella" className="space-y-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-extrabold"><Fingerprint className="h-5 w-5 text-primary" />Huella del registro de decisiones</h2>
        <div className={`rounded-2xl border p-4 text-sm ${registro.ok ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/10"}`}>
          <p className="font-bold">{registro.ok ? "Íntegro" : "Alterado"} · {registro.motivo}</p>
          <p className="mt-1 break-all font-mono text-xs">Último hash: {registro.ultimo}</p>
        </div>
      </section>
      <p className="flex items-center gap-2 text-xs text-muted-foreground"><Sparkles className="h-3.5 w-3.5" />Las fuentes externas (RUES, SECOP, SIGEP, PEP) se consultan por Croma; si no responden, se usa el respaldo rotulado.</p>
    </div>
  );
}
