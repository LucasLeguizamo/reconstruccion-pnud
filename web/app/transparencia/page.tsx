// Tablero público (ADR 0003 y 0009): cuadre por rubro, alertas activas, operaciones bloqueadas, excepciones, línea de
// tiempo de presupuesto y donaciones, hallazgos ciudadanos confirmados, huella diaria y CSV sin datos personales.
// Leer es público: nada de esta página escribe.
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { leer } from "@/lib/publico/ch.ts";
import { REGLAS } from "@/lib/publico/datos.ts";
import { cadenaLibro, cop, cuadre, emergencia, mill, prm, uno, VISIBLES, type SP } from "@/lib/paneles.ts";
import { verificarHuellas } from "@/lib/huella.ts";
import { proyectar } from "@/lib/proyeccion.ts";
import { estadoRespuesta } from "@/lib/ciudadano.ts";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Encabezado, Kpi, Marco, Seccion, Sello, Tarjeta, boton, botonSecundario, campo } from "@/components/panel";
import { Refresco } from "./refresco";
import { Pestanas } from "@/components/pestanas";
import { eventosEstadistica, verificarRegistro } from "@/lib/proyectos/datos.ts";
import { estadisticas, idAnonimo } from "@/lib/proyectos/reglas.ts";
import { Estadisticas } from "@/components/proyecto";

