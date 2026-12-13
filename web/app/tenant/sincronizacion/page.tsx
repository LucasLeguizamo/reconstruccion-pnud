// Sincronización periódica con las fuentes (PARAMETROS §25): qué contratos de las entidades de la emergencia aparecen
// en SECOP II, SECOP I y la Tienda Virtual del Estado, cuáles concilian con el libro y qué hallazgos dejó cada corrida
// (contrato sin control previo, fuera de rubro, sobrecupo, diferencia de valor, valor atípico, antecedentes del
// proveedor, facturas sin validar). El validador decide cada hallazgo con justificación.
import { Suspense } from "react";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { cop, emergencia, uno, VISIBLES, type SP } from "@/lib/paneles.ts";
import { rolesEn } from "@/lib/permisos.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { DECISIONES_SYNC, QUE_ES, type Resultado } from "@/lib/sincronizacion.ts";
import { SYNC_INTERVALO_HORAS } from "@/lib/sync.ts";
import { estadoProgramador } from "@/lib/programador.ts";
import { Encabezado, Kpi, SinSesion, Sello, Tarjeta, Veredicto, boton, campo, etiqueta } from "@/components/panel";
import { decidirHallazgo, sincronizarYa } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="px-6 py-10 text-muted-foreground">Leyendo las corridas…</p>}><Sincronizacion searchParams={searchParams} /></Suspense>
    </main>
  );
}

const FUENTE: Record<string, string> = {
  SECOP_II: "SECOP II", SECOP_I: "SECOP I", TVEC: "Tienda Virtual del Estado",
  SECOP_II_DATOS_ABIERTOS: "SECOP II", SECOP_I_DATOS_ABIERTOS: "SECOP I", TVEC_DATOS_ABIERTOS: "Tienda Virtual del Estado", LIBRO: "libro de la plataforma",
};

type Corrida = { ts: string; origen: string; usuario: string; detalle: string };
type Hallazgo = { id: string; regla: string; estado: string; detalle: string; evidencia: string; ts: string; resuelta_por: string };
type Ev = { id_contrato?: string; fuente?: string; url?: string; entidad?: string; proveedor?: string; valor_contrato?: number;
  decision?: { decision: keyof typeof DECISIONES_SYNC; usuario: string; justificacion: string; ts: string } };

