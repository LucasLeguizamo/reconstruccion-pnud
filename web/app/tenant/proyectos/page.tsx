// Tablero de proyectos de las entidades validadoras: kanban por estado, urgencias, excepciones de pago rápido, bloqueos
// automáticos, asignación al azar con conflicto de interés y el registro de decisiones de cada proyecto (PARAMETROS §26).
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { FileText, Flame, Hash, Shuffle, ShieldAlert, ShieldCheck, Zap, Wallet } from "lucide-react";
import { q } from "@/lib/ch.ts";
import { usuarioActual, usuariosDemo } from "@/lib/sesion.ts";
import { tieneRol } from "@/lib/permisos.ts";
import { cop, uno, VISIBLES, type SP } from "@/lib/paneles.ts";
import { fotoReferencia } from "@/lib/fotos.ts";
import { nombrePersona } from "@/lib/roles-texto.ts";
import { ROLES_REVISORES } from "@/lib/empresas/lectura.ts";
import { eventosDe, proyecto, proyectos, type Proyecto } from "@/lib/proyectos/datos.ts";
import { ESTADOS, siguientes, type Hallazgo, separacionPago } from "@/lib/proyectos/reglas.ts";
import { MARCAS_SIMILAR } from "@/lib/similitud.ts";
import { COLUMNAS_PROYECTO, ChipProyecto, NOMBRE_EVENTO } from "@/components/proyecto";
import { Encabezado, Kpi, SinSesion, Veredicto, boton, botonPeligro, botonSecundario, campo, etiqueta } from "@/components/panel";
import { decidirExcepcion, decidirProyecto, marcarUrgente, reasignarProyecto, solicitarExcepcion, autorizarPago } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Entidades validadoras · proyectos" titulo="Tablero de proyectos"
        bajada="Cada proyecto llega a un validador elegido al azar, sin conflicto de interés con la empresa. Toda decisión exige justificación y evidencia, y queda en un registro encadenado." />
      <Suspense fallback={<p className="px-6 py-10 text-muted-foreground">Leyendo proyectos…</p>}><Tablero searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Tablero({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const u = await usuarioActual();
  if (!u || !u.roles.some((r) => (ROLES_REVISORES as readonly string[]).includes(r.rol)))
    return <div className="px-4 py-6 sm:px-6"><SinSesion rol="de entidad validadora" volver="/tenant/proyectos" /></div>;
  const [todos, usuarios, emergencias] = await Promise.all([
    proyectos(), usuariosDemo(), q<{ id: string; nombre: string }>(`SELECT id, nombre FROM emergencias FINAL WHERE ${VISIBLES}`),
  ]);
  const nombres = new Map(usuarios.map((x) => [x.id, nombrePersona(x.nombre)]));
  const nomEmer = new Map(emergencias.map((x) => [x.id, x.nombre]));
  const filtro = uno(sp.f);
  const lista = todos.filter((p) => filtro === "urgentes" ? p.urgente : filtro === "mios" ? p.validador === u.id : filtro === "excepciones" ? p.excepcion === "SOLICITADA" : true);
  const ver = uno(sp.ver);
  const abierto = todos.find((p) => p.id === ver);

  return (
    <div className="space-y-5 px-4 py-6 sm:px-6">
      <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi etiqueta="Proyectos" valor={String(todos.length)} />
        <Kpi etiqueta="Urgentes" valor={String(todos.filter((p) => p.urgente).length)} tono={todos.some((p) => p.urgente) ? "mal" : "neutro"} />
        <Kpi etiqueta="Retenidos por bloqueo" valor={String(todos.filter((p) => p.estado === "BLOQUEADO").length)} />
        <Kpi etiqueta="Excepciones por aprobar" valor={String(todos.filter((p) => p.excepcion === "SOLICITADA").length)} />
      </div>
      <nav className="flex flex-wrap gap-2" aria-label="Filtrar">
        {[["", "Todos"], ["mios", "Asignados a mí"], ["urgentes", "Urgentes"], ["excepciones", "Excepciones por aprobar"]].map(([v, t]) => (
          <a key={v} href={v ? `?f=${v}` : "?"} aria-current={filtro === v ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-[13px] font-bold ${filtro === v ? "bg-foreground text-background" : "border bg-card hover:bg-secondary"}`}>{t}</a>
        ))}
      </nav>

      <div className="flex gap-3 overflow-x-auto pb-3">
        {ESTADOS.map((c) => {
          const col = lista.filter((p) => p.estado === c);
          return (
            <section key={c} className="w-[268px] shrink-0 rounded-3xl bg-muted/50 p-3" aria-label={COLUMNAS_PROYECTO[c].titulo}>
              <h2 className="flex items-center justify-between px-1.5 pb-3 text-sm font-extrabold">
                <span className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${COLUMNAS_PROYECTO[c].punto}`} />{COLUMNAS_PROYECTO[c].titulo}</span>
                <span className="rounded-full bg-card px-2 py-0.5 text-xs">{col.length}</span>
              </h2>
              <div className="grid gap-2.5">
                {col.map((p) => <Tarjeta key={p.id} p={p} activa={ver === p.id} mio={p.validador === u.id} validador={nombres.get(p.validador) ?? ""} filtro={filtro} />)}
                {!col.length && <p className="rounded-2xl border border-dashed p-4 text-center text-xs text-muted-foreground">Sin proyectos</p>}
              </div>
            </section>
          );
        })}
      </div>

      {abierto && <Detalle p={abierto} u={u} nombres={nombres} emergencia={nomEmer.get(abierto.emergencia_id) ?? abierto.emergencia_id}
        aprobadores={usuarios.filter((x) => x.id !== u.id && tieneRol(x.roles, "APROBADOR", abierto.emergencia_id)).map((x) => ({ id: x.id, nombre: nombrePersona(x.nombre) }))} />}
    </div>
  );
}

