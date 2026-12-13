// Tablero público (ADR 0003 y 0009): cuadre por rubro, alertas activas, operaciones bloqueadas, excepciones, línea de
// tiempo de presupuesto y donaciones, hallazgos ciudadanos confirmados, huella diaria y CSV sin datos personales.
// Leer es público: nada de esta página escribe.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { leer } from "@/lib/publico/ch.ts";
import { REGLAS } from "@/lib/publico/datos.ts";
import { cadenaLibro, cop, cuadre, emergencia, mill, prm, uno, type SP } from "@/lib/paneles.ts";
import { verificarHuellas } from "@/lib/huella.ts";
import { proyectar } from "@/lib/proyeccion.ts";
import { estadoRespuesta } from "@/lib/ciudadano.ts";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Encabezado, Kpi, Seccion, Sello, Tarjeta } from "@/components/panel";
import { Refresco } from "./refresco";

const REFRESCO_S = 15; // PARAMETROS §20 «Configuración de la app»: tablero_refresco_s
const PLAZO_RESPUESTA_H = 48; // PARAMETROS §20: derecho_respuesta_plazo_horas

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
    leer<{ id: string; nombre: string }>(`SELECT id, nombre FROM emergencias FINAL ORDER BY ts DESC LIMIT 12`),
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
    leer<{ ts: string; resultado: string; n: string }>(
      `SELECT toString(max(ts)) AS ts, toString(resultado) AS resultado, count() AS n FROM sincronizaciones
       WHERE emergencia_id = {e:String} AND corrida_id = (SELECT argMax(corrida_id, ts) FROM sincronizaciones WHERE emergencia_id = {e:String})
         AND resultado != 'CORRIDA' GROUP BY resultado`, { e }),
    leer<{ dia: string; eventos: number; ultimo_id: string; hash: string }>(
      `SELECT toString(dia) AS dia, argMin(eventos, publicada_ts) AS eventos, argMin(ultimo_id, publicada_ts) AS ultimo_id, argMin(hash, publicada_ts) AS hash
       FROM huellas_diarias WHERE emergencia_id = {e:String} GROUP BY dia ORDER BY dia`, { e }),
    leer<{ rubro: string; monto: string; fecha: string }>(
      `SELECT rubro, monto, toString(toDate(ts)) AS fecha FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION'`, { e }),
    prm(e, ["proyeccion_ventana_dias"] as const),
    cadenaLibro(e),
  ]);
  if (!rubros.length) return <p className="mx-auto max-w-7xl px-4 py-10">No hay emergencia «{e}». Crear la de la demo: <code>db/escena_r08.sh</code></p>;

  const suma = (k: keyof (typeof rubros)[number]) => rubros.reduce((a, r) => a + Number(r[k]), 0);
  const hoy = new Date().toISOString().slice(0, 10);
  const proy = Object.fromEntries(rubros.map((r) => [r.rubro, proyectar(r.rubro, Number(r.disponible),
    asign.filter((a) => a.rubro === r.rubro).map((a) => ({ monto: Number(a.monto), fecha: a.fecha })), hoy, p.proyeccion_ventana_dias)]));
  const verif = verificarHuellas(cadena.huellas, publicadas);
  const ahora = Date.now();

  return (
    <>
      <Encabezado antetitulo={`Transparencia · lectura pública sin datos personales · ${e}`} titulo="¿En qué va la plata de la emergencia?"
        bajada="Cada cifra sale del libro append-only. Lo que el sistema bloqueó también se publica.">
        <div className="flex flex-wrap items-center gap-3">
          <form className="flex items-center gap-2">
            <label htmlFor="e" className="text-sm text-white/85">Emergencia</label>
            <select id="e" name="e" defaultValue={e} className="rounded-lg bg-white/15 px-2 py-1.5 text-sm text-white">
              {emergencias.map((x) => <option key={x.id} value={x.id} className="text-black">{x.id}</option>)}
            </select>
            <button className="rounded-lg bg-white px-3 py-1.5 text-sm text-[#0468B1]">Ver</button>
          </form>
          <a href={`/transparencia/csv?e=${encodeURIComponent(e)}`} className="rounded-lg border border-white/50 px-3 py-1.5 text-sm hover:bg-white/10" download>
            Descargar CSV (sin datos personales)
          </a>
          <Refresco segundos={REFRESCO_S} />
        </div>
      </Encabezado>

      <div className="mx-auto max-w-7xl space-y-8 px-4 py-6 sm:px-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Kpi etiqueta="Total vigente" valor={mill(rubros[0].total_vigente)} />
          <Kpi etiqueta="Asignado" valor={mill(suma("comprometido"))} />
          <Kpi etiqueta="Ejecutado (con recibido)" valor={mill(suma("causado"))} nota={`Pagado ${mill(suma("pagado"))}`} />
          <Kpi etiqueta="Saldo" valor={mill(suma("disponible"))} tono="bien" />
          <Kpi etiqueta="Alertas activas · bloqueos" valor={`${alertas.length} · ${bloqueos.length}`} tono={alertas.length || bloqueos.length ? "mal" : "neutro"} />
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
                  <div className={`h-full rounded-full ${r.estado === "ABIERTO" ? "bg-emerald-600" : r.estado === "ALERTA" ? "bg-yellow-400" : r.estado === "CRITICO" ? "bg-orange-500" : "bg-red-600"}`}
                    style={{ width: `${Math.min(100, r.uso_pct)}%` }} />
                </div>
                <dl className="grid grid-cols-2 gap-y-0.5 text-sm tabular-nums">
                  <dt className="text-muted-foreground">Tope</dt><dd className="text-right">{mill(r.tope)}</dd>
                  <dt className="text-muted-foreground">Asignado</dt><dd className="text-right">{mill(r.comprometido)} · {r.uso_pct} %</dd>
                  <dt className="text-muted-foreground">Ejecutado</dt><dd className="text-right">{mill(r.causado)}</dd>
                  <dt className="text-muted-foreground">Saldo</dt><dd className="text-right font-medium">{mill(r.disponible)}</dd>
                </dl>
                <p className="text-xs text-muted-foreground">{proy[r.rubro].texto}</p>
              </Card>
            ))}
          </div>
        </Seccion>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Seccion id="bloqueos" titulo="Operaciones bloqueadas antes del giro">
            {bloqueos.length ? (
              <ul className="space-y-2">
                {bloqueos.map((b, i) => (
                  <li key={i} className="rounded-lg border-l-4 border-red-700 bg-red-50 p-3 text-sm text-red-950">
                    <span className="font-medium">{b.ts.slice(0, 16)} · {b.intentado} {b.rubro !== "GLOBAL" ? `en ${b.rubro}` : ""} {Number(b.monto) ? `por ${cop(b.monto)}` : ""}</span>
                    <span className="ml-2 font-mono text-xs">{b.regla}</span>
                    <div>{b.motivo}</div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-muted-foreground">Ningún bloqueo todavía.</p>}
          </Seccion>
          <Seccion id="alertas" titulo="Alertas activas">
            {alertas.length ? (
              <ul className="space-y-2">
                {alertas.map((a, i) => (
                  <li key={i} className="rounded-lg border p-3 text-sm">
                    <Sello estado={a.nivel} /> <span className="ml-1 font-medium">{a.regla} · {REGLAS[a.regla] ?? a.regla}</span>
                    <div className="mt-1 text-muted-foreground">{a.detalle}</div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-muted-foreground">Sin alertas abiertas.</p>}
          </Seccion>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Tarjeta titulo="Línea de tiempo: cambios presupuestales">
            <ol className="space-y-2 text-sm">
              {linea.map((l, i) => (
                <li key={i}><span className="text-muted-foreground tabular-nums">{l.ts.slice(0, 16)}</span> · <Sello estado={l.tipo} />
                  {Number(l.monto) ? <strong className="ml-1 tabular-nums">{cop(l.monto)}</strong> : null}<div>{l.motivo}</div></li>
              ))}
            </ol>
          </Tarjeta>
          <Tarjeta titulo="Donaciones (solo las conciliadas suman al total)">
            {donaciones.length ? (
              <Table>
                <TableHeader><TableRow><TableHead>Donante</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">COP</TableHead><TableHead>Destino</TableHead></TableRow></TableHeader>
                <TableBody>{donaciones.map((d, i) => (
                  <TableRow key={i}><TableCell className="whitespace-normal">{d.donante}</TableCell><TableCell><Sello estado={d.estado} /></TableCell>
                    <TableCell className="text-right tabular-nums">{cop(d.monto_cop)}</TableCell><TableCell>{d.destino_rubro || "—"}</TableCell></TableRow>
                ))}</TableBody>
              </Table>
            ) : <p className="text-muted-foreground">Sin donaciones registradas.</p>}
          </Tarjeta>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Tarjeta titulo="Excepciones aprobadas (siempre con dos firmas)">
            {excepciones.length ? excepciones.map((x, i) => (
              <p key={i} className="text-sm"><Sello estado={x.tipo} /> <span className="text-muted-foreground">{x.ts.slice(0, 16)} · {x.firmas} firmas</span><br />{x.motivo}</p>
            )) : <p className="text-muted-foreground">Ninguna excepción.</p>}
          </Tarjeta>
          <Tarjeta titulo="Hallazgos ciudadanos confirmados">
            <p className="text-xs text-muted-foreground">Solo se publican hallazgos verificados. Quien reportó no se publica. El señalado tiene derecho de respuesta.</p>
            {hallazgos.length ? hallazgos.map((h) => {
              const r = estadoRespuesta(h.ts.replace(" ", "T") + "Z", !!h.respuesta, ahora, PLAZO_RESPUESTA_H);
              return (
                <div key={h.id} className="rounded-lg border p-3 text-sm">
                  <p className="font-medium">{h.radicado} · {h.rubro}</p><p>{h.descripcion}</p>
                  <p className="mt-1 text-muted-foreground">Respuesta: {r === "RESPONDIO" ? `«${h.respuesta}»` : r === "NO_RESPONDIO" ? "no respondió" : "en plazo para responder"}</p>
                </div>
              );
            }) : <p className="text-muted-foreground">Sin hallazgos confirmados.</p>}
          </Tarjeta>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Tarjeta titulo="Sincronización con SECOP (última corrida)">
            {sync.length ? (
              <ul className="flex flex-wrap gap-2 text-sm">{sync.map((s) => <li key={s.resultado}><Sello estado={s.resultado} /> <span className="tabular-nums">{s.n}</span></li>)}</ul>
            ) : <p className="text-muted-foreground">Todavía no hay corridas.</p>}
            {sync[0] && <p className="text-xs text-muted-foreground">Corrida del {sync[0].ts.slice(0, 16)} UTC.</p>}
          </Tarjeta>
          <Tarjeta titulo="Huella diaria del libro">
            <p className={`text-sm font-medium ${verif.ok ? "text-emerald-700" : "text-red-700"}`}>{verif.ok ? "Íntegro: " : "Alterado: "}{verif.motivo}</p>
            <ul className="space-y-1 font-mono text-xs">
              {cadena.huellas.slice(-7).reverse().map((h) => <li key={h.dia}>{h.dia} · {h.eventos} eventos · {h.hash.slice(0, 24)}…</li>)}
            </ul>
            <p className="text-xs text-muted-foreground">SHA-256 encadenado sobre {cadena.eventos} eventos. Cualquiera puede recalcularlo con la <Link className="underline" href={`/api/v1/emergencias/${encodeURIComponent(e)}/libro`}>API del libro</Link>.</p>
          </Tarjeta>
        </div>
        <p className="text-xs text-muted-foreground">Fuente: libro de {e} · {uno(sp.e) ? "" : "emergencia más reciente · "}Ley 1581 de 2012: sin datos personales.</p>
      </div>
    </>
  );
}