const leerJson = <T,>(s: string): T => { try { return JSON.parse(s) as T; } catch { return {} as T; } };
const hora = (ts: string) => ts.slice(0, 16).replace("T", " ");
const sumarHoras = (ts: string, h: number) => new Date(Date.parse(`${ts.replace(" ", "T")}Z`) + h * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

async function Sincronizacion({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const ver = uno(sp.ver) === "todos" ? "todos" : "abiertos";
  const [u, emergencias, corridas, hallazgos, verificados] = await Promise.all([
    usuarioActual(),
    q<{ id: string; nombre: string }>(`SELECT id, nombre FROM emergencias FINAL WHERE id != 'observacion' AND ${VISIBLES} ORDER BY ts DESC LIMIT 40`),
    q<Corrida>(`SELECT toString(ts) AS ts, toString(origen) AS origen, usuario, detalle FROM sincronizaciones
      WHERE emergencia_id = {e:String} AND resultado = 'CORRIDA' ORDER BY ts DESC LIMIT 8`, { e }),
    q<Hallazgo>(`SELECT id, regla, toString(estado) AS estado, detalle, evidencia, toString(ts) AS ts, resuelta_por FROM alertas FINAL
      WHERE emergencia_id = {e:String} AND startsWith(regla, 'SYNC_') ORDER BY estado = 'ABIERTA' DESC, ts DESC LIMIT 200`, { e }),
    q<{ id_contrato: string; asignacion_id: string; ts: string; entidad: string; proveedor: string; valor: string; url: string }>(
      `SELECT s.id_contrato AS id_contrato, s.asig AS asignacion_id, toString(s.ultimo) AS ts, c.entidad AS entidad, c.proveedor AS proveedor,
              c.valor AS valor, c.url AS url
       FROM (SELECT id_contrato, argMax(resultado, ts) AS r, argMax(asignacion_id, ts) AS asig, max(ts) AS ultimo FROM sincronizaciones
             WHERE emergencia_id = {e:String} AND resultado IN ('OK', 'NO_REGISTRADO', 'FUERA_DE_RUBRO', 'RUBRO_MAL_ASIGNADO', 'SOBRECUPO', 'DIFERENCIA_VALOR')
             GROUP BY id_contrato HAVING r = 'OK') AS s
       LEFT JOIN (SELECT id_contrato, entidad, proveedor, valor, url FROM contratos_observados FINAL) AS c ON c.id_contrato = s.id_contrato
       ORDER BY s.ultimo DESC LIMIT 50`, { e }),
  ]);
  const roles = u ? rolesEn(u.roles, e) : [];
  const puedeSync = roles.includes("SUPERVISOR"), puedeDecidir = roles.includes("COORDINADOR");
  const ultima = corridas[0], det = leerJson<{ fuentes?: Record<string, number | string>; municipios?: string[]; desde?: string; evaluados?: number; leidos?: number }>(ultima?.detalle ?? "{}");
  const abiertos = hallazgos.filter((h) => h.estado === "ABIERTA");
  const lista = ver === "todos" ? hallazgos : abiertos;
  const porRegla = new Map<string, number>();
  for (const h of abiertos) porRegla.set(h.regla, (porRegla.get(h.regla) ?? 0) + 1);
  const prog = estadoProgramador();
  const volver = `/tenant/sincronizacion?e=${encodeURIComponent(e)}`;

  return (
    <>
      <Encabezado antetitulo={`Sincronización · ${e}`} titulo="Sincronización con SECOP"
        bajada={`Cada ${SYNC_INTERVALO_HORAS} h la plataforma lee los contratos nuevos de las entidades de la emergencia en SECOP II, SECOP I y la Tienda Virtual del Estado, los cruza con el libro y alerta lo que no pasó por el control previo. Nunca mueve plata: alerta, deja al proveedor en revisión y el validador decide.`}>
        <form className="flex flex-wrap items-end gap-2">
          <label className={etiqueta}>Emergencia<select name="e" defaultValue={e} className={`${campo} min-w-72`}>
            {emergencias.map((x) => <option key={x.id} value={x.id}>{x.nombre} · {x.id}</option>)}</select></label>
          <button className={boton}>Ver</button>
        </form>
      </Encabezado>

      <div className="space-y-6 px-4 py-6 sm:px-6">
        <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi etiqueta="Última corrida" valor={ultima ? hora(ultima.ts) : "—"} nota={ultima ? `${ultima.origen === "CRON" ? "automática" : `manual · ${ultima.usuario}`} · UTC` : "todavía no corrió"} />
          <Kpi etiqueta="Próxima" valor={ultima ? sumarHoras(ultima.ts, SYNC_INTERVALO_HORAS) : "en minutos"}
            nota={prog ? `programador activo${prog.ultima ? ` · revisó ${hora(prog.ultima)}` : ""}` : "la dispara el cron externo (POST /api/sync)"} />
          <Kpi etiqueta="Contratos verificados" valor={String(verificados.length)} tono={verificados.length ? "bien" : "neutro"} nota="conciliados con el libro" />
          <Kpi etiqueta="Hallazgos abiertos" valor={String(abiertos.length)} tono={abiertos.length ? "mal" : "bien"} nota="esperan decisión del validador" />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Tarjeta titulo="Qué se leyó en la última corrida">
            {ultima ? (
              <>
                <ul className="grid gap-2 sm:grid-cols-3">
                  {["SECOP_II", "SECOP_I", "TVEC"].map((k) => {
                    const v = det.fuentes?.[k];
                    const caida = typeof v === "string";
                    return (
                      <li key={k} className={`rounded-xl border p-3 ${caida ? "border-destructive/40 bg-destructive/5" : ""}`}>
                        <p className="text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground">{FUENTE[k]}</p>
                        <p className="mt-1 text-lg font-extrabold tabular-nums">{caida ? "sin respuesta" : `${v ?? 0} registros`}</p>
                        {caida && <p className="text-xs text-destructive">{String(v).replace(/^error: /, "")}</p>}
                      </li>
                    );
                  })}
                </ul>
                <p className="text-sm text-muted-foreground">
                  Contratos firmados desde la declaratoria y actualizados desde {det.desde ? hora(det.desde) : "—"} (UTC).{" "}
                  {det.evaluados ?? 0} contratos nuevos o con cambios evaluados contra el libro.
                  {det.municipios?.length ? ` Municipios afectados: ${det.municipios.join(", ")}.` : ""}
                </p>
              </>
            ) : <p className="text-sm text-muted-foreground">Esta emergencia todavía no tiene corridas.</p>}
            {puedeSync ? (
              <form action={sincronizarYa}><input type="hidden" name="e" value={e} /><button className={boton}>Sincronizar ahora</button></form>
            ) : <SinSesion rol="SUPERVISOR" volver={volver} />}
          </Tarjeta>

          <Tarjeta titulo="Qué revisa cada corrida">
            <ul className="space-y-2 text-sm">
              {(Object.keys(QUE_ES) as Resultado[]).map((r) => (
                <li key={r} className="flex flex-wrap items-baseline gap-2">
                  <Sello estado={r} />
                  <span className="text-muted-foreground">{QUE_ES[r]}</span>
                  {!!porRegla.get(`SYNC_${r}`) && <span className="font-bold tabular-nums">{porRegla.get(`SYNC_${r}`)} abierto(s)</span>}
                </li>
              ))}
            </ul>
          </Tarjeta>
        </div>

        <Tarjeta titulo={ver === "todos" ? "Todos los hallazgos" : "Hallazgos abiertos"}>
          <nav className="flex gap-2 text-sm">
            <a href={`${volver}&ver=abiertos`} className={`rounded-md px-3 py-1.5 font-bold ${ver === "abiertos" ? "bg-primary text-primary-foreground" : "border text-muted-foreground"}`}>Abiertos ({abiertos.length})</a>
            <a href={`${volver}&ver=todos`} className={`rounded-md px-3 py-1.5 font-bold ${ver === "todos" ? "bg-primary text-primary-foreground" : "border text-muted-foreground"}`}>Todos ({hallazgos.length})</a>
          </nav>
          {!lista.length && <p className="text-sm text-muted-foreground">{ver === "todos" ? "Sin hallazgos." : "Sin hallazgos abiertos."}</p>}
          <ul className="space-y-3">
            {lista.map((h) => {
              const ev = leerJson<Ev>(h.evidencia);
              const r = h.regla.replace("SYNC_", "") as Resultado;
              const d = ev.decision;
              return (
                <li key={h.id} className="rounded-xl border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Sello estado={r} />
                    <Sello estado={d?.decision === "ESCALAR" ? "ESCALADA" : h.estado} />
                    <span className="text-xs text-muted-foreground tabular-nums">{hora(h.ts)} UTC</span>
                    {ev.fuente && <span className="text-xs text-muted-foreground">· {FUENTE[ev.fuente] ?? ev.fuente}</span>}
                  </div>
                  <p className="mt-2 text-sm font-medium">{h.detalle.split(" · Decisión de ")[0]}</p>
                  <p className="text-xs text-muted-foreground">{QUE_ES[r]}</p>
                  {(ev.entidad || ev.proveedor) && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {ev.entidad && <>Entidad: <span className="text-foreground">{ev.entidad}</span></>}
                      {ev.proveedor && <> · Proveedor: <span className="text-foreground">{ev.proveedor}</span></>}
                      {!!ev.valor_contrato && <> · Valor: <span className="text-foreground tabular-nums">{cop(ev.valor_contrato)}</span></>}
                    </p>
                  )}
                  {ev.url && <a href={ev.url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-bold text-primary underline-offset-4 hover:underline">
                    {ev.fuente?.startsWith("TVEC") ? "Ver la orden en la Tienda Virtual" : "Ver en SECOP"} ↗</a>}
                  {d && <p className="mt-2 rounded-lg bg-secondary p-2 text-xs"><strong>{d.usuario}</strong> decidió {DECISIONES_SYNC[d.decision]} ({hora(d.ts)} UTC): {d.justificacion}</p>}
                  {h.estado === "ABIERTA" && (puedeDecidir ? (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-sm font-bold text-primary">Decidir</summary>
                      <form action={decidirHallazgo} className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,14rem)_1fr_auto] sm:items-end">
                        <input type="hidden" name="e" value={e} /><input type="hidden" name="alerta" value={h.id} />
                        <label className={etiqueta}>Decisión<select name="decision" className={campo} defaultValue="">
                          <option value="" disabled>Elegí…</option>
                          {Object.entries(DECISIONES_SYNC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                        <label className={etiqueta}>Justificación<input name="justificacion" required minLength={15} className={campo} placeholder="Qué revisaste y por qué decides así" /></label>
                        <button className={boton}>Registrar</button>
                      </form>
                    </details>
                  ) : <p className="mt-2 text-xs text-muted-foreground">Decide un validador (rol COORDINADOR).</p>)}
                </li>
              );
            })}
          </ul>
        </Tarjeta>

        <div className="grid gap-6 lg:grid-cols-2">
          <Tarjeta titulo="Contratos verificados contra SECOP">
            {verificados.length ? (
              <ul className="space-y-2 text-sm">
                {verificados.map((v) => (
                  <li key={v.id_contrato} className="flex flex-wrap items-baseline gap-2">
                    <Sello estado="OK" />
                    <span className="font-mono text-xs">{v.id_contrato}</span>
                    <span className="text-muted-foreground">{v.proveedor || "—"} · {cop(v.valor || 0)} · asignación {v.asignacion_id} · verificado {hora(v.ts)} UTC</span>
                    {v.url && <a href={v.url} target="_blank" rel="noreferrer" className="text-xs font-bold text-primary">SECOP ↗</a>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Ningún contrato de SECOP coincide todavía con una asignación del libro (se cruzan por número de contrato SECOP y NIT).</p>}
          </Tarjeta>

          <Tarjeta titulo="Corridas recientes">
            {corridas.length ? (
              <ul className="space-y-2 text-sm">
                {corridas.map((c) => {
                  const x = leerJson<Record<string, unknown>>(c.detalle);
                  const hall = (Object.keys(QUE_ES) as Resultado[]).filter((r) => r !== "OK" && Number(x[r])).map((r) => `${r} ${x[r]}`);
                  return (
                    <li key={c.ts} className="border-b pb-2 last:border-0">
                      <span className="tabular-nums text-muted-foreground">{hora(c.ts)}</span> · {c.origen === "CRON" ? "automática" : `manual (${c.usuario})`} ·{" "}
                      {Number(x.evaluados ?? 0)} evaluados · {Number(x.OK ?? 0)} verificados{hall.length ? ` · ${hall.join(", ")}` : ""}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Sin corridas.</p>}
          </Tarjeta>
        </div>
      </div>
    </>
  );
}
