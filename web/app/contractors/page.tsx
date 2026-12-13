// Panel de contratistas (ADR 0037): solicitud de gasto por rubro → elegir proveedor validado comparando cotizaciones →
// asignar por la compuerta (bloquea si excede el cupo) → factura electrónica + constancia de recibido → estado.
import { Suspense } from "react";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { usuarioActual, usuariosDemo } from "@/lib/sesion.ts";
import { rolesEn } from "@/lib/permisos.ts";
import { compararCotizaciones } from "@/lib/solicitudes.ts";
import { cop, cuadre, emergencia, prm, uno, type SP } from "@/lib/paneles.ts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { Encabezado, Marco, SinSesion, Seccion, Sello, Tarjeta, Veredicto, boton, campo, etiqueta } from "@/components/panel";
import { asignarSolicitud, cargarSoporte, crearSolicitud, responderReporte } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-4 py-10 text-muted-foreground">Leyendo el libro…</p>}><Contratistas searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Contratistas({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const u = await usuarioActual();
  const puede = !!u && rolesEn(u.roles, e).includes("CONTRATISTA");
  const [rubros, items, provs, convs, posts, sols, facturas, alertas, usuarios, p] = await Promise.all([
    cuadre(e),
    q<{ codigo: string; nombre: string; rubro: string; techo: string }>(`SELECT codigo, nombre, rubro, ifNull(precio_techo, 0) AS techo FROM catalogo_items FINAL WHERE activo = 1 ORDER BY nombre`),
    q<{ nit: string; razon_social: string; estado: string }>(`SELECT nit, razon_social, toString(estado) AS estado FROM proveedores FINAL WHERE emergencia_id = {e:String} ORDER BY razon_social`, { e }),
    q<{ id: string; rubro: string; objeto: string; presupuesto_ref: string }>(`SELECT id, rubro, objeto, presupuesto_ref FROM convocatorias_vigentes WHERE emergencia_id = {e:String} AND estado = 'ABIERTA'`, { e }),
    q<{ id: string; convocatoria_id: string; proveedor_nit: string; monto: string; objeto: string }>(
      `SELECT argMax(id, ts) AS id, convocatoria_id, proveedor_nit, argMax(monto, ts) AS monto, argMax(objeto, ts) AS objeto FROM postulaciones
       WHERE emergencia_id = {e:String} GROUP BY convocatoria_id, proveedor_nit`, { e }),
    u ? q<{ id: string; estado: string; rubro: string; objeto: string; monto: string; proveedor_nit: string; justificacion: string; asignacion_id: string; items: string[]; ts: string }>(
      `SELECT id, toString(estado) AS estado, rubro, objeto, monto, proveedor_nit, justificacion, asignacion_id, items, toString(ts) AS ts FROM solicitudes_vigentes
       WHERE emergencia_id = {e:String} AND solicitante = {u:String} ORDER BY ts DESC`, { e, u: u.id }) : Promise.resolve([]),
    q<{ id: string; asignacion_id: string; numero_factura: string; total: string; estado: string; pago_bloqueado: number }>(
      `SELECT id, asignacion_id, numero_factura, total, estado, pago_bloqueado FROM v_facturas_estado WHERE emergencia_id = {e:String}`, { e }),
    q<{ regla: string; nivel: string; entidad_id: string; detalle: string }>(
      `SELECT regla, toString(nivel) AS nivel, entidad_id, detalle FROM alertas FINAL WHERE emergencia_id = {e:String} AND estado = 'ABIERTA'
       AND entidad_tipo IN ('SOLICITUD', 'FACTURA', 'ASIGNACION') ORDER BY ts DESC LIMIT 200`, { e }),
    usuariosDemo(),
    prm(e, ["sobreprecio_alerta"] as const),
  ]);
  // Reportes ciudadanos sobre mis asignaciones: sin datos de quién reportó (ni id de ciudadano ni evidencia).
  const reportes = u && sols.some((s) => s.asignacion_id) ? await q<{ id: string; radicado: string; objetivo: string; estado: string; descripcion: string; respondido: number }>(
    `SELECT r.id AS id, r.radicado AS radicado, r.objetivo AS objetivo, toString(r.estado) AS estado, r.descripcion AS descripcion, ifNull(x.n, 0) > 0 AS respondido
     FROM (SELECT * FROM reportes_vigentes WHERE emergencia_id = {e:String} AND objetivo IN {a:Array(String)} AND estado != 'DESCARTADO') AS r
     LEFT JOIN (SELECT reporte_id, count() AS n FROM respuestas_reporte GROUP BY reporte_id) AS x ON x.reporte_id = r.id`,
    { e, a: sols.map((s) => s.asignacion_id).filter(Boolean) }) : [];
  const prov = new Map(provs.map((x) => [x.nit, x]));
  const misIds = new Set([...sols.map((s) => s.id), ...sols.map((s) => s.asignacion_id), ...facturas.filter((f) => sols.some((s) => s.asignacion_id === f.asignacion_id)).map((f) => f.id)]);
  const misAlertas = alertas.filter((a) => misIds.has(a.entidad_id));
  const aprobadores = usuarios.filter((x) => rolesEn(x.roles, e).includes("APROBADOR"));
  const validados = provs.filter((x) => x.estado === "VALIDADO" || x.estado === "VALIDADO_CON_ALERTA");

  return (
    <Marco titulo="Contratistas" items={[
      { href: "#cupos", etiqueta: "Cupos por rubro" },
      { href: "#cotizaciones", etiqueta: "Cotizaciones" },
      { href: "#mias", etiqueta: "Mis solicitudes" },
      { href: `/transparencia?e=${encodeURIComponent(e)}`, etiqueta: "Tablero público" },
      { href: `/login?volver=${encodeURIComponent(`/contractors?e=${e}`)}`, etiqueta: "Cambiar de usuario" },
    ]}>
      <Encabezado embebido antetitulo={`Panel contratistas · Control previo · ${e}`} titulo="Pedir, asignar y soportar el gasto"
        bajada="La solicitud no toca el cupo: un validador la aprueba y la asignación pasa por la compuerta, que bloquea si excede el cupo del rubro." />
      <div className="space-y-6 px-4 py-6 sm:px-6">
        <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
        {!puede && <SinSesion rol="CONTRATISTA" volver={`/contractors?e=${e}`} />}

        <Seccion id="cupos" titulo="Cupo disponible por rubro">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {rubros.map((r) => (
              <div key={r.rubro} className="min-w-36 shrink-0 rounded-lg border p-3 text-sm">
                <p className="font-medium">{r.rubro} <Sello estado={r.estado} /></p><p className="tabular-nums">{cop(r.disponible)}</p>
              </div>
            ))}
          </div>
        </Seccion>

        {puede && (
          <Tarjeta titulo="1 · Nueva solicitud de gasto">
            <form action={crearSolicitud} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input type="hidden" name="e" value={e} />
              <label className={etiqueta}>Rubro<select name="rubro" className={campo}>{rubros.map((r) => <option key={r.rubro} value={r.rubro}>{r.rubro} · {r.nombre} · {r.estado}</option>)}</select></label>
              <label className={etiqueta}>Ítem del catálogo<select name="item" className={campo}>{items.map((i) => <option key={i.codigo} value={i.codigo}>{i.nombre}{Number(i.techo) ? ` (techo ${cop(i.techo)})` : ""}</option>)}</select></label>
              <label className={etiqueta}>Monto (COP)<input name="monto" required inputMode="numeric" className={campo} /></label>
              <label className={`${etiqueta} sm:col-span-3`}>Objeto<input name="objeto" required className={campo} placeholder="Suministro de agua potable en bolsas de 6 litros para familias damnificadas" /></label>
              <label className={etiqueta}>Cotización elegida (convocatoria)<select name="postulacion" className={campo}><option value="">— elegir proveedor abajo —</option>
                {posts.map((x) => <option key={x.id} value={x.id}>{prov.get(x.proveedor_nit)?.razon_social ?? x.proveedor_nit} · {cop(x.monto)}</option>)}</select></label>
              <label className={etiqueta}>o proveedor validado<select name="nit" className={campo}>{validados.map((x) => <option key={x.nit} value={x.nit}>{x.razon_social} · {x.estado}</option>)}</select></label>
              <label className={etiqueta}>Municipio (DANE)<input name="municipio" defaultValue="70429" className={campo} /></label>
              <label className={etiqueta}>Contrato SECOP (si ya existe)<input name="id_secop" className={campo} /></label>
              <label className={`${etiqueta} sm:col-span-2`}>Motivo<input name="motivo" className={campo} /></label>
              <div><button className={boton}>Crear solicitud</button></div>
            </form>
          </Tarjeta>
        )}

        <Seccion id="cotizaciones" titulo="2 · Comparar cotizaciones">
          {!convs.length && <p className="text-muted-foreground">No hay convocatorias abiertas.</p>}
          {convs.map((c) => {
            const cs = compararCotizaciones(posts.filter((x) => x.convocatoria_id === c.id).map((x) => ({ id: x.id, proveedor_nit: x.proveedor_nit,
              razon_social: prov.get(x.proveedor_nit)?.razon_social ?? x.proveedor_nit, proveedor_estado: prov.get(x.proveedor_nit)?.estado ?? "PENDIENTE",
              monto: Number(x.monto), objeto: x.objeto })), p.sobreprecio_alerta);
            return (
              <Card key={c.id} className="overflow-x-auto px-4">
                <p className="font-medium">{c.rubro} · {c.objeto} <span className="text-sm font-normal text-muted-foreground">· referencia {cop(c.presupuesto_ref)}</span></p>
                {cs.length ? (
                  <Table><TableHeader><TableRow><TableHead>Proveedor</TableHead><TableHead className="text-right">Cotización</TableHead><TableHead>Estado</TableHead><TableHead>Nota</TableHead></TableRow></TableHeader>
                    <TableBody>{cs.map((x) => (
                      <TableRow key={x.id} className={x.mas_baja ? "bg-emerald-50" : !x.elegible ? "opacity-60" : ""}>
                        <TableCell className="whitespace-normal">{x.razon_social}{x.mas_baja ? " · más baja elegible" : ""}<div className="text-xs text-muted-foreground">{x.objeto}</div></TableCell>
                        <TableCell className="text-right tabular-nums">{cop(x.monto)}</TableCell><TableCell><Sello estado={x.proveedor_estado} /></TableCell>
                        <TableCell className="whitespace-normal text-sm">{[x.motivo, x.alerta].filter(Boolean).join(" · ")}</TableCell></TableRow>
                    ))}</TableBody></Table>
                ) : <p className="text-sm text-muted-foreground">Sin postulaciones todavía.</p>}
              </Card>
            );
          })}
        </Seccion>

        {puede && reportes.length > 0 && (
          <Seccion id="respuesta" titulo="Reportes ciudadanos sobre mis asignaciones (derecho de respuesta)">
            {reportes.map((r) => (
              <Card key={r.id} size="sm" className="space-y-2 px-4">
                <p><Sello estado={r.estado} /> <span className="font-medium">{r.radicado}</span> <span className="text-xs text-muted-foreground">· {r.objetivo}</span></p>
                <p className="text-sm">{r.descripcion}</p>
                {r.respondido ? <p className="text-sm text-emerald-700">Ya respondiste.</p> : (
                  <form action={responderReporte} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <input type="hidden" name="e" value={e} /><input type="hidden" name="reporte" value={r.id} />
                    <label className={`${etiqueta} flex-1`}>Tu respuesta<input name="texto" required minLength={10} className={campo} /></label>
                    <button className={boton}>Responder</button>
                  </form>
                )}
              </Card>
            ))}
          </Seccion>
        )}

        {puede && (
          <Seccion id="mias" titulo="3 · Mis solicitudes: asignar, soportar y ver el estado">
            {!sols.length && <p className="text-muted-foreground">Todavía no creaste solicitudes.</p>}
            {sols.map((s) => {
              const fs = facturas.filter((f) => f.asignacion_id && f.asignacion_id === s.asignacion_id);
              const al = misAlertas.filter((a) => a.entidad_id === s.id || a.entidad_id === s.asignacion_id || fs.some((f) => f.id === a.entidad_id));
              const estado = s.estado === "ASIGNADA" ? (fs.some((f) => f.pago_bloqueado) ? "EN_REVISION" : "APROBADA") : s.estado === "BLOQUEADA" ? "BLOQUEADA" : s.estado === "PENDIENTE" ? "EN_REVISION" : "APROBADA";
              return (
                <Card key={s.id} className="space-y-3 px-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><p className="font-medium">{s.rubro} · {s.objeto}</p><p className="text-xs text-muted-foreground">{s.id} · {prov.get(s.proveedor_nit)?.razon_social ?? s.proveedor_nit}</p></div>
                    <div className="text-right"><Sello estado={s.estado} /> <span className="text-xs">· {estado === "APROBADA" ? "aprobado" : estado === "BLOQUEADA" ? "bloqueado" : "en revisión"}</span>
                      <p className="text-lg font-semibold tabular-nums">{cop(s.monto)}</p></div>
                  </div>
                  {s.justificacion && <p className="text-sm text-muted-foreground">Validador: {s.justificacion}</p>}
                  {al.map((a, i) => <p key={i} className="rounded-md border-l-4 border-yellow-500 bg-yellow-50 p-2 text-sm text-yellow-950"><strong>{a.regla}</strong> · {a.detalle}</p>)}
                  {s.estado === "APROBADA" && (
                    <form action={asignarSolicitud} className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-end">
                      <input type="hidden" name="e" value={e} /><input type="hidden" name="solicitud" value={s.id} />
                      <label className={etiqueta}>Segunda firma (solo si la compuerta la pide)<select name="aprobador" className={campo}><option value="">—</option>
                        {aprobadores.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
                      <label className={etiqueta}>PIN<input type="password" name="pin_aprobador" inputMode="numeric" autoComplete="off" className={campo} /></label>
                      <button className={boton}>Asignar por la compuerta</button>
                    </form>
                  )}
                  {s.estado === "ASIGNADA" && (
                    <>
                      {fs.map((f) => <p key={f.id} className="text-sm">Factura {f.numero_factura}: {cop(f.total)} <Sello estado={f.estado} />{f.pago_bloqueado ? <span className="ml-2 text-red-700">pago retenido</span> : null}</p>)}
                      <form action={cargarSoporte} className="grid grid-cols-1 gap-3 border-t pt-3 sm:grid-cols-3">
                        <input type="hidden" name="e" value={e} /><input type="hidden" name="asignacion" value={s.asignacion_id} />
                        <label className={etiqueta}>Número de factura<input name="numero" required className={campo} /></label>
                        <label className={etiqueta}>CUFE<input name="cufe" required className={campo} /></label>
                        <label className={etiqueta}>Fecha de emisión<input type="date" name="fecha" className={campo} /></label>
                        <label className={etiqueta}>Ítem<select name="item" defaultValue={s.items[0]} className={campo}>{items.map((i) => <option key={i.codigo} value={i.codigo}>{i.nombre}</option>)}</select></label>
                        <label className={etiqueta}>Cantidad<input name="cantidad" required inputMode="decimal" className={campo} /></label>
                        <label className={etiqueta}>Precio unitario (COP)<input name="precio" required inputMode="numeric" className={campo} /></label>
                        <label className={etiqueta}>Factura electrónica (PDF o XML)<input type="file" name="factura" accept=".pdf,.xml,application/pdf,text/xml" required className={campo} /></label>
                        <label className={etiqueta}>Constancia de recibido (PDF)<input type="file" name="recibido" accept=".pdf,application/pdf" required className={campo} /></label>
                        <label className={etiqueta}>Cantidad recibida<input name="recibida" required inputMode="decimal" className={campo} /></label>
                        <label className={etiqueta}>Lugar de entrega<input name="lugar" required className={campo} /></label>
                        <label className={etiqueta}>Municipio (DANE)<input name="municipio" defaultValue="70429" className={campo} /></label>
                        <div className="self-end"><button className={boton}>Cargar factura y recibido</button></div>
                      </form>
                    </>
                  )}
                </Card>
              );
            })}
          </Seccion>
        )}
      </div>
    </Marco>
  );
}
