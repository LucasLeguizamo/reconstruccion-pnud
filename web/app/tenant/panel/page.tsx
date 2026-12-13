// Panel de validadores (ADR 0037): validar proveedores, rubros y topes, decidir solicitudes de gasto (con compra similar
// lado a lado), alertas con justificación obligatoria, reportes ciudadanos y bitácora con huella. Contraloría (CONTROL)
// lo ve todo sin botones de escritura; la protección real es exigir() en cada acción.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { rolesEn } from "@/lib/permisos.ts";
import { cadenaLibro, comprasSecop, cop, emergencia, prm, uno, type SP } from "@/lib/paneles.ts";
import { MARCAS_SIMILAR, comprasSimilares, fraccionamiento, type Compra } from "@/lib/similitud.ts";
import { compararCotizaciones } from "@/lib/solicitudes.ts";
import { detectarCampanas, reputacion } from "@/lib/ciudadano.ts";
import { verificarHuellas } from "@/lib/huella.ts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { Marco, Pestanas, Seccion, Sello, Tarjeta, Veredicto, boton, botonPeligro, botonSecundario, campo, etiqueta } from "@/components/panel";
import { Tablero } from "./tablero";
import { Detenido, Libro, Operar, RubrosCuadre, Sobregiros, cargarCuadre } from "../../cuadre/piezas";
import { CalendarDays } from "lucide-react";
import { abrirConvocatoria, cerrarAlerta, decidirSolicitud, revisarAntecedentes, revisarReporte, sincronizarAhora } from "./acciones";

const VISTAS: [string, string][] = [["resumen", "Rubros y topes"], ["solicitudes", "Solicitudes de gasto"], ["proveedores", "Proveedores"],
  ["alertas", "Alertas"], ["reportes", "Reportes ciudadanos"], ["bitacora", "Bitácora"]];

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-4 py-10 text-muted-foreground">Leyendo el libro…</p>}><Panel searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Panel({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const v = uno(sp.v) || "resumen";
  const u = await usuarioActual();
  const mis = u ? rolesEn(u.roles, e) : [];
  const puede = (r: string) => mis.includes(r as never);
  const soloLectura = !!u && mis.length > 0 && mis.every((r) => r === "CONTROL");
  const lateral = [
    ...VISTAS.map(([id, etiqueta]) => ({ href: `/tenant/panel?e=${encodeURIComponent(e)}&v=${id}`, etiqueta, activo: v === id })),
    { href: `/tenant/presupuesto?e=${encodeURIComponent(e)}`, etiqueta: "Cambiar presupuesto" },
    { href: `/tenant/donaciones?e=${encodeURIComponent(e)}`, etiqueta: "Donaciones" },
    { href: "/tenant/pqrs", etiqueta: "PQRS ciudadanas" },
    { href: `/transparencia?e=${encodeURIComponent(e)}`, etiqueta: "Tablero público" },
  ];
  return (
    <Marco titulo="Validador" movil={false} items={lateral}>
      <Saludo e={e} nombre={u?.nombre ?? ""} roles={u ? `${mis.join(", ") || "sin rol en esta emergencia"}${soloLectura ? " · solo lectura" : ""}` : ""}>
        <div className="space-y-3">
          <Pestanas base="/tenant/panel" e={e} actual={v} items={VISTAS} />
          {!u && <Link href="/tenant" className={boton}>Ingresar como validador</Link>}
        </div>
      </Saludo>
      <div className="space-y-6 px-4 py-6 sm:px-6">
        <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
        {v === "resumen" && <Resumen e={e} />}
        {v === "solicitudes" && <Solicitudes e={e} puede={puede("COORDINADOR")} />}
        {v === "proveedores" && <Proveedores e={e} puede={puede("REVISOR_COMPRAS")} puedeConvocar={puede("COORDINADOR")} />}
        {v === "alertas" && <Alertas e={e} puede={puede("REVISOR_COMPRAS")} />}
        {v === "reportes" && <Reportes e={e} puede={puede("REVISOR_COMPRAS")} />}
        {v === "bitacora" && <Bitacora e={e} puede={puede("SUPERVISOR")} />}
      </div>
    </Marco>
  );
}

