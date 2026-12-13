// Módulo de empresas para entidades revisoras: los proveedores y contratistas de la emergencia (contratos publicados en
// SECOP II que pasaron por la compuerta), con su score S1–S8, lo que el libro aceptó o frenó y su historial público.
// Abajo, las inscripciones hechas desde la plataforma con RUT y Cámara de Comercio, que Revisión de compras habilita o rechaza.
import { Suspense } from "react";
import { io } from "next/cache";
import { CalendarClock, ExternalLink, FileText, HardHat, History, Search, ShieldCheck, Truck, Users } from "lucide-react";
import { q } from "@/lib/ch.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { cop, emergencia, uno, type SP } from "@/lib/paneles.ts";
import { NO_SIMULADA } from "@/lib/emergencias.ts";
import { empresas, ROLES_DECIDEN, ROLES_REVISORES, type Empresa } from "@/lib/empresas/lectura.ts";
import { ChipEstado, ListaTerceros, antiguedadTexto, fechaLarga } from "@/components/empresa";
import { Encabezado, Sello, SinSesion, Veredicto, boton, botonPeligro, botonSecundario, campo } from "@/components/panel";
import { decidirEmpresa, validarConCroma } from "./acciones";
import { revisarAntecedentes } from "../panel/acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Entidades revisoras · proveedores" titulo="Proveedores y contratistas"
        bajada="Quienes tienen contratos de la emergencia publicados en SECOP II. El estado sale del score S1–S8 (RUES, SECOP, Procuraduría, Contraloría) y cada contrato pasó por la compuerta del libro." />
      <Suspense fallback={<p className="px-6 py-10 text-muted-foreground">Leyendo proveedores…</p>}><Tablero searchParams={searchParams} /></Suspense>
    </main>
  );
}

const ESTADOS: [string, string][] = [["", "Todos"], ["VALIDADO", "Validados"], ["VALIDADO_CON_ALERTA", "Con alerta"], ["NO_VALIDADO", "No validados"], ["PENDIENTE", "Pendientes"]];

type Prov = { nit: string; razon_social: string; estado: string; score: number; fecha_matricula: string; estado_rues: string; ciiu: string; evaluacion_id: string;
  aceptadas: string; comprometido: string; rechazos: string; alertas: string };