const REFRESCO_S = 15; // PARAMETROS §25 «Configuración de la app»: tablero_refresco_s
const PLAZO_RESPUESTA_H = 48; // PARAMETROS §25: derecho_respuesta_plazo_horas

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-4 py-10 text-muted-foreground">Leyendo el libro…</p>}>
        <Tablero searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Tablero({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const [rubros, emergencias, alertas, bloqueos, excepciones, linea, donaciones, hallazgos, sync, publicadas, asign, p, cadena] = await Promise.all([
    cuadre(e),
    leer<{ id: string; nombre: string }>(`SELECT id, nombre FROM emergencias FINAL WHERE ${VISIBLES} ORDER BY ts DESC LIMIT 12`),
    leer<{ regla: string; nivel: string; entidad_tipo: string; detalle: string; ts: string }>(
      `SELECT regla, toString(nivel) AS nivel, entidad_tipo, detalle, toString(ts) AS ts FROM alertas FINAL
       WHERE emergencia_id = {e:String} AND estado = 'ABIERTA' AND regla != 'R1' ORDER BY nivel DESC, ts DESC LIMIT 50`, { e }),
    leer<{ ts: string; regla: string; rubro: string; monto: string; motivo: string; intentado: string }>(
      `SELECT toString(ts) AS ts, regla, rubro, monto, motivo, toString(tipo_intentado) AS intentado FROM eventos_libro
       WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' ORDER BY ts DESC LIMIT 25`, { e }),
    leer<{ ts: string; tipo: string; rubro: string; motivo: string; firmas: number }>(
      `SELECT toString(ts) AS ts, toString(tipo) AS tipo, rubro, motivo, length(aprobaciones) + 1 AS firmas FROM eventos_libro
       WHERE emergencia_id = {e:String} AND (tipo = 'RESOLUCION' OR (tipo = 'SOBREGIRO' AND regla = 'ACEPTADO')) ORDER BY ts DESC LIMIT 20`, { e }),
    leer<{ ts: string; tipo: string; monto: string; motivo: string }>(
      `SELECT toString(ts) AS ts, toString(tipo) AS tipo, monto, motivo FROM eventos_libro
       WHERE emergencia_id = {e:String} AND tipo IN ('ADICION', 'REDUCCION', 'REPROGRAMACION', 'DESBLOQUEO', 'SOBREGIRO') ORDER BY ts DESC LIMIT 30`, { e }),
    leer<{ ts: string; donante: string; estado: string; monto_cop: string; destino_rubro: string }>(
      `SELECT toString(ts) AS ts, donante, toString(estado) AS estado, monto_cop, destino_rubro FROM donaciones_vigentes WHERE emergencia_id = {e:String} ORDER BY ts DESC`, { e }),
    leer<{ id: string; radicado: string; rubro: string; descripcion: string; ts: string; respuesta: string }>(
      `SELECT r.id AS id, r.radicado AS radicado, r.rubro AS rubro, r.descripcion AS descripcion, toString(r.ts_servidor) AS ts, ifNull(x.texto, '') AS respuesta
       FROM (SELECT * FROM reportes_vigentes WHERE emergencia_id = {e:String} AND estado = 'CONFIRMADO') AS r
       LEFT JOIN (SELECT reporte_id, argMax(texto, ts) AS texto FROM respuestas_reporte WHERE emergencia_id = {e:String} GROUP BY reporte_id) AS x ON x.reporte_id = r.id
       ORDER BY r.ts_servidor DESC LIMIT 20`, { e }),
    // Último resultado de conciliación de cada contrato observado en SECOP (no solo la última corrida).
    leer<{ id_contrato: string; resultado: string; ts: string; entidad: string; proveedor: string; objeto: string; valor: string; url: string }>(
      `SELECT s.id_contrato AS id_contrato, s.r AS resultado, toString(s.ultimo) AS ts, c.entidad AS entidad, c.proveedor AS proveedor,
              left(c.objeto, 160) AS objeto, c.valor AS valor, c.url AS url
       FROM (SELECT id_contrato, toString(argMax(resultado, ts)) AS r, max(ts) AS ultimo FROM sincronizaciones
             WHERE emergencia_id = {e:String} AND resultado IN ('OK', 'NO_REGISTRADO', 'FUERA_DE_RUBRO', 'RUBRO_MAL_ASIGNADO', 'SOBRECUPO', 'DIFERENCIA_VALOR')
             GROUP BY id_contrato) AS s
       LEFT JOIN (SELECT id_contrato, entidad, proveedor, objeto, valor, url FROM contratos_observados FINAL) AS c ON c.id_contrato = s.id_contrato
       ORDER BY s.ultimo DESC`, { e }),
    leer<{ dia: string; eventos: number; ultimo_id: string; hash: string }>(
      `SELECT toString(dia) AS dia, argMin(eventos, publicada_ts) AS eventos, argMin(ultimo_id, publicada_ts) AS ultimo_id, argMin(hash, publicada_ts) AS hash
       FROM huellas_diarias WHERE emergencia_id = {e:String} GROUP BY dia ORDER BY dia`, { e }),
    leer<{ rubro: string; monto: string; fecha: string }>(
      `SELECT rubro, monto, toString(toDate(ts)) AS fecha FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION'`, { e }),
    prm(e, ["proyeccion_ventana_dias"] as const),
    cadenaLibro(e),
  ]);
  const sinControl = sync.filter((x) => x.resultado !== "OK");
  const [rapidas, evStats, registro] = await Promise.all([
    leer<{ ts: string; proyecto_id: string; justificacion: string; firmas: number }>(
      `SELECT toString(ts) AS ts, proyecto_id, justificacion, length(firmas) AS firmas FROM proyecto_eventos
       WHERE emergencia_id = {e:String} AND tipo = 'EXCEPCION_APROBADA' ORDER BY ts DESC LIMIT 20`, { e }),
    eventosEstadistica(), verificarRegistro(),
  ]);
  const secreto = process.env.SESION_SECRETO ?? "";
  if (!rubros.length) return <p className="mx-auto max-w-7xl px-4 py-10">No hay emergencia «{e}».</p>;

  const suma = (k: keyof (typeof rubros)[number]) => rubros.reduce((a, r) => a + Number(r[k]), 0);
  const hoy = new Date().toISOString().slice(0, 10);
  const proy = Object.fromEntries(rubros.map((r) => [r.rubro, proyectar(r.rubro, Number(r.disponible),
    asign.filter((a) => a.rubro === r.rubro).map((a) => ({ monto: Number(a.monto), fecha: a.fecha })), hoy, p.proyeccion_ventana_dias)]));
  const verif = verificarHuellas(cadena.huellas, publicadas);
  // eslint-disable-next-line react-hooks/purity -- página dinámica: se renderiza en cada pedido, la hora es la del pedido
  const ahora = Date.now();

  return (
    <Marco titulo="Transparencia" items={[
      { href: "#cuadre", etiqueta: "Cuadre por rubro" },
      { href: "#alertas", etiqueta: "Alertas activas" },
      { href: "#bloqueos", etiqueta: "Operaciones bloqueadas" },
      { href: "#presupuesto", etiqueta: "Cambios presupuestales" },
      { href: "#integridad", etiqueta: "Integridad del libro" },
      { href: `/transparencia/csv?e=${encodeURIComponent(e)}`, etiqueta: "Descargar CSV" },
    ]}>
      <Encabezado embebido antetitulo="Transparencia · sin datos personales" titulo="¿En qué va la plata de la emergencia?"
        bajada="Cada cifra sale del libro append-only. Lo que el sistema bloqueó también se publica.">
        <div className="flex flex-wrap items-center gap-3">
          <form className="flex items-center gap-2">
            <label htmlFor="e" className="text-sm text-muted-foreground">Emergencia</label>
            <select id="e" name="e" defaultValue={e} className={`${campo} w-auto max-w-[22rem]`}>
              {emergencias.map((x) => <option key={x.id} value={x.id}>{x.nombre || x.id}</option>)}
            </select>
            <button className={boton}>Ver</button>
          </form>
          <a href={`/transparencia/csv?e=${encodeURIComponent(e)}`} className={botonSecundario} download>
            Descargar CSV (sin datos personales)
          </a>
          <Refresco segundos={REFRESCO_S} />
        </div>
      </Encabezado>

      <div className="space-y-8 px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <div className="relative overflow-hidden rounded-[1.15rem] border bg-gradient-to-br from-accent via-accent/55 to-card p-5 sm:col-span-2 xl:col-span-1">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em]">En curso</p>
            <p className="mt-3 font-display text-4xl font-extrabold tracking-tight">{mill(rubros[0].total_vigente)}</p>
            <p className="mt-1 text-sm">Total vigente</p>
            <p className="mt-3 truncate text-xs font-semibold text-foreground/75">{emergencias.find((x) => x.id === e)?.nombre ?? e}</p>
          </div>
          <Kpi etiqueta="Asignado" valor={mill(suma("comprometido"))} />
          <Kpi etiqueta="Ejecutado" valor={mill(suma("causado"))} nota={`Pagado ${mill(suma("pagado"))}`} />
          <Kpi etiqueta="Saldo" valor={mill(suma("disponible"))} tono="bien" />
          <Kpi etiqueta="Alertas · bloqueos" valor={`${alertas.length} · ${bloqueos.length}`} tono={alertas.length || bloqueos.length ? "mal" : "neutro"} />
        </div>

        <Seccion id="cuadre" titulo="Cuadre por rubro: tope, asignado, ejecutado y saldo">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {rubros.map((r) => (
              <Card key={r.rubro} size="sm" className="px-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">{r.rubro} · {r.nombre}</p>
                  <Sello estado={r.estado} />
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-muted" role="meter" aria-label={`Uso del tope de ${r.nombre}`}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, r.uso_pct)}>
                  <div className={`h-full rounded-full ${r.estado === "ABIERTO" ? "bg-success" : r.estado === "ALERTA" ? "bg-accent" : r.estado === "CRITICO" ? "bg-warning" : "bg-destructive"}`}
                    style={{ width: `${Math.min(100, r.uso_pct)}%` }} />
                </div>
                <dl className="grid grid-cols-2 gap-y-0.5 text-sm tabular-nums">
                  <dt className="text-muted-foreground">Tope</dt><dd className="text-right">{mill(r.tope)}</dd>
                  <dt className="text-muted-foreground">Asignado</dt><dd className="text-right whitespace-nowrap">{mill(r.comprometido)} · {r.uso_pct}%</dd>
                  <dt className="text-muted-foreground">Ejecutado</dt><dd className="text-right">{mill(r.causado)}</dd>
                  <dt className="text-muted-foreground">Saldo</dt><dd className="text-right font-medium">{mill(r.disponible)}</dd>
                </dl>
                <p className="text-xs text-muted-foreground">{proy[r.rubro].texto}</p>
              </Card>
            ))}
          </div>
        </Seccion>

        <Pestanas etiqueta="Detalle de la emergencia" pestanas={[
          { id: "alertas", etiqueta: "Alertas", cuenta: alertas.length, alerta: true, contenido: alertas.length ? (
            <ul className="grid gap-2 lg:grid-cols-2">
              {alertas.map((a, i) => (
                <li key={i} className="rounded-lg border bg-card p-3 text-sm">
                  <Sello estado={a.nivel} /> <span className="ml-1 font-medium">{a.regla} · {REGLAS[a.regla] ?? a.regla}</span>
                  <div className="mt-1 text-muted-foreground">{a.detalle}</div>
                </li>
              ))}
            </ul>
          ) : <Vacio>Sin alertas abiertas.</Vacio> },
          { id: "bloqueos", etiqueta: "Bloqueos", cuenta: bloqueos.length, alerta: true, contenido: (
            <>
              <Nota>Operaciones que la compuerta detuvo antes del giro, con la regla que las frenó.</Nota>
              {bloqueos.length ? (
                <ul className="grid gap-2 lg:grid-cols-2">
                  {bloqueos.map((b, i) => (
                    <li key={i} className="rounded-lg border border-destructive/20 bg-card p-3 text-sm">
                      <span className="font-medium">{b.ts.slice(0, 16)} · {b.intentado} {b.rubro !== "GLOBAL" ? `en ${b.rubro}` : ""} {Number(b.monto) ? `por ${cop(b.monto)}` : ""}</span>
                      <span className="ml-2 font-mono text-xs">{b.regla}</span>
                      <div>{b.motivo}</div>
                    </li>
                  ))}
                </ul>
              ) : <Vacio>Ningún bloqueo todavía.</Vacio>}
            </>
          ) },
          { id: "presupuesto", etiqueta: "Cambios presupuestales", cuenta: linea.length, contenido: linea.length ? (
            <ol className="relative space-y-3 border-l pl-5 text-sm">
              {linea.map((l, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[1.6rem] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary" aria-hidden />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground tabular-nums">{l.ts.slice(0, 16)}</span><Sello estado={l.tipo} />
                    {Number(l.monto) ? <strong className="tabular-nums">{cop(l.monto)}</strong> : null}
                  </div>
                  <div>{l.motivo}</div>
                </li>
              ))}
            </ol>
          ) : <Vacio>Sin cambios presupuestales.</Vacio> },
          { id: "donaciones", etiqueta: "Donaciones", cuenta: donaciones.length, contenido: (
            <>
              <Nota>Solo las donaciones conciliadas suman al total.</Nota>
              {donaciones.length ? (
                <Table>
                  <TableHeader><TableRow><TableHead>Donante</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">COP</TableHead><TableHead>Destino</TableHead></TableRow></TableHeader>
                  <TableBody>{donaciones.map((d, i) => (
                    <TableRow key={i}><TableCell className="whitespace-normal">{d.donante}</TableCell><TableCell><Sello estado={d.estado} /></TableCell>
                      <TableCell className="text-right tabular-nums">{cop(d.monto_cop)}</TableCell><TableCell>{d.destino_rubro || "—"}</TableCell></TableRow>
                  ))}</TableBody>
                </Table>
              ) : <Vacio>Sin donaciones registradas.</Vacio>}
            </>
          ) },
          { id: "excepciones", etiqueta: "Excepciones", cuenta: excepciones.length + rapidas.length, contenido: (
            <>
              <Nota>Siempre con dos firmas de entidades distintas.</Nota>
              {excepciones.length || rapidas.length ? (
                <ul className="grid gap-2 lg:grid-cols-2">
                  {excepciones.map((x, i) => (
                    <li key={i} className="rounded-lg border bg-card p-3 text-sm"><Sello estado={x.tipo} /> <span className="text-muted-foreground">{x.ts.slice(0, 16)} · {x.firmas} firmas</span><div>{x.motivo}</div></li>
                  ))}
                  {rapidas.map((x, i) => (
                    <li key={`r${i}`} className="rounded-lg border bg-card p-3 text-sm"><Sello estado="PAGO RÁPIDO" /> <span className="text-muted-foreground">{x.ts.slice(0, 16)} · proyecto {x.proyecto_id} · {x.firmas} firmas</span><div>{x.justificacion}</div></li>
                  ))}
                </ul>
              ) : <Vacio>Ninguna excepción.</Vacio>}
            </>
          ) },
          { id: "hallazgos", etiqueta: "Hallazgos ciudadanos", cuenta: hallazgos.length, contenido: (
            <>
              <Nota>Solo se publican hallazgos verificados. Quien reportó no se publica. El señalado tiene derecho de respuesta.</Nota>
              {hallazgos.length ? (
                <ul className="grid gap-2 lg:grid-cols-2">
                  {hallazgos.map((h) => {
                    const r = estadoRespuesta(h.ts.replace(" ", "T") + "Z", !!h.respuesta, ahora, PLAZO_RESPUESTA_H);
                    return (
                      <li key={h.id} className="rounded-lg border bg-card p-3 text-sm">
                        <p className="font-medium">{h.radicado} · {h.rubro}</p><p>{h.descripcion}</p>
                        <p className="mt-1 text-muted-foreground">Respuesta: {r === "RESPONDIO" ? `«${h.respuesta}»` : r === "NO_RESPONDIO" ? "no respondió" : "en plazo para responder"}</p>
                      </li>
                    );
                  })}
                </ul>
              ) : <Vacio>Sin hallazgos confirmados.</Vacio>}
            </>
          ) },
          { id: "secop", etiqueta: "SECOP", cuenta: sinControl.length, alerta: true, contenido: sync.length ? (
            <div className="space-y-3">
              <Nota>Contratos publicados en SECOP II, SECOP I y la Tienda Virtual del Estado frente al control previo. Se cruzan cada 6 h; última revisión: {sync[0].ts.slice(0, 16)} UTC.</Nota>
              <ul className="flex flex-wrap gap-2 text-sm">{[...new Set(sync.map((x) => x.resultado))].map((r) => (
                <li key={r}><Sello estado={r} /> <span className="tabular-nums">{sync.filter((x) => x.resultado === r).length}</span></li>))}</ul>
              {sinControl.length ? (
                <ul className="grid gap-2 text-sm lg:grid-cols-2">
                  {sinControl.slice(0, 12).map((x) => (
                    <li key={x.id_contrato} className="rounded-lg border bg-card p-3">
                      <p className="font-medium">{x.entidad || "—"} · <span className="tabular-nums">{cop(x.valor || 0)}</span></p>
                      <p className="text-xs text-muted-foreground">{x.objeto}{x.proveedor ? ` · ${x.proveedor}` : ""}</p>
                      <p className="text-xs"><Sello estado={x.resultado} /> contrato sin control previo
                        {x.url && <> · <a className="font-bold text-primary" href={x.url} target="_blank" rel="noreferrer">ver en la fuente ↗</a></>}</p>
                    </li>
                  ))}
                </ul>
              ) : <Vacio>Todos los contratos observados pasaron por el control previo.</Vacio>}
            </div>
          ) : <Vacio>Todavía no hay contratos observados para esta emergencia.</Vacio> },
          { id: "integridad", etiqueta: "Integridad", contenido: (
            <div className="grid gap-4 lg:grid-cols-2">
              <Tarjeta titulo="Huella diaria del libro">
                <p className={`text-sm font-medium ${verif.ok ? "text-emerald-700" : "text-red-700"}`}>{verif.ok ? "Íntegro: " : "Alterado: "}{verif.motivo}</p>
                <ul className="space-y-1 font-mono text-xs">
                  {cadena.huellas.slice(-7).reverse().map((h) => <li key={h.dia}>{h.dia} · {h.eventos} eventos · {h.hash.slice(0, 24)}…</li>)}
                </ul>
                <p className="text-xs text-muted-foreground">SHA-256 encadenado sobre {cadena.eventos} eventos. Cualquiera puede recalcularlo con la <Link className="underline" href={`/api/v1/emergencias/${encodeURIComponent(e)}/libro`}>API del libro</Link>.</p>
              </Tarjeta>
              <Tarjeta titulo="Registro de decisiones de validadores">
                <p className={`text-sm font-medium ${registro.ok ? "text-emerald-700" : "text-red-700"}`}>{registro.ok ? "Íntegro: " : "Alterado: "}{registro.motivo}</p>
                <p className="break-all font-mono text-xs">Último hash: {registro.ultimo}</p>
                <p className="text-xs text-muted-foreground">Cada decisión, asignación, excepción y apelación se encadena con SHA-256 y la huella de cada día se publica: ni el administrador puede reescribirla sin que se note.</p>
              </Tarjeta>
            </div>
          ) },
          { id: "validadores", etiqueta: "Validadores", contenido: (
            <>
              <Nota>Casos asignados al azar, decisiones, descartes, excepciones pedidas y horas hasta la primera decisión. El ID es estable y no identifica a la persona.</Nota>
              <Estadisticas filas={estadisticas(evStats).map((x) => ({ ...x, id: idAnonimo(x.validador, secreto) }))} />
            </>
          ) },
        ]} />

        <p className="text-xs text-muted-foreground">Fuente: libro de {e} · {uno(sp.e) ? "" : "emergencia más reciente · "}Ley 1581 de 2012: sin datos personales.</p>
      </div>
    </Marco>
  );
}

const Nota = ({ children }: { children: ReactNode }) => <p className="mb-3 text-sm text-muted-foreground">{children}</p>;
const Vacio = ({ children }: { children: ReactNode }) => <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">{children}</p>;