function Tarjeta({ p, activa, mio, validador, filtro }: { p: Proyecto; activa: boolean; mio: boolean; validador: string; filtro: string }) {
  return (
    <a href={`?${new URLSearchParams({ ...(filtro ? { f: filtro } : {}), ver: p.id })}#detalle`}
      className={`group block overflow-hidden rounded-2xl border bg-card shadow-xs transition hover:-translate-y-0.5 hover:shadow-md ${activa ? "ring-2 ring-primary" : ""} ${p.urgente ? "border-destructive/40" : ""}`}>
      <span className="relative block h-24 overflow-hidden bg-muted">
        <img src={fotoReferencia(p.rubro, `${p.nombre} ${p.objeto}`)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
        <span className="absolute inset-0 bg-gradient-to-t from-slate-950/55 to-transparent" />
        <span className="absolute right-2 bottom-1.5 left-2 flex items-center justify-between text-[10.5px] font-bold text-white">
          <span>{p.id} · {p.rubro}</span>
          {p.urgente ? <span className="inline-flex items-center gap-0.5 rounded-full bg-destructive px-1.5 py-0.5"><Flame className="h-3 w-3" />Urgente</span> : null}
        </span>
      </span>
      <div className="p-3.5 pt-3">
      <p className="font-bold leading-tight">{p.nombre}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{p.razon_social}</p>
      <p className="mt-2 font-display text-lg font-extrabold tabular-nums">{cop(p.monto)}</p>
      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
        <span className={`rounded-full px-2 py-0.5 ${mio ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{mio ? "Asignado a ti" : validador || "Sin validador"}</span>
        {p.excepcion !== "NINGUNA" && <span className="inline-flex items-center gap-1 rounded-full bg-warning/25 px-2 py-0.5"><Zap className="h-3 w-3" />Excepción {p.excepcion.toLowerCase()}</span>}
        {p.bloqueos.length > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-destructive"><ShieldAlert className="h-3 w-3" />Bloqueo automático</span>}
      </div>
      </div>
    </a>
  );
}

type U = NonNullable<Awaited<ReturnType<typeof usuarioActual>>>;

async function Detalle({ p, u, nombres, emergencia, aprobadores }: { p: Proyecto; u: U; nombres: Map<string, string>; emergencia: string; aprobadores: { id: string; nombre: string }[] }) {
  const ev = await eventosDe(p.id);
  const conflictos = ev.filter((x) => x.tipo === "CONFLICTO").map((x) => JSON.parse(x.detalle) as { validador: string; hallazgos: Hallazgo[] });
  const alertasEmpresa = ev.filter((x) => x.tipo === "ALERTA_VINCULADO").flatMap((x) => (JSON.parse(x.detalle) as { hallazgos: Hallazgo[] }).hallazgos);
  const score = ev.filter((x) => x.tipo === "SCORE_PROVEEDOR").map((x) => JSON.parse(x.detalle) as { estado: string; score: number | null; motivo: string; senales: string[] }).at(-1);
  const similar = ev.filter((x) => x.tipo === "ALERTA_SIMILAR").map((x) => JSON.parse(x.detalle) as { comparada?: string; puntaje?: number; nivel?: string; explicacion?: string; fraccionamiento?: string[]; suma?: number });
  const otros = await Promise.all(similar.filter((x) => x.comparada).map(async (x) => ({ ...x, otro: await proyecto(x.comparada!) })));
  const cupo = ev.filter((x) => x.tipo === "CUPO_COMPROMETIDO" || x.tipo === "CUPO_RECHAZADO").at(-1);
  const valida = tieneRol(u.roles, "REVISOR_COMPRAS", p.emergencia_id) || tieneRol(u.roles, "COORDINADOR", p.emergencia_id);
  const coordina = tieneRol(u.roles, "COORDINADOR", p.emergencia_id);
  const aprueba = tieneRol(u.roles, "APROBADOR", p.emergencia_id);
  const mio = p.validador === u.id;
  const pasos = siguientes(p).filter((a) => a !== "PAGO_AUTORIZADO");
  const retenido = p.estado === "BLOQUEADO" || p.bloqueos.length > 0;
  const paga = tieneRol(u.roles, "PAGADOR", p.emergencia_id);
  const listoParaPago = siguientes(p).includes("PAGO_AUTORIZADO");
  const decisores = [...new Set(ev.filter((x) => x.tipo === "DECISION").map((x) => x.usuario))];
  const separacion = separacionPago(u.id, p, decisores);
  const solo = !valida && !aprueba && !paga;
  return (
    <section id="detalle" className="grid gap-6 rounded-3xl border bg-card p-5 shadow-sm sm:p-6 lg:grid-cols-[1.25fr_1fr]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">{p.id} · {emergencia}</p>
            <h2 className="font-display text-2xl font-extrabold tracking-tight">{p.nombre}</h2>
            <p className="text-sm font-semibold">{p.razon_social} · NIT {p.empresa_nit}</p>
          </div>
          <div className="flex flex-col items-end gap-2"><ChipProyecto estado={p.estado} /><span className="font-display text-2xl font-extrabold tabular-nums">{cop(p.monto)}</span></div>
        </div>
        <p className="rounded-2xl bg-muted/60 p-4 text-sm">{p.objeto}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          {[["Rubro", p.rubro], ["Municipio (DANE)", p.municipio_dane || "—"], ["Validador", p.validador ? `${nombres.get(p.validador) ?? p.validador}${mio ? " (tú)" : ""}` : "Sin asignar"]].map(([t, x]) => (
            <div key={t}><dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">{t}</dt><dd className="font-semibold">{x}</dd></div>
          ))}
        </dl>
        <a href={`/anexos/${p.documento_sha256}`} target="_blank" className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold hover:bg-secondary"><FileText className="h-4 w-4 text-primary" />{p.documento_nombre || "Documento del proyecto"}</a>
        {p.bloqueos.length > 0 && (
          <p className="flex items-start gap-2 rounded-2xl border border-destructive/30 bg-destructive/10 p-3 text-sm"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <span><strong>Bloqueo automático:</strong> {p.bloqueos.join("; ")}. Un solo validador no lo levanta: avanzar exige la firma de un aprobador de otra entidad.</span></p>
        )}
        {alertasEmpresa.map((h, i) => (
          <p key={i} className="rounded-2xl border border-warning/40 bg-warning/15 p-3 text-sm"><strong>{h.fuente}</strong> · {h.texto} → alerta, no bloquea{h.simulada ? " · fuente de respaldo" : ""}</p>
        ))}
        {score && (
          <div className={`rounded-2xl border p-4 text-sm ${score.estado === "NO_VALIDADO" ? "border-destructive/40 bg-destructive/5" : score.estado === "VALIDADO_CON_ALERTA" ? "border-warning/40 bg-warning/10" : ""}`}>
            <p className="font-bold">Proveedor: {score.score === null ? "sin validar" : `score ${score.score} · ${score.estado.replaceAll("_", " ").toLowerCase()}`}</p>
            {score.motivo && <p className="text-muted-foreground">{score.motivo}</p>}
            {score.senales.length > 0 && <ul className="mt-1 list-inside list-disc text-muted-foreground">{score.senales.map((x, i) => <li key={i}>{x}</li>)}</ul>}
          </div>
        )}
        {otros.map((x) => x.otro && (
          <div key={x.comparada} className="rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
            <p className="font-bold">Compra similar {x.nivel?.toLowerCase()} · {x.puntaje}/100 → alerta, no bloquea</p>
            <p className="text-muted-foreground">{x.explicacion}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {[["Este proyecto", p], [x.otro.id, x.otro]].map(([t, y]) => {
                const z = y as Proyecto;
                return (
                  <div key={String(t)} className="rounded-xl bg-card p-3">
                    <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">{String(t)}</p>
                    <p className="font-semibold">{z.nombre}</p>
                    <p className="text-muted-foreground">{z.objeto}</p>
                    <p className="mt-1 text-xs">{z.razon_social} · {cop(z.monto)} · {z.rubro} · DANE {z.municipio_dane || "—"} · {z.ts.slice(0, 10)} · {z.estado.replace("_", " ").toLowerCase()}</p>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {similar.filter((x) => x.fraccionamiento).map((x, i) => (
          <p key={i} className="rounded-2xl border border-warning/40 bg-warning/10 p-3 text-sm"><strong>Posible fraccionamiento</strong> · {x.fraccionamiento!.join(", ")} suman {cop(x.suma ?? 0)} → alerta, no bloquea</p>
        ))}
        {cupo && <p className={`rounded-2xl p-3 text-sm ${cupo.tipo === "CUPO_COMPROMETIDO" ? "bg-success/10" : "bg-destructive/10"}`}>{cupo.justificacion}</p>}
        <div className="rounded-2xl border p-4 text-sm">
          <p className="flex items-center gap-2 font-bold"><Shuffle className="h-4 w-4 text-primary" />Asignación al azar</p>
          <p className="mt-1 text-muted-foreground">{p.asignacion_motivo || "—"}</p>
          {conflictos.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {conflictos.map((c) => c.hallazgos.map((h, i) => (
                <li key={`${c.validador}${i}`} className={`rounded-xl px-3 py-2 ${h.bloquea ? "bg-destructive/10" : "bg-warning/20"}`}>
                  <strong>{h.fuente}</strong> · {nombres.get(c.validador) ?? c.validador}: {h.texto}{h.bloquea ? " → excluido" : " → alerta"}{h.simulada ? " · fuente de respaldo" : ""}
                </li>
              )))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="flex items-center gap-2 font-bold"><Hash className="h-4 w-4 text-primary" />Registro de decisiones</h3>
          <ol className="mt-2 space-y-2 border-l-2 border-primary/25 pl-4">
            {ev.map((x) => (
              <li key={x.id} className="text-sm">
                <p className="font-semibold">{NOMBRE_EVENTO[x.tipo] ?? x.tipo}{x.de_estado && x.a_estado ? ` · ${x.de_estado} → ${x.a_estado}` : x.a_estado ? ` · ${x.a_estado}` : ""}
                  <span className="font-normal text-muted-foreground"> · {x.ts.slice(0, 16)} · {x.usuario === "sistema" ? "sistema" : nombres.get(x.usuario) ?? x.usuario}{x.entidad ? ` (${x.entidad})` : ""}</span></p>
                <p className="text-muted-foreground">{x.justificacion}</p>
                {x.firmas.length > 1 && <p className="text-xs font-semibold">Firmas: {x.firmas.map((f) => nombres.get(f) ?? f).join(" + ")}</p>}
                {x.evidencia && <p className="text-xs">Evidencia: {x.evidencia}</p>}
                <p className="font-mono text-[10px] text-muted-foreground">hash {x.hash.slice(0, 16)}…</p>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="space-y-4">
        {solo && <p className="rounded-2xl bg-muted/60 p-3 text-sm">Tu rol consulta en solo lectura.</p>}
        {valida && (mio ? (pasos.length ? (
          <form action={decidirProyecto} className="grid gap-3 rounded-2xl border p-4">
            <p className="font-bold">Decidir</p>
            <input type="hidden" name="proyecto" value={p.id} />
            <label className={etiqueta}>Pasar a<select name="a" className={campo}>{pasos.map((a) => <option key={a} value={a}>{COLUMNAS_PROYECTO[a].titulo}</option>)}</select></label>
            {similar.length > 0 && !ev.some((x) => x.tipo === "MARCA_SIMILAR") && (
              <label className={etiqueta}>Compra similar: ¿cómo la ves? (obligatorio para aprobar)
                <select name="marca_similar" className={campo} defaultValue=""><option value="">—</option>
                  {Object.entries(MARCAS_SIMILAR).map(([k, v]) => <option key={k} value={k}>{v[0].toUpperCase() + v.slice(1)}</option>)}</select></label>
            )}
            <label className={etiqueta}>Justificación (obligatoria)<textarea name="justificacion" required minLength={15} rows={3} className={campo} placeholder="Qué revisaste y por qué decides así" /></label>
            <label className={etiqueta}>Evidencia: referencia<input name="evidencia" className={campo} placeholder="acta-comite-014.pdf o enlace" /></label>
            <label className={etiqueta}>o archivo (se guarda su SHA-256)<input type="file" name="evidencia_archivo" className={campo} /></label>
            {(
              <div className={`grid gap-3 rounded-xl p-3 ${retenido ? "bg-destructive/5" : "bg-muted/60"}`}>
                <p className="text-xs font-semibold">{retenido ? "Segunda firma de otra entidad (para avanzar un proyecto retenido)"
                  : "Segunda firma de otra entidad (opcional; la compuerta la exige al aprobar si el rubro queda crítico, el proveedor tiene alerta o hay fraccionamiento)"}</p>
                <label className={etiqueta}>Aprobador<select name="aprobador" className={campo}><option value="">—</option>{aprobadores.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></label>
                <label className={etiqueta}>PIN del aprobador<input type="password" name="pin_aprobador" inputMode="numeric" autoComplete="off" className={campo} /></label>
              </div>
            )}
            <button className={boton}>Registrar decisión</button>
          </form>
        ) : <p className="rounded-2xl bg-muted/60 p-3 text-sm">Proyecto en estado final: no admite más decisiones.</p>)
          : <p className="rounded-2xl bg-muted/60 p-3 text-sm">Este caso está asignado a otro validador. Solo quien fue asignado al azar decide{coordina ? "; como Coordinación puedes reasignarlo." : "."}</p>)}

        {valida && (mio || coordina) && !["CERRADO", "RECHAZADO"].includes(p.estado) && (
          <form action={marcarUrgente} className="grid gap-3 rounded-2xl border p-4">
            <p className="flex items-center gap-2 font-bold"><Flame className="h-4 w-4 text-destructive" />{p.urgente ? "Urgente" : "Urgencia"}</p>
            {p.urgente ? <p className="text-sm text-muted-foreground">{p.urgencia_motivo}</p> : null}
            <input type="hidden" name="proyecto" value={p.id} />
            <label className={etiqueta}>Motivo<input name="motivo" required minLength={15} className={campo} placeholder={p.urgente ? "Por qué deja de ser urgente" : "Familias sin agua desde hace 5 días"} /></label>
            <button className={p.urgente ? botonSecundario : botonPeligro}>{p.urgente ? "Quitar urgencia" : "Marcar urgente"}</button>
          </form>
        )}

        <div className="grid gap-3 rounded-2xl border p-4">
          <p className="flex items-center gap-2 font-bold"><Zap className="h-4 w-4 text-warning" />Excepción de pago rápido</p>
          <p className="text-sm text-muted-foreground">
            {p.excepcion === "NINGUNA" ? "Permite autorizar el pago antes de finalizar. Solo para proyectos urgentes; la aprueba un aprobador de otra entidad y se publica."
              : `${p.excepcion === "APROBADA" ? "Aprobada" : p.excepcion === "NEGADA" ? "Negada" : "Pendiente"}: ${p.excepcion_motivo}${p.excepcion_firmas.length ? ` · firmas ${p.excepcion_firmas.map((f) => nombres.get(f) ?? f).join(" + ")}` : ""}`}</p>
          {valida && (mio || coordina) && p.urgente && (p.excepcion === "NINGUNA" || p.excepcion === "NEGADA") && (
            <form action={solicitarExcepcion} className="grid gap-3">
              <input type="hidden" name="proyecto" value={p.id} />
              <label className={etiqueta}>Justificación<textarea name="motivo" required minLength={15} rows={2} className={campo} /></label>
              <label className={etiqueta}>Evidencia de la urgencia<input name="evidencia" className={campo} placeholder="informe-sitrep-022.pdf" /></label>
              <button className={botonSecundario}>Solicitar excepción</button>
            </form>
          )}
          {aprueba && p.excepcion === "SOLICITADA" && (
            <form action={decidirExcepcion} className="grid gap-3">
              <input type="hidden" name="proyecto" value={p.id} />
              <label className={etiqueta}>Justificación<textarea name="justificacion" required minLength={15} rows={2} className={campo} /></label>
              <div className="flex flex-wrap gap-2">
                <button name="decision" value="APROBADA" className={boton}><ShieldCheck className="h-4 w-4" />Aprobar</button>
                <button name="decision" value="NEGADA" className={botonPeligro}>Negar</button>
              </div>
              <p className="text-xs text-muted-foreground">Debe ser de una entidad distinta a la de quien la pidió.</p>
            </form>
          )}
        </div>

        {(listoParaPago || p.estado === "PAGO_AUTORIZADO") && (
          <div className="grid gap-3 rounded-2xl border p-4">
            <p className="flex items-center gap-2 font-bold"><Wallet className="h-4 w-4 text-primary" />Autorización de pago</p>
            <p className="text-sm text-muted-foreground">La autoriza Pagos y nunca quien validó el proyecto ({decisores.map((d) => nombres.get(d) ?? d).join(", ") || "—"}) ni quien firmó su excepción.</p>
            {p.estado === "PAGO_AUTORIZADO" ? <p className="text-sm font-semibold text-success">Pago autorizado.</p>
              : !paga ? null
              : separacion ? <p className="rounded-xl bg-destructive/10 p-3 text-sm font-semibold text-destructive">{separacion}</p>
              : (
                <form action={autorizarPago} className="grid gap-3">
                  <input type="hidden" name="proyecto" value={p.id} />
                  <label className={etiqueta}>Justificación<textarea name="justificacion" required minLength={15} rows={2} className={campo} /></label>
                  <label className={etiqueta}>Evidencia: referencia<input name="evidencia" className={campo} placeholder="orden-pago-0091.pdf" /></label>
                  <label className={etiqueta}>o archivo<input type="file" name="evidencia_archivo" className={campo} /></label>
                  <button className={boton}>Autorizar pago</button>
                </form>
              )}
          </div>
        )}

        {coordina && !["CERRADO", "RECHAZADO"].includes(p.estado) && (
          <form action={reasignarProyecto} className="grid gap-3 rounded-2xl border p-4">
            <p className="flex items-center gap-2 font-bold"><Shuffle className="h-4 w-4 text-primary" />Reasignar al azar</p>
            <input type="hidden" name="proyecto" value={p.id} />
            <label className={etiqueta}>Motivo<input name="motivo" required minLength={15} className={campo} placeholder="Licencia del validador asignado" /></label>
            <button className={botonSecundario}>Reasignar</button>
          </form>
        )}
        <Link href="/tenant/controles" className="block text-sm font-bold text-primary">Ver los controles sobre validadores →</Link>
      </div>
    </section>
  );
}