async function Saludo({ e, nombre, roles, children }: { e: string; nombre: string; roles: string; children: React.ReactNode }) {
  const [em] = await q<{ nombre: string }>(`SELECT nombre FROM emergencias FINAL WHERE id = {e:String}`, { e });
  const hora = Number(new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", hour: "numeric", hour12: false }).format(new Date()));
  const hola = hora < 12 ? "Buenos días" : hora < 19 ? "Buenas tardes" : "Buenas noches";
  const hoy = new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date()).replace(/^./, (c) => c.toUpperCase());
  return (
    <section className="px-4 pt-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-[1.7rem]">{nombre ? `${hola}, ${nombre.split(" ")[0]}.` : "Validar antes de girar"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Esto es lo que pasa en «{em?.nombre ?? e}»{roles ? ` · ${roles}` : ""}. Leer es público; decidir exige rol.</p>
        </div>
        <span className="inline-flex h-10 items-center gap-2 rounded-xl border bg-card px-3.5 text-[13px] font-semibold shadow-xs">
          <CalendarDays className="size-4 text-primary" />{hoy}
        </span>
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

async function Resumen({ e }: { e: string }) {
  const d = await cargarCuadre(e);
  if (!d.rubros.length) return <p>No hay emergencia «{e}».</p>;
  return (
    <>
      <Tablero e={e} />
      <section aria-labelledby="operar" className="rounded-[1.5rem] border-t-4 border-accent bg-ink p-5 text-ink-foreground shadow-md sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-xs font-medium tracking-wide text-white/75 uppercase">Control integrado · la regla impide gastar</p>
            <h2 id="operar" className="mt-1 text-xl font-extrabold">Operar el cupo</h2>
            <p className="mt-1 max-w-xl text-sm text-white/80">Cada tope es el total vigente por el peso del rubro, calculado desde el libro en cada lectura.</p>
          </div>
          <dl className="flex gap-8 tabular-nums">
            <div><dt className="text-xs text-white/75">Total vigente</dt><dd className="text-2xl font-semibold sm:text-3xl">{cop(d.rubros[0].total_vigente)}</dd></div>
            <div><dt className="text-xs text-white/75">Rubros bloqueados</dt><dd className="text-2xl font-semibold sm:text-3xl">{d.bloqueados} / {d.rubros.length}</dd></div>
          </dl>
        </div>
        <div className="mt-5"><Operar d={d} /></div>
      </section>
      <Sobregiros d={d} />
      <Seccion id="topes" titulo="Rubros y topes" accion={<span className="flex flex-wrap gap-2">
        <Link className={botonSecundario} href={`/tenant/presupuesto?e=${encodeURIComponent(e)}`}>Cambiar presupuesto</Link>
        <Link className={botonSecundario} href={`/tenant/donaciones?e=${encodeURIComponent(e)}`}>Donaciones</Link>
        <Link className={botonSecundario} href={`/cuadre?e=${encodeURIComponent(e)}`}>Cuadre y sobregiros</Link></span>}>
        <RubrosCuadre d={d} />
      </Seccion>
      <Detenido d={d} />
      <Libro d={d} />
    </>
  );
}

type FilaSol = { id: string; estado: string; rubro: string; objeto: string; unspsc: string; items: string[]; municipio_dane: string; monto: string;
  proveedor_nit: string; convocatoria_id: string; solicitante: string; entidad: string; ts: string; fecha: string; justificacion: string; decisor: string; asignacion_id: string };

async function Solicitudes({ e, puede }: { e: string; puede: boolean }) {
  const [sols, provs, posts, p] = await Promise.all([
    q<FilaSol>(`SELECT id, toString(estado) AS estado, rubro, objeto, unspsc, items, municipio_dane, monto, proveedor_nit, convocatoria_id, solicitante, entidad,
                       toString(ts) AS ts, toString(toDate(ts)) AS fecha, justificacion, decisor, asignacion_id
                FROM solicitudes_vigentes WHERE emergencia_id = {e:String} ORDER BY ts DESC`, { e }),
    q<{ nit: string; razon_social: string; estado: string }>(`SELECT nit, razon_social, toString(estado) AS estado FROM proveedores FINAL WHERE emergencia_id = {e:String}`, { e }),
    q<{ id: string; convocatoria_id: string; proveedor_nit: string; monto: string; objeto: string }>(
      `SELECT argMax(id, ts) AS id, convocatoria_id, proveedor_nit, argMax(monto, ts) AS monto, argMax(objeto, ts) AS objeto FROM postulaciones
       WHERE emergencia_id = {e:String} GROUP BY convocatoria_id, proveedor_nit`, { e }),
    prm(e, ["sim_ventana_dias", "sim_alerta_media", "sim_alerta_alta", "sim_peso_unspsc", "sim_peso_objeto", "sim_peso_items", "sim_fracc_ventana_dias",
      "sim_fracc_min_compras", "fracc_umbral_cop", "fracc_banda_debajo", "sobreprecio_alerta"] as const),
  ]);
  const prov = new Map(provs.map((x) => [x.nit, x]));
  const compra = (s: FilaSol): Compra => ({ id: s.id, entidad: s.entidad, municipio_dane: s.municipio_dane, unspsc: s.unspsc, objeto: s.objeto, items: s.items,
    monto: Number(s.monto), fecha: s.fecha, proveedor_nit: s.proveedor_nit });
  const pendientes = sols.filter((s) => s.estado === "PENDIENTE");
  const secop = (await Promise.all([...new Set(pendientes.map((s) => s.entidad))].map((x) => comprasSecop(x, p.sim_ventana_dias)))).flat();
  const historial = [...sols.map(compra), ...secop];
  const porId = new Map(historial.map((c) => [c.id, c]));
  const estadoDe = new Map(sols.map((s) => [s.id, s.estado]));
  return (
    <>
      <Seccion id="pend" titulo={`Pendientes de decisión (${pendientes.length})`}>
        {!pendientes.length && <p className="text-muted-foreground">No hay solicitudes pendientes.</p>}
        {pendientes.map((s) => {
          const sim = comprasSimilares(compra(s), historial, p);
          const fr = fraccionamiento(compra(s), historial, p);
          const cot = s.convocatoria_id ? compararCotizaciones(posts.filter((x) => x.convocatoria_id === s.convocatoria_id).map((x) => ({
            id: x.id, proveedor_nit: x.proveedor_nit, razon_social: prov.get(x.proveedor_nit)?.razon_social ?? x.proveedor_nit,
            proveedor_estado: prov.get(x.proveedor_nit)?.estado ?? "PENDIENTE", monto: Number(x.monto), objeto: x.objeto })), p.sobreprecio_alerta) : [];
          const pr = prov.get(s.proveedor_nit);
          return (
            <Card key={s.id} className="space-y-4 px-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-medium">{s.rubro} · {s.objeto}</p>
                  <p className="text-sm text-muted-foreground">{s.id} · {s.solicitante} ({s.entidad}) · {s.ts.slice(0, 16)}</p></div>
                <p className="text-xl font-semibold tabular-nums">{cop(s.monto)}</p>
              </div>
              <p className="text-sm">Proveedor: <strong>{pr?.razon_social ?? s.proveedor_nit}</strong> (NIT {s.proveedor_nit}) {pr && <Sello estado={pr.estado} />}</p>
              {sim.length > 0 && (
                <div className="rounded-lg border-l-4 border-yellow-500 bg-yellow-50 p-3 text-sm text-yellow-950">
                  <p className="font-medium">Compra similar · alerta {sim[0].nivel} · {sim[0].puntaje}/100 (no bloquea)</p>
                  <p className="text-xs">{sim[0].explicacion}</p>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {[compra(s), porId.get(sim[0].compra.id) ?? sim[0].compra].map((x, i) => (
                      <div key={i} className="rounded-md bg-white p-2"><p className="text-xs font-medium uppercase">{!i ? "Esta solicitud" : x.fuente === "SECOP" ? `Contrato SECOP de ${x.entidad}` : "Compra anterior"}</p>
                        <p>{x.objeto}</p><p className="tabular-nums">{cop(x.monto)} · {x.fecha} · UNSPSC {x.unspsc || "—"}{x.items.length ? ` · ${x.items.join(", ")}` : ""}
                          {x.fuente === "SECOP" ? ` · proveedor ${x.proveedor_nit}` : ` · ${estadoDe.get(x.id) ?? ""}`}</p>
                        {x.url && <a href={x.url} target="_blank" className="text-xs font-semibold underline">Ver en SECOP</a>}</div>
                    ))}
                  </div>
                </div>
              )}
              {fr && <p className="rounded-lg border-l-4 border-red-700 bg-red-50 p-3 text-sm text-red-950"><strong>Posible fraccionamiento:</strong> {fr.detalle}</p>}
              {cot.length > 0 && (
                <div className="overflow-x-auto"><p className="mb-1 text-sm font-medium">Cotizaciones de la convocatoria</p>
                  <Table><TableHeader><TableRow><TableHead>Proveedor</TableHead><TableHead className="text-right">Cotización</TableHead><TableHead>Elegible</TableHead><TableHead>Nota</TableHead></TableRow></TableHeader>
                    <TableBody>{cot.map((c) => (
                      <TableRow key={c.id} className={c.mas_baja ? "bg-emerald-50" : ""}><TableCell className="whitespace-normal">{c.razon_social}{c.mas_baja ? " · más baja elegible" : ""}</TableCell>
                        <TableCell className="text-right tabular-nums">{cop(c.monto)}</TableCell><TableCell>{c.elegible ? "sí" : "no"}</TableCell>
                        <TableCell className="whitespace-normal text-sm">{[c.motivo, c.alerta].filter(Boolean).join(" · ")}</TableCell></TableRow>
                    ))}</TableBody></Table></div>
              )}
              {puede ? (
                <form action={decidirSolicitud} className="grid grid-cols-1 gap-3 border-t pt-3 sm:grid-cols-2">
                  <input type="hidden" name="e" value={e} /><input type="hidden" name="solicitud" value={s.id} />
                  {(sim.length > 0 || fr) && (
                    <label className={`${etiqueta} sm:col-span-2`}>Compra similar: ¿cómo la ves? (obligatorio para aprobar)
                      <select name="marca_similar" className={campo} defaultValue=""><option value="">—</option>
                        {Object.entries(MARCAS_SIMILAR).map(([k, v]) => <option key={k} value={k}>{v[0].toUpperCase() + v.slice(1)}</option>)}</select></label>
                  )}
                  <label className={`${etiqueta} sm:col-span-2`}>Justificación (obligatoria)<textarea name="justificacion" required rows={2} className={campo} /></label>
                  <label className={etiqueta}>Evidencia: enlace o referencia<input name="evidencia" className={campo} placeholder="acta-comite-012.pdf" /></label>
                  <label className={etiqueta}>o archivo (se guarda su SHA-256)<input type="file" name="evidencia_archivo" className={campo} /></label>
                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <button name="decision" value="APROBADA" className={boton}>Aprobar</button>
                    <button name="decision" value="BLOQUEADA" className={botonPeligro}>Bloquear</button>
                  </div>
                </form>
              ) : <p className="text-sm text-muted-foreground">Decidir requiere rol COORDINADOR (y no ser de la entidad que pidió el gasto).</p>}
            </Card>
          );
        })}
      </Seccion>
      <Seccion id="todas" titulo="Todas las solicitudes">
        <Card className="overflow-x-auto py-0"><Table>
          <TableHeader><TableRow><TableHead>Solicitud</TableHead><TableHead>Rubro</TableHead><TableHead className="text-right">Monto</TableHead><TableHead>Estado</TableHead><TableHead>Decisión</TableHead></TableRow></TableHeader>
          <TableBody>{sols.map((s) => (
            <TableRow key={s.id}><TableCell className="whitespace-normal">{s.objeto}<div className="text-xs text-muted-foreground">{s.id}</div></TableCell><TableCell>{s.rubro}</TableCell>
              <TableCell className="text-right tabular-nums">{cop(s.monto)}</TableCell><TableCell><Sello estado={s.estado} /></TableCell>
              <TableCell className="whitespace-normal text-sm">{s.decisor ? `${s.decisor}: ${s.justificacion}` : "—"}{s.asignacion_id ? ` · ${s.asignacion_id}` : ""}</TableCell></TableRow>
          ))}</TableBody></Table></Card>
      </Seccion>
    </>
  );
}

async function Proveedores({ e, puede, puedeConvocar }: { e: string; puede: boolean; puedeConvocar: boolean }) {
  const [provs, rubros, items] = await Promise.all([
    q<{ nit: string; razon_social: string; estado: string; score: number; fecha_matricula: string; estado_rues: string }>(
      `SELECT nit, razon_social, toString(estado) AS estado, score, toString(fecha_matricula) AS fecha_matricula, estado_rues FROM proveedores FINAL
       WHERE emergencia_id = {e:String} ORDER BY estado, nit`, { e }),
    q<{ codigo: string; nombre: string }>(`SELECT codigo, nombre FROM rubros FINAL WHERE emergencia_id = {e:String} ORDER BY orden`, { e }),
    q<{ codigo: string; nombre: string }>(`SELECT codigo, nombre FROM catalogo_items FINAL WHERE activo = 1 ORDER BY nombre`),
  ]);
  return (
    <>
      <Seccion id="prov" titulo="Proveedores inscritos" accion={<Link className={botonSecundario} href={`/proveedores?e=${encodeURIComponent(e)}`}>Validar NIT con RUES y SECOP (score S1–S8)</Link>}>
        <Card className="overflow-x-auto py-0"><Table>
          <TableHeader><TableRow><TableHead>Proveedor</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">Score</TableHead><TableHead>RUES</TableHead><TableHead>Antecedentes</TableHead></TableRow></TableHeader>
          <TableBody>{provs.map((p) => (
            <TableRow key={p.nit}><TableCell className="whitespace-normal">{p.razon_social}<div className="text-xs text-muted-foreground">NIT {p.nit} · matrícula {p.fecha_matricula}</div></TableCell>
              <TableCell><Sello estado={p.estado} /></TableCell><TableCell className="text-right tabular-nums">{p.score}</TableCell><TableCell>{p.estado_rues}</TableCell>
              <TableCell>{puede ? (
                <form action={revisarAntecedentes}><input type="hidden" name="e" value={e} /><input type="hidden" name="nit" value={p.nit} />
                  <button className={botonSecundario}>Revisar (RUT, Procuraduría, SECOP, OFAC, Policía)</button></form>
              ) : <span className="text-xs text-muted-foreground">requiere REVISOR_COMPRAS</span>}</TableCell></TableRow>
          ))}</TableBody></Table></Card>
      </Seccion>
      {puedeConvocar && (
        <Tarjeta titulo="Abrir convocatoria por rubro">
          <form action={abrirConvocatoria} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input type="hidden" name="e" value={e} />
            <label className={etiqueta}>Rubro<select name="rubro" className={campo}>{rubros.map((r) => <option key={r.codigo} value={r.codigo}>{r.codigo} · {r.nombre}</option>)}</select></label>
            <label className={etiqueta}>Ítem del catálogo<select name="item" className={campo}>{items.map((i) => <option key={i.codigo} value={i.codigo}>{i.nombre}</option>)}</select></label>
            <label className={`${etiqueta} sm:col-span-2`}>Objeto<input name="objeto" required className={campo} /></label>
            <label className={etiqueta}>Municipio (DANE)<input name="municipio" defaultValue="70429" className={campo} /></label>
            <label className={etiqueta}>Presupuesto de referencia (COP)<input name="presupuesto" inputMode="numeric" className={campo} /></label>
            <label className={etiqueta}>Cierra<input type="date" name="cierra" className={campo} /></label>
            <div className="self-end"><button className={boton}>Abrir convocatoria</button></div>
          </form>
        </Tarjeta>
      )}
    </>
  );
}

async function Alertas({ e, puede }: { e: string; puede: boolean }) {
  const a = await q<{ id: string; regla: string; nivel: string; entidad_tipo: string; entidad_id: string; detalle: string; ts: string; fuente_simulada: number }>(
    `SELECT id, regla, toString(nivel) AS nivel, entidad_tipo, entidad_id, detalle, toString(ts) AS ts, fuente_simulada FROM alertas FINAL
     WHERE emergencia_id = {e:String} AND estado = 'ABIERTA' ORDER BY nivel DESC, ts DESC LIMIT 100`, { e });
  return (
    <Seccion id="alertas" titulo={`Alertas abiertas (${a.length})`}>
      {!a.length && <p className="text-muted-foreground">Sin alertas abiertas.</p>}
      {a.map((x) => (
        <Card key={x.id} size="sm" className="space-y-2 px-4">
          <p><Sello estado={x.nivel} /> <span className="font-medium">{x.regla}</span> <span className="text-sm text-muted-foreground">· {x.entidad_tipo} {x.entidad_id} · {x.ts.slice(0, 16)}</span></p>
          <p className="text-sm">{x.detalle}</p>
          {x.nivel === "BLOQUEA" && x.entidad_tipo === "FACTURA" ? (
            <Link className="text-sm underline" href={`/factura?e=${encodeURIComponent(e)}`}>Retiene un pago: resolver con dos firmas en Factura y pago</Link>
          ) : puede ? (
            <form action={cerrarAlerta} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <input type="hidden" name="e" value={e} /><input type="hidden" name="alerta" value={x.id} />
              <label className={`${etiqueta} flex-1`}>Justificación (obligatoria)<input name="justificacion" required className={campo} /></label>
              <select name="resolucion" className={`${campo} sm:w-40`}><option value="RESUELTA">Resuelta</option><option value="DESCARTADA">Descartada</option></select>
              <button className={boton}>Cerrar alerta</button>
            </form>
          ) : null}
        </Card>
      ))}
    </Seccion>
  );
}

async function Reportes({ e, puede }: { e: string; puede: boolean }) {
  const [rs, hist, p] = await Promise.all([
    q<{ id: string; radicado: string; objetivo: string; rubro: string; descripcion: string; estado: string; marcas: string[]; ts: string; texto: string; cuenta: string;
        evidencia_nombre: string; evidencia_sha256: string; gravedad: string; dispositivo: string; red: string; distancia_km: number | null; confirmaciones: string[];
        ciudadano_id: string; falso: number; identidad: string }>(
      `SELECT r.id AS id, radicado, objetivo, rubro, descripcion, toString(r.estado) AS estado, marcas, toString(ts_servidor) AS ts, descripcion AS texto,
              toString(c.creado_ts) AS cuenta, evidencia_nombre, evidencia_sha256, toString(gravedad) AS gravedad, r.dispositivo AS dispositivo, r.red AS red,
              distancia_km, confirmaciones, ciudadano_id, falso, toString(c.identidad) AS identidad
       FROM (SELECT * FROM reportes_vigentes WHERE emergencia_id = {e:String}) AS r
       LEFT JOIN (SELECT id, creado_ts, identidad FROM ciudadanos_vigentes) AS c ON c.id = r.ciudadano_id ORDER BY ts_servidor DESC LIMIT 100`, { e }),
    q<{ c: string; confirmados: string; descartados: string; falsos: string }>(
      `SELECT ciudadano_id AS c, countIf(estado = 'CONFIRMADO') AS confirmados, countIf(estado = 'DESCARTADO' AND falso = 0) AS descartados, countIf(falso = 1) AS falsos
       FROM reportes_vigentes GROUP BY ciudadano_id`),
    prm(e, ["reporte_campana_ventana_horas", "reporte_campana_min_reportes", "reporte_campana_cuentas_nuevas_dias", "reporte_campana_similitud_texto",
      "hallazgo_grave_confirmaciones"] as const),
  ]);
  const rep = new Map(hist.map((h) => [h.c, reputacion({ confirmados: Number(h.confirmados), descartados: Number(h.descartados), falsos: Number(h.falsos) })]));
  const campanas = detectarCampanas(rs.map((r) => ({ id: r.id, objetivo: r.objetivo, ts: r.ts.replace(" ", "T") + "Z", cuenta_creada: r.cuenta.replace(" ", "T") + "Z",
    // eslint-disable-next-line react-hooks/purity -- página dinámica: se renderiza en cada pedido, la hora es la del pedido
    texto: r.texto, dispositivo: r.dispositivo, red: r.red })), p, Date.now());
  const enCampana = new Set(campanas.flatMap((c) => c.reportes));
  const COLOR = { NUEVO: "text-muted-foreground", CONFIABLE: "text-emerald-800", DUDOSO: "text-red-700" } as const;
  return (
    <Seccion id="rep" titulo="Reportes ciudadanos">
      <p className="text-sm text-muted-foreground">Entran sin verificar; el público solo ve los confirmados. Quien reportó no se muestra a nadie: aquí solo su reputación.
        Un hallazgo grave necesita {p.hallazgo_grave_confirmaciones} validadores distintos o reportes independientes de otros ciudadanos.</p>
      {campanas.map((c) => <p key={c.objetivo} className="rounded-lg border-l-4 border-red-700 bg-red-50 p-3 text-sm text-red-950"><strong>Posible campaña coordinada:</strong> {c.detalle}</p>)}
      {!rs.length && <p className="text-muted-foreground">Sin reportes.</p>}
      {rs.map((r) => {
        const rp = rep.get(r.ciudadano_id);
        return (
          <Card key={r.id} size="sm" className="space-y-2 px-4">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><Sello estado={r.estado} /> <span className="font-medium">{r.radicado}</span>
              {r.gravedad === "GRAVE" && <span className="rounded bg-red-100 px-1.5 text-xs font-medium text-red-800">grave</span>}
              {r.falso === 1 && <span className="rounded bg-zinc-200 px-1.5 text-xs font-medium">falso</span>}
              {enCampana.has(r.id) && <span className="text-xs font-medium text-red-700">en campaña</span>}
              <span className="text-sm text-muted-foreground">{r.objetivo} · {r.rubro} · {r.ts.slice(0, 16)}</span></p>
            <p className="text-sm">{r.descripcion}</p>
            <p className="text-xs">Quien reporta: {r.identidad === "VERIFICADA" ? "identidad verificada" : "identidad sin verificar"}
              {rp && <> · <span className={COLOR[rp.nivel]}>{rp.nivel.toLowerCase()}</span> ({rp.texto})</>}
              {r.distancia_km !== null && <> · foto a {Number(r.distancia_km).toFixed(1)} km del municipio</>}
              {r.confirmaciones.length > 0 && <> · {r.confirmaciones.length} confirmación(es) de validador</>}</p>
            {r.evidencia_nombre && <p className="text-xs">Evidencia: <a className="underline" href={`/anexos/${r.evidencia_sha256}`} target="_blank" rel="noreferrer">{r.evidencia_nombre}</a>
              <span className="font-mono text-muted-foreground"> · sha256 {r.evidencia_sha256.slice(0, 12)}…</span></p>}
            {r.marcas.length > 0 && <ul className="list-inside list-disc text-xs text-orange-800">{r.marcas.map((m, i) => <li key={i}>{m}</li>)}</ul>}
            {puede && (r.estado === "SIN_VERIFICAR" || r.estado === "EN_REVISION") && (
              <form action={revisarReporte} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <input type="hidden" name="e" value={e} /><input type="hidden" name="reporte" value={r.id} />
                <label className={`${etiqueta} flex-1`}>Motivo<input name="motivo" required className={campo} /></label>
                <select name="estado" className={`${campo} sm:w-52`}>{r.estado === "SIN_VERIFICAR" && <option value="EN_REVISION">En revisión</option>}
                  <option value="CONFIRMADO">{r.gravedad === "GRAVE" ? "Confirmar (requiere segunda firma)" : "Confirmar hallazgo"}</option>
                  <option value="DESCARTADO">Descartar</option><option value="FALSO">Descartar como falso</option></select>
                <button className={boton}>Guardar</button>
              </form>
            )}
          </Card>
        );
      })}
    </Seccion>
  );
}

async function Bitacora({ e, puede }: { e: string; puede: boolean }) {
  const [libro, cadena, publicadas, corridas] = await Promise.all([
    q<{ ts: string; tipo: string; rubro: string; monto: string; regla: string; motivo: string; usuario: string; aprobaciones: string[] }>(
      `SELECT toString(ts) AS ts, toString(tipo) AS tipo, rubro, monto, regla, motivo, usuario, aprobaciones FROM eventos_libro
       WHERE emergencia_id = {e:String} ORDER BY ts DESC, id DESC LIMIT 40`, { e }),
    cadenaLibro(e),
    q<{ dia: string; eventos: number; ultimo_id: string; hash: string }>(
      `SELECT toString(dia) AS dia, argMin(eventos, publicada_ts) AS eventos, argMin(ultimo_id, publicada_ts) AS ultimo_id, argMin(hash, publicada_ts) AS hash
       FROM huellas_diarias WHERE emergencia_id = {e:String} GROUP BY dia`, { e }),
    q<{ ts: string; origen: string; usuario: string; detalle: string }>(
      `SELECT toString(ts) AS ts, toString(origen) AS origen, usuario, detalle FROM sincronizaciones WHERE emergencia_id = {e:String} AND resultado = 'CORRIDA'
       ORDER BY ts DESC LIMIT 5`, { e }),
  ]);
  const v = verificarHuellas(cadena.huellas, publicadas);
  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Tarjeta titulo="Integridad del libro">
          <p className={`text-sm font-medium ${v.ok ? "text-emerald-700" : "text-red-700"}`}>{v.motivo}</p>
          <p className="font-mono text-xs break-all">Último hash: {cadena.cadena.at(-1)?.hash ?? "—"}</p>
          <p className="text-xs text-muted-foreground">Append-only: no hay UPDATE ni DELETE; una corrección es un evento nuevo.</p>
        </Tarjeta>
        <Tarjeta titulo="Sincronización con SECOP">
          {corridas.map((c, i) => <p key={i} className="text-sm"><span className="tabular-nums text-muted-foreground">{c.ts.slice(0, 16)}</span> · {c.origen} · {c.usuario} · <span className="font-mono text-xs">{c.detalle}</span></p>)}
          {!corridas.length && <p className="text-sm text-muted-foreground">Sin corridas todavía: el servidor sincroniza cada 6 h.</p>}
          <Link className="text-sm font-bold text-primary" href={`/tenant/sincronizacion?e=${encodeURIComponent(e)}`}>Ver hallazgos y decidir →</Link>
          {puede && <form action={sincronizarAhora}><input type="hidden" name="e" value={e} /><button className={boton}>Sincronizar ahora</button></form>}
        </Tarjeta>
      </div>
      <Seccion id="libro" titulo="Bitácora · últimos movimientos del libro">
        <Card className="overflow-x-auto py-0"><Table>
          <TableHeader><TableRow><TableHead>Hora</TableHead><TableHead>Evento</TableHead><TableHead>Rubro</TableHead><TableHead className="text-right">Monto</TableHead><TableHead>Motivo</TableHead><TableHead>Quién · firmas</TableHead></TableRow></TableHeader>
          <TableBody>{libro.map((x, i) => (
            <TableRow key={i} className={x.tipo === "RECHAZO" ? "bg-red-50" : ""}><TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{x.ts.slice(5, 16)}</TableCell>
              <TableCell className="whitespace-nowrap"><Sello estado={x.tipo} /> <span className="font-mono text-xs">{x.regla}</span></TableCell><TableCell>{x.rubro}</TableCell>
              <TableCell className="text-right tabular-nums">{Number(x.monto) ? cop(x.monto) : ""}</TableCell><TableCell className="max-w-md whitespace-normal">{x.motivo}</TableCell>
              <TableCell className="text-sm">{[x.usuario, ...x.aprobaciones].join(" + ")}</TableCell></TableRow>
          ))}</TableBody></Table></Card>
      </Seccion>
    </>
  );
}