async function Tablero({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const u = await usuarioActual();
  const revisor = !!u && u.roles.some((r) => (ROLES_REVISORES as readonly string[]).includes(r.rol));
  if (!revisor) return <div className="px-4 py-6 sm:px-6"><SinSesion rol="de entidad revisora" volver="/tenant/empresas" /></div>;
  const decide = u!.roles.some((r) => (ROLES_DECIDEN as readonly string[]).includes(r.rol));
  const e = await emergencia(sp);
  const estado = uno(sp.estado), busca = uno(sp.q).trim().toLowerCase(), ver = uno(sp.ver), registro = uno(sp.registro);

  const [provs, registros] = await Promise.all([
    q<Prov>(`SELECT p.nit AS nit, razon_social, toString(estado) AS estado, score, ifNull(toString(fecha_matricula), '') AS fecha_matricula, estado_rues, ciiu, evaluacion_id,
               toString(l.aceptadas) AS aceptadas, toString(l.comprometido) AS comprometido, toString(l.rechazos) AS rechazos, toString(a.n) AS alertas
             FROM (SELECT * FROM proveedores FINAL WHERE emergencia_id = {e:String}) AS p
             LEFT JOIN (SELECT proveedor_nit, countIf(tipo = 'ASIGNACION') AS aceptadas, sumIf(monto, tipo = 'ASIGNACION') AS comprometido, countIf(tipo = 'RECHAZO') AS rechazos
                        FROM eventos_libro WHERE emergencia_id = {e:String} GROUP BY proveedor_nit) AS l ON l.proveedor_nit = p.nit
             LEFT JOIN (SELECT entidad_id, count() AS n FROM alertas FINAL WHERE emergencia_id = {e:String} AND entidad_tipo = 'PROVEEDOR' AND estado = 'ABIERTA'
                        GROUP BY entidad_id) AS a ON a.entidad_id = p.nit
             ORDER BY l.comprometido DESC, l.rechazos DESC, razon_social`, { e }),
    empresas(),
  ]);
  const conteo = (x: string) => (x ? provs.filter((p) => p.estado === x).length : provs.length);
  const lista = provs.filter((p) => (!estado || p.estado === estado) && (!busca || p.razon_social.toLowerCase().includes(busca) || p.nit.includes(busca)));
  const abierto = ver ? provs.find((p) => p.nit === ver) : undefined;
  const enlace = (extra: Record<string, string>) => `?${new URLSearchParams({ e, ...(estado ? { estado } : {}), ...(busca ? { q: busca } : {}), ...extra }).toString()}`;

  return (
    <div className="space-y-5 px-4 py-6 sm:px-6">
      <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-2" aria-label="Filtrar por estado">
          {ESTADOS.map(([v, t]) => (
            <a key={v} href={`?${new URLSearchParams({ e, ...(v ? { estado: v } : {}), ...(busca ? { q: busca } : {}) }).toString()}`} aria-current={estado === v ? "page" : undefined}
              className={`rounded-full px-3.5 py-1.5 text-[13px] font-bold ${estado === v ? "bg-foreground text-background" : "border bg-card hover:bg-secondary"}`}>{t} · {conteo(v)}</a>
          ))}
        </nav>
        <form className="flex w-full gap-2 sm:w-80" role="search">
          <input type="hidden" name="e" value={e} />
          {estado && <input type="hidden" name="estado" value={estado} />}
          <input name="q" defaultValue={busca} placeholder="Nombre o NIT" aria-label="Buscar proveedor" className={campo} />
          <button className={botonSecundario} aria-label="Buscar"><Search className="h-4 w-4" /></button>
        </form>
      </div>

      {abierto && <Detalle p={abierto} e={e} puede={decide} />}

      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/50 text-left text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
            <tr><th className="px-4 py-3">Proveedor</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3 text-right">Score</th>
              <th className="px-4 py-3 text-right">Comprometido en el libro</th><th className="px-4 py-3 text-right">Frenados</th><th className="px-4 py-3 text-right">Alertas</th></tr>
          </thead>
          <tbody className="divide-y">
            {lista.map((p) => (
              <tr key={p.nit} className={ver === p.nit ? "bg-primary/5" : "hover:bg-muted/40"}>
                <td className="px-4 py-3"><a href={`${enlace({ ver: p.nit })}#detalle`} className="font-semibold hover:underline">{p.razon_social}</a>
                  <div className="text-xs text-muted-foreground">NIT {p.nit}{p.fecha_matricula ? ` · matrícula ${p.fecha_matricula}` : ""}{p.estado_rues ? ` · RUES ${p.estado_rues}` : ""}</div></td>
                <td className="px-4 py-3"><Sello estado={p.estado} /></td>
                <td className="px-4 py-3 text-right tabular-nums">{p.evaluacion_id ? p.score : "—"}</td>
                <td className="px-4 py-3 text-right tabular-nums">{Number(p.aceptadas) ? <>{cop(Number(p.comprometido))}<div className="text-xs text-muted-foreground">{p.aceptadas} contratos</div></> : "—"}</td>
                <td className={`px-4 py-3 text-right tabular-nums ${Number(p.rechazos) ? "font-semibold text-destructive" : ""}`}>{Number(p.rechazos) || "—"}</td>
                <td className="px-4 py-3 text-right tabular-nums">{Number(p.alertas) || "—"}</td>
              </tr>
            ))}
            {!lista.length && <tr><td colSpan={6} className="px-4 py-10 text-center text-muted-foreground">Ningún proveedor coincide.</td></tr>}
          </tbody>
        </table>
      </div>

      {registros.length > 0 && (
        <section className="space-y-3" aria-labelledby="inscripciones">
          <h2 id="inscripciones" className="text-lg font-extrabold">Inscripciones desde la plataforma ({registros.length})</h2>
          <p className="text-sm text-muted-foreground">Empresas que se registraron con RUT y Cámara de Comercio para participar en convocatorias.</p>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
            {registros.map((r) => <TarjetaEmpresa key={r.id} r={r} activa={registro === r.id} href={`${enlace({ registro: r.id })}#registro`} />)}
          </div>
          {registro && (() => {
            const r = registros.find((x) => x.id === registro);
            return r ? <DetalleRegistro e={r} decide={decide} /> : null;
          })()}
        </section>
      )}
    </div>
  );
}

// Detalle de un proveedor de la emergencia: señales del score, contratos SECOP que pasaron por la compuerta y su historial.
async function Detalle({ p, e, puede }: { p: Prov; e: string; puede: boolean }) {
  const [senales, contratos] = await Promise.all([
    q<{ codigo: string; disparada: number; puntos: number; detalle: string; fuente: string }>(
      `SELECT toString(codigo) AS codigo, disparada, puntos, detalle, toString(fuente) AS fuente FROM proveedor_senales
       WHERE nit = {n:String} AND evaluacion_id = {ev:String} ORDER BY codigo`, { n: p.nit, ev: p.evaluacion_id }),
    q<{ id_secop: string; tipo: string; regla: string; monto: string; entidad: string; objeto: string; url: string; firma: string }>(
      `SELECT l.id_secop AS id_secop, toString(l.tipo) AS tipo, l.regla AS regla, toString(l.monto) AS monto, c.entidad AS entidad, c.objeto AS objeto,
              c.url AS url, ifNull(toString(toDate(c.fecha_firma)), '') AS firma
       FROM (SELECT id_secop, tipo, regla, monto, ts FROM eventos_libro WHERE emergencia_id = {e:String} AND proveedor_nit = {n:String} AND id_secop != '') AS l
       LEFT JOIN (SELECT id_contrato, any(entidad) AS entidad, any(objeto) AS objeto, any(url) AS url, any(fecha_firma) AS fecha_firma FROM v_contratos_std
                  WHERE id_contrato IN (SELECT id_secop FROM eventos_libro WHERE emergencia_id = {e:String} AND proveedor_nit = {n:String}) GROUP BY id_contrato) AS c
         ON c.id_contrato = l.id_secop
       ORDER BY l.ts DESC LIMIT 50`, { e, n: p.nit }),
  ]);
  return (
    <section id="detalle" className="grid gap-6 rounded-3xl border bg-card p-5 shadow-sm sm:p-6 lg:grid-cols-[1.3fr_1fr]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">NIT {p.nit}{p.ciiu ? ` · CIIU ${p.ciiu}` : ""}</p>
            <h2 className="font-display text-2xl font-extrabold tracking-tight">{p.razon_social}</h2>
          </div>
          <Sello estado={p.estado} />
        </div>
        <div className="rounded-2xl border p-4 text-sm">
          <p className="flex items-center gap-2 font-bold"><FileText className="h-4 w-4 text-primary" />Contratos de la emergencia ({contratos.length})</p>
          {contratos.length ? (
            <ul className="mt-2 space-y-1.5">{contratos.map((c, i) => (
              <li key={i} className={`rounded-xl px-3 py-2 ${c.tipo === "RECHAZO" ? "bg-destructive/10" : "bg-muted/60"}`}>
                <span className="flex flex-wrap items-center gap-x-2 font-semibold">
                  {c.tipo === "RECHAZO" ? `Frenado por ${c.regla}` : "Comprometido"} · {cop(Number(c.monto))}
                  {c.url && <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">{c.id_secop}<ExternalLink className="h-3 w-3" /></a>}
                </span>
                <span className="block text-muted-foreground">{[c.entidad, c.firma && `firmado ${c.firma}`].filter(Boolean).join(" · ")}</span>
                {c.objeto && <span className="block line-clamp-2 text-xs text-muted-foreground">{c.objeto}</span>}
              </li>
            ))}</ul>
          ) : <p className="mt-1 text-muted-foreground">Sin contratos en el libro de esta emergencia.</p>}
        </div>
        <Suspense fallback={<p className="text-sm text-muted-foreground">Leyendo historial…</p>}><Historial nit={p.nit} /></Suspense>
      </div>
      <div className="space-y-4">
        <div className="rounded-2xl border p-4 text-sm">
          <p className="flex items-center gap-2 font-bold"><ShieldCheck className="h-4 w-4 text-primary" />Score {p.evaluacion_id ? `${p.score} / 100` : "sin evaluar"}</p>
          {senales.length ? (
            <ul className="mt-2 space-y-1.5">{senales.map((s) => (
              <li key={s.codigo} className={`rounded-xl px-3 py-2 ${s.disparada ? "bg-warning/20" : "bg-muted/60"}`}>
                <strong>{s.codigo}</strong>{s.disparada ? ` · +${s.puntos} puntos` : " · no dispara"} <span className="text-xs text-muted-foreground">({s.fuente})</span>
                <span className="block text-muted-foreground">{s.detalle}</span>
              </li>
            ))}</ul>
          ) : <p className="mt-1 text-muted-foreground">Aún no se consultaron RUES, SECOP ni antecedentes para este NIT.</p>}
        </div>
        {puede ? (
          <form action={revisarAntecedentes} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/25 bg-primary/5 p-3">
            <input type="hidden" name="e" value={e} /><input type="hidden" name="nit" value={p.nit} /><input type="hidden" name="volver" value="/tenant/empresas" />
            <p className="text-sm"><strong>Revisar antecedentes</strong>
              <span className="block text-xs text-muted-foreground">RUT, Procuraduría, Contraloría, Policía, OFAC y SECOP. Un bloqueo lo deja no validado.</span></p>
            <button className={botonSecundario}>Revisar ahora</button>
          </form>
        ) : <p className="text-xs text-muted-foreground">Solo Revisión de compras o Coordinación revisan antecedentes. Tu rol puede consultar.</p>}
      </div>
    </section>
  );
}

function TarjetaEmpresa({ r, activa, href }: { r: Empresa; activa: boolean; href: string }) {
  const Icono = r.tipo === "CONTRATISTA" ? HardHat : Truck;
  const impedidos = r.terceros.filter((t) => t.estado !== "OK").length;
  return (
    <a href={href} className={`block rounded-2xl border bg-card p-3.5 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md ${activa ? "ring-2 ring-primary" : ""}`}>
      <p className="flex items-center justify-between gap-2 text-[11px] font-bold text-muted-foreground">
        <span className="flex items-center gap-1.5"><Icono className="h-3.5 w-3.5" />{r.tipo === "CONTRATISTA" ? "Contratista" : "Proveedor"} · {r.nit}</span><ChipEstado estado={r.estado} />
      </p>
      <p className="mt-1 font-bold leading-tight">{r.razon_social}</p>
      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-semibold">
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5"><CalendarClock className="h-3 w-3" />{antiguedadTexto(r.antiguedad_dias)}</span>
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${impedidos ? "bg-warning/25" : "bg-muted"}`}><Users className="h-3 w-3" />{r.terceros.length} vinculados{impedidos ? ` · ${impedidos} con hallazgos` : ""}</span>
      </div>
    </a>
  );
}

function DetalleRegistro({ e, decide }: { e: Empresa; decide: boolean }) {
  const puedeHabilitar = e.estado === "EN_REVISION" || e.estado === "CON_ALERTA" || e.estado === "RECHAZADA";
  return (
    <section id="registro" className="grid gap-6 rounded-3xl border bg-card p-5 shadow-sm sm:p-6 lg:grid-cols-[1.3fr_1fr]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">{e.tipo === "CONTRATISTA" ? "Contratista" : "Proveedor"} · NIT {e.nit}{e.dv ? `-${e.dv}` : ""}</p>
            <h2 className="font-display text-2xl font-extrabold tracking-tight">{e.razon_social}</h2>
          </div>
          <ChipEstado estado={e.estado} grande />
        </div>
        {e.motivos.length > 0 && (
          <ul className="space-y-1 rounded-2xl bg-muted/60 p-4 text-sm">{e.motivos.map((m) => <li key={m}>• {m}</li>)}</ul>
        )}
        <ListaTerceros terceros={e.terceros} empresa={e.empresa && { nombre: e.razon_social, nit: e.nit, ...e.empresa }} />
        <Suspense fallback={<p className="text-sm text-muted-foreground">Leyendo historial…</p>}><Historial nit={e.nit} /></Suspense>
      </div>
      <div className="space-y-4">
        <dl className="grid gap-3 text-sm">
          {[
            ["Constitución", `${fechaLarga(e.fecha_constitucion)} · ${antiguedadTexto(e.antiguedad_dias)}`],
            ["Fuente de la fecha", e.fuente_fecha || "—"],
            ["Matrícula", e.estado_matricula || "—"],
            ["Actividad", [e.ciiu, e.actividad].filter(Boolean).join(" · ") || "—"],
            ["Domicilio", [e.direccion, e.municipio].filter(Boolean).join(", ") || "—"],
            ["Lectura", e.metodo === "REGLAS+CLAUDE" ? "Automática con IA" : "Automática"],
          ].map(([t, x]) => <div key={t}><dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">{t}</dt><dd className="font-semibold">{x}</dd></div>)}
        </dl>
        <div className="grid grid-cols-2 gap-2">
          <a href={`/anexos/${e.rut_sha256}`} target="_blank" className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold hover:bg-secondary"><FileText className="h-4 w-4 text-primary" />RUT</a>
          <a href={`/anexos/${e.camara_sha256}`} target="_blank" className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold hover:bg-secondary"><FileText className="h-4 w-4 text-primary" />Cámara</a>
        </div>
        {decide && (
          <form action={validarConCroma} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/25 bg-primary/5 p-3">
            <input type="hidden" name="nit" value={e.nit} />
            <p className="text-sm"><strong className="flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-primary" />Validar con Croma</strong>
              <span className="text-xs text-muted-foreground">RUES, RUT (DIAN), Procuraduría, Contraloría, Policía y SECOP de la empresa y sus vinculados.</span></p>
            <button className={botonSecundario}>Validar ahora</button>
          </form>
        )}
        {e.justificacion && <p className="rounded-2xl bg-muted/60 p-3 text-sm"><strong>Última decisión</strong> ({e.revisor}): {e.justificacion}</p>}
        {decide ? (
          <form action={decidirEmpresa} className="grid gap-3 rounded-2xl border p-4">
            <input type="hidden" name="nit" value={e.nit} />
            <label className="grid gap-1.5 text-sm font-semibold">Justificación (obligatoria)
              <textarea name="justificacion" required minLength={15} rows={3} className={campo} placeholder="Qué revisaste y por qué decides así" />
            </label>
            <div className="flex flex-wrap gap-2">
              {puedeHabilitar && <button name="decision" value="HABILITADA" className={boton}>Habilitar</button>}
              {e.estado !== "RECHAZADA" && <button name="decision" value="RECHAZADA" className={botonPeligro}>Rechazar</button>}
            </div>
            {e.estado === "INVALIDA" && <p className="text-xs text-muted-foreground">Inválida por reglas del registro: se puede rechazar, no habilitar.</p>}
          </form>
        ) : <p className="text-xs text-muted-foreground">Solo Revisión de compras o Coordinación deciden. Tu rol puede consultar.</p>}
      </div>
    </section>
  );
}

// Historial del proveedor en todas las emergencias: contratos públicos previos (SECOP I/II), intentos que la compuerta
// rechazó (factura duplicada, CUFE inexistente, sobrecupo…) y alertas sobre sus facturas, proyectos y señales.
async function Historial({ nit }: { nit: string }) {
  const [[secop], rechazos, alertas] = await Promise.all([
    q<{ n: string; total: string; mayor: string; primero: string; ultimo: string; descartados: string }>(
      `SELECT toString(argMax(n_previos, version)) AS n, toString(argMax(valor_previo_total, version)) AS total, toString(argMax(mayor_previo, version)) AS mayor,
              ifNull(toString(argMax(primer_contrato, version)), '') AS primero, ifNull(toString(argMax(ultimo_previo, version)), '') AS ultimo,
              toString(argMax(n_descartados, version)) AS descartados
       FROM proveedor_historial WHERE nit = {n:String} HAVING count() > 0`, { n: nit }),
    q<{ ts: string; emergencia_id: string; regla: string; tipo_intentado: string; motivo: string; monto: string }>(
      `SELECT toString(ts) AS ts, emergencia_id, regla, toString(tipo_intentado) AS tipo_intentado, motivo, toString(monto) AS monto FROM eventos_libro
       WHERE tipo = 'RECHAZO' AND proveedor_nit = {n:String} AND ${NO_SIMULADA} ORDER BY ts DESC LIMIT 30`, { n: nit }),
    q<{ ts: string; regla: string; nivel: string; estado: string; detalle: string }>(
      `SELECT toString(ts) AS ts, regla, toString(nivel) AS nivel, toString(estado) AS estado, detalle FROM alertas FINAL
       WHERE ${NO_SIMULADA} AND ((entidad_tipo = 'PROVEEDOR' AND entidad_id = {n:String})
          OR (entidad_tipo = 'FACTURA' AND entidad_id IN (SELECT id FROM facturas WHERE nit = {n:String}))
          OR (entidad_tipo = 'PROYECTO' AND entidad_id IN (SELECT id FROM proyectos FINAL WHERE empresa_nit = {n:String})))
       ORDER BY ts DESC LIMIT 30`, { n: nit }),
  ]);
  return (
    <div className="rounded-2xl border p-4 text-sm">
      <p className="flex items-center gap-2 font-bold"><History className="h-4 w-4 text-primary" />Historial del proveedor</p>
      <p className="mt-1 text-muted-foreground">{secop ? `${secop.n} contratos públicos previos (SECOP I/II) por ${cop(Number(secop.total))}; el mayor, ${cop(Number(secop.mayor))}` +
        `${secop.primero ? ` · primero ${secop.primero.slice(0, 10)}` : ""}${secop.ultimo ? ` · último ${secop.ultimo.slice(0, 10)}` : ""}${Number(secop.descartados) ? ` · ${secop.descartados} descartados por calidad` : ""}`
        : "Sin historial en SECOP cargado para este NIT."}</p>
      <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Intentos bloqueados por la compuerta ({rechazos.length})</p>
      {rechazos.length ? (
        <ul className="mt-1 space-y-1.5">{rechazos.map((r, i) => (
          <li key={i} className="rounded-xl bg-destructive/10 px-3 py-2"><strong>{r.regla}</strong> · {r.tipo_intentado.toLowerCase()}{Number(r.monto) ? ` por ${cop(Number(r.monto))}` : ""} · {r.ts.slice(0, 16)} · {r.emergencia_id}
            <span className="block text-muted-foreground">{r.motivo}</span></li>
        ))}</ul>
      ) : <p className="text-muted-foreground">Ninguno.</p>}
      <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">Alertas sobre sus facturas, proyectos y señales ({alertas.length})</p>
      {alertas.length ? (
        <ul className="mt-1 space-y-1.5">{alertas.map((a, i) => (
          <li key={i} className={`rounded-xl px-3 py-2 ${a.nivel === "BLOQUEA" ? "bg-destructive/10" : "bg-warning/15"}`}><strong>{a.regla}</strong> · {a.estado.toLowerCase()} · {a.ts.slice(0, 16)}
            <span className="block text-muted-foreground">{a.detalle}</span></li>
        ))}</ul>
      ) : <p className="text-muted-foreground">Ninguna.</p>}
    </div>
  );
}
