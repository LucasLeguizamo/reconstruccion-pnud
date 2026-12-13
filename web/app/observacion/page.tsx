import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import { Siren } from "lucide-react";
import { q } from "@/lib/ch.ts";

export const metadata = metadatosPagina("/observacion");

// Agentes de control de observación (db/agentes, docs/AGENTES_CONTROL.md). Etiquetas, no umbrales:
// los números de cada regla salen de `parametros` y vienen en cada alerta (valor / umbral / detalle).
const AGENTES: Record<string, string> = {
  C1: "Fraccionamiento",
  C2: "Concentración",
  C3: "Posible duplicado",
  C4: "Monto atípico",
  C5: "Ejecución sobre lo contratado",
};
const RUBROS = ["AGUA", "ALB", "SAL", "ALI", "LOG", "OTRO"];

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const cop = (n: number | string) => "$" + Math.round(Number(n)).toLocaleString("es-CO");
const billones = (n: number | string | undefined) => {
  const v = Number(n ?? 0);
  return v >= 1e12 ? `$${(v / 1e12).toLocaleString("es-CO", { maximumFractionDigits: 1 })} billones` : `$${Math.round(v / 1e6).toLocaleString("es-CO")} M`;
};
const NOMBRE_RUBRO: Record<string, string> = { AGUA: "Agua", ALB: "Albergue", SAL: "Salud", ALI: "Alimentación", LOG: "Logística", OTRO: "Otro" };

// Severidad de C4 (PARAMETROS §14): por defecto solo las altas (valor >= oc_monto_severidad_alta veces la mediana).
// Las demás C4 siguen existiendo y se cuentan aparte; con ?c4=todas se muestran. Las otras reglas no se filtran.
const SEVERIDAD = `SELECT toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = 'observacion', a_fecha = now64(3)) WHERE clave = 'oc_monto_severidad_alta'`;
const VISIBLE = `(regla != 'C4' OR {c4todas:UInt8} = 1 OR valor >= (${SEVERIDAD}))`;

// Ley 1581 (ADR 0024): la persona natural efectiva (v_contratos_std) no se nombra ni se puede buscar por nombre.
const PROVEEDOR = `if(c.id_contrato IN (SELECT id_contrato FROM v_contratos_std WHERE persona_natural_efectiva = 1), 'Persona natural', c.proveedor)`;

const FILTRO = `
  ({q:String} = '' OR positionCaseInsensitiveUTF8(concat(c.entidad, ' ', ${PROVEEDOR}, ' ', c.objeto, ' ', c.id_contrato), {q:String}) > 0)
  AND ({depto:String} = '' OR c.departamento = {depto:String})
  AND ({rubro:String} = '' OR c.rubro_sugerido = {rubro:String})`;

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-6 py-10 text-muted-foreground">Consultando los contratos de SECOP II…</p>}>
        <Contenido searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Contenido({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const f = {
    vista: one(sp.vista) === "indice" ? "indice" : "alertas",
    q: one(sp.q),
    depto: one(sp.depto),
    rubro: one(sp.rubro),
    regla: one(sp.regla),
    c4: one(sp.c4) === "todas" ? "todas" : "",
  };
  const c4todas = f.c4 === "todas";
  const [resumen, deptos, cobertura, sev, totales, topDeptos] = await Promise.all([
    q<{ regla: string; n: string; contratos: string; total: string }>(
      `SELECT regla, countIf(${VISIBLE}) AS n, uniqExact(entidad_id) AS contratos, count() AS total FROM alertas FINAL
       WHERE emergencia_id = 'observacion' AND estado = 'ABIERTA' GROUP BY regla ORDER BY regla`,
      { c4todas: c4todas ? 1 : 0 },
    ),
    q<{ departamento: string }>(`SELECT DISTINCT departamento FROM contratos_observados FINAL ORDER BY departamento`),
    q<{ n: string; afectados: string; ultima: string }>(
      `SELECT (SELECT count() FROM contratos_observados FINAL) AS n,
              (SELECT uniqExact(entidad_id) FROM alertas FINAL WHERE emergencia_id = 'observacion' AND estado = 'ABIERTA') AS afectados,
              (SELECT toString(max(ingestado_ts)) FROM contratos_observados) AS ultima`,
    ),
    q<{ v: number }>(SEVERIDAD),
    q<{ monto: string; entidades: string; proveedores: string; desde: string }>(
      `SELECT toString(sum(valor)) AS monto, toString(uniqExact(nit_entidad)) AS entidades, toString(uniqExact(proveedor_id)) AS proveedores,
              toString(toYear(min(fecha_firma))) AS desde FROM v_contratos`,
    ),
    q<{ departamento: string; n: string; monto: string }>(
      `SELECT departamento, toString(count()) AS n, toString(sum(valor)) AS monto FROM v_contratos
       GROUP BY departamento ORDER BY sum(valor) DESC LIMIT 6`,
    ),
  ]);
  const cob = cobertura[0];
  const severidad = sev[0]?.v ?? 0;
  const tot = totales[0];
  const maxDepto = Math.max(1, ...topDeptos.map((d) => Number(d.monto)));
  const link = (cambios: Partial<typeof f>) =>
    "?" + new URLSearchParams(Object.entries({ ...f, ...cambios }).filter(([, v]) => v)).toString();

  return (
    <>
      <section className="border-t-4 border-accent bg-ink text-ink-foreground">
        <div className="mx-auto max-w-7xl px-6 pt-8 pb-8">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-accent">
            <Siren className="h-3.5 w-3.5" /> SECOP II · solo alerta, no bloquea
          </p>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">Contratos de urgencia manifiesta</h1>
              <p className="mt-2 text-white/80">
                Cada contrato firmado por urgencia manifiesta en SECOP II desde {tot?.desde}, revisado por los agentes de control.
                Cada alerta trae su regla y su número: es una razón para revisar, no una prueba de irregularidad.
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-x-10 gap-y-4 tabular-nums sm:grid-cols-4">
              <div><dt className="text-sm text-white/70">Contratos</dt><dd className="text-3xl font-extrabold">{Number(cob.n).toLocaleString("es-CO")}</dd></div>
              <div><dt className="text-sm text-white/70">Valor contratado</dt><dd className="text-3xl font-extrabold">{billones(tot?.monto)}</dd></div>
              <div><dt className="text-sm text-white/70">Entidades</dt><dd className="text-3xl font-extrabold">{Number(tot?.entidades ?? 0).toLocaleString("es-CO")}</dd></div>
              <div><dt className="text-sm text-white/70">Con alerta</dt><dd className="text-3xl font-extrabold text-accent">{Number(cob.afectados).toLocaleString("es-CO")}</dd></div>
            </dl>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <section className="rounded-[1.5rem] border bg-card p-5 shadow-xs">
            <h2 className="text-lg font-extrabold">Qué encontraron los agentes de control</h2>
            <p className="text-sm text-muted-foreground">Toca una regla para ver solo sus alertas.</p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {resumen.map((r) => {
                const on = f.regla === r.regla;
                return (
                  <a key={r.regla} href={link({ vista: "alertas", regla: on ? "" : r.regla })}
                    className={`rounded-2xl border p-3 transition hover:-translate-y-0.5 hover:border-primary hover:shadow-md ${on ? "border-primary bg-primary text-primary-foreground" : "bg-background"}`}>
                    <span className={`font-mono text-[11px] font-bold ${on ? "text-accent" : "text-primary"}`}>{r.regla}</span>
                    <span className="block text-xs leading-tight font-semibold">{AGENTES[r.regla] ?? r.regla}</span>
                    <span className="mt-2 block font-display text-2xl font-extrabold tabular-nums">{Number(r.n).toLocaleString("es-CO")}</span>
                    {r.regla === "C4" && !c4todas && (
                      <span className={`block text-[11px] leading-tight ${on ? "text-white/75" : "text-muted-foreground"}`}>
                        +{(Number(r.total) - Number(r.n)).toLocaleString("es-CO")} de severidad normal
                      </span>
                    )}
                  </a>
                );
              })}
            </div>
          </section>
          <section className="rounded-[1.5rem] border bg-card p-5 shadow-xs">
            <h2 className="text-lg font-extrabold">Dónde se contrató más</h2>
            <p className="text-sm text-muted-foreground">Departamentos con mayor valor por urgencia manifiesta.</p>
            <ul className="mt-4 space-y-2.5">
              {topDeptos.map((d) => (
                <li key={d.departamento}>
                  <a href={link({ depto: f.depto === d.departamento ? "" : d.departamento })} className="group block">
                    <span className="flex items-baseline justify-between gap-2 text-sm">
                      <span className={`font-semibold group-hover:text-primary ${f.depto === d.departamento ? "text-primary" : ""}`}>{d.departamento}</span>
                      <span className="tabular-nums text-muted-foreground">{billones(d.monto)} · {Number(d.n).toLocaleString("es-CO")}</span>
                    </span>
                    <span className="mt-1 block h-2 overflow-hidden rounded-full bg-secondary">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(3, (Number(d.monto) / maxDepto) * 100)}%` }} />
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="rounded-[1.5rem] border bg-card p-5 shadow-xs">
          <form className="flex flex-wrap items-end gap-3 text-sm" method="get">
            <input type="hidden" name="vista" value={f.vista} />
            <input type="hidden" name="regla" value={f.regla} />
            <input type="hidden" name="c4" value={f.c4} />
            <label className="flex flex-col gap-1 font-semibold">
              Buscar
              <input name="q" defaultValue={f.q} placeholder="Entidad, proveedor, objeto o id" className="h-10 w-72 max-w-full rounded-full border bg-background px-4 font-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" />
            </label>
            <label className="flex flex-col gap-1 font-semibold">
              Departamento
              <select name="depto" defaultValue={f.depto} className="h-10 rounded-full border bg-background px-3 font-normal">
                <option value="">Todos</option>
                {deptos.map((d) => <option key={d.departamento}>{d.departamento}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-semibold">
              Rubro sugerido
              <select name="rubro" defaultValue={f.rubro} className="h-10 rounded-full border bg-background px-3 font-normal">
                <option value="">Todos</option>
                {RUBROS.map((r) => <option key={r} value={r}>{NOMBRE_RUBRO[r] ?? r}</option>)}
              </select>
            </label>
            <button className="h-10 rounded-full bg-primary px-5 font-bold text-primary-foreground hover:brightness-110">Filtrar</button>
            <nav className="ml-auto flex gap-1 rounded-full bg-secondary p-1">
              <Tab href={link({ vista: "alertas" })} activo={f.vista === "alertas"}>Alertas</Tab>
              <Tab href={link({ vista: "indice", regla: "" })} activo={f.vista === "indice"}>Todos los contratos</Tab>
            </nav>
          </form>

          {f.vista === "alertas" && (
            <p className="mt-4 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              {c4todas
                ? "Mostrando todas las alertas C4 (monto atípico), también las de severidad normal. "
                : `C4 (monto atípico) se muestra solo con severidad alta: valor ≥ ${severidad} veces la mediana de su categoría (PARAMETROS §14). `}
              <a className="font-semibold text-primary underline" href={link({ c4: c4todas ? "" : "todas" })}>{c4todas ? "Volver a solo severidad alta" : "Ver todas las C4"}</a>
            </p>
          )}
          <div className="mt-4">{f.vista === "alertas" ? <Alertas f={f} /> : <Indice f={f} />}</div>
        </section>

        <p className="text-xs text-muted-foreground">
          Fuente: SECOP II datos abiertos (jbjy-vk9h), justificación «Urgencia manifiesta». Última ingesta {cob.ultima} UTC; la
          fuente se actualiza a diario. Personas naturales sin nombre ni documento (Ley 1581).
        </p>
      </div>
    </>
  );
}

type Fil = { q: string; depto: string; rubro: string; regla: string; c4: string };

async function Alertas({ f }: { f: Fil }) {
  const filas = await q<{
    regla: string; valor: string; umbral: string; unidad: string; detalle: string;
    id_contrato: string; entidad: string; proveedor: string; departamento: string; ciudad: string;
    rubro_sugerido: string; valor_contrato: string; url: string; fecha: string;
  }>(
    `SELECT a.regla AS regla, toString(a.valor) AS valor, toString(a.umbral) AS umbral, a.unidad AS unidad, a.detalle AS detalle,
            c.id_contrato AS id_contrato, c.entidad AS entidad, ${PROVEEDOR} AS proveedor, c.departamento AS departamento,
            c.ciudad AS ciudad, c.rubro_sugerido AS rubro_sugerido, c.valor AS valor_contrato, c.url AS url,
            toString(toDate(c.fecha_firma)) AS fecha
     FROM (SELECT * FROM alertas FINAL WHERE emergencia_id = 'observacion' AND estado = 'ABIERTA'
           AND ({regla:String} = '' OR regla = {regla:String}) AND ${VISIBLE}) AS a
     INNER JOIN v_contratos AS c ON c.id_contrato = a.entidad_id
     WHERE ${FILTRO}
     ORDER BY c.fecha_firma DESC, a.regla
     LIMIT 300`,
    { ...f, c4todas: f.c4 === "todas" ? 1 : 0 },
  );
  if (!filas.length) return <p className="text-muted-foreground">Sin alertas abiertas con estos filtros.</p>;
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-sm text-muted-foreground">{filas.length === 300 ? "Primeras 300" : filas.length} alertas, más recientes primero.</p>
      <table className="w-full min-w-[760px] text-sm">
        <thead className="border-b text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-2 pr-3">Regla</th>
            <th className="pr-3">Contrato</th>
            <th className="pr-3">Entidad → proveedor</th>
            <th className="pr-3">Hallazgo (el número)</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r, i) => (
            <tr key={i} className="border-b align-top last:border-0 hover:bg-secondary/40">
              <td className="py-3 pr-3 whitespace-nowrap">
                <span className="rounded-full bg-warning/20 px-2.5 py-0.5 font-mono text-xs font-bold text-amber-900">{r.regla}</span>
                <div className="mt-1 text-xs text-muted-foreground">{AGENTES[r.regla]}</div>
              </td>
              <td className="pr-3 whitespace-nowrap">
                {r.url ? <a className="font-mono text-xs font-semibold text-primary hover:underline" href={r.url} target="_blank" rel="noreferrer">{r.id_contrato}</a> : r.id_contrato}
                <div className="text-xs text-muted-foreground">{r.fecha} · {cop(r.valor_contrato)} · {r.rubro_sugerido}</div>
              </td>
              <td className="pr-3">
                {r.entidad}
                <div className="text-xs text-muted-foreground">→ {r.proveedor} · {r.ciudad}, {r.departamento}</div>
              </td>
              <td className="pr-3">
                {r.detalle}
                <div className="text-xs text-muted-foreground">valor {r.valor} {r.unidad} · umbral {r.umbral}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Indice({ f }: { f: Fil }) {
  const filas = await q<{
    id_contrato: string; entidad: string; proveedor: string; departamento: string; rubro_sugerido: string;
    objeto: string; valor: string; fecha: string; url: string; reglas: string[];
  }>(
    `SELECT c.id_contrato AS id_contrato, c.entidad AS entidad, ${PROVEEDOR} AS proveedor, c.departamento AS departamento,
            c.rubro_sugerido AS rubro_sugerido, c.objeto AS objeto, c.valor AS valor, toString(toDate(c.fecha_firma)) AS fecha,
            c.url AS url, a.reglas AS reglas
     FROM v_contratos AS c
     LEFT JOIN (SELECT entidad_id, groupArray(regla) AS reglas FROM alertas FINAL
                WHERE emergencia_id = 'observacion' AND estado = 'ABIERTA' GROUP BY entidad_id) AS a ON a.entidad_id = c.id_contrato
     WHERE ${FILTRO}
     ORDER BY c.fecha_firma DESC
     LIMIT 300`,
    f,
  );
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-sm text-muted-foreground">{filas.length === 300 ? "Primeros 300" : filas.length} contratos, más recientes primero.</p>
      <table className="w-full min-w-[760px] text-sm">
        <thead className="border-b text-left text-xs text-muted-foreground">
          <tr>
            <th className="py-2 pr-3">Contrato</th>
            <th className="pr-3">Entidad → proveedor</th>
            <th className="pr-3">Objeto</th>
            <th className="pr-3 text-right">Valor</th>
            <th className="pr-3">Alertas</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r) => (
            <tr key={r.id_contrato} className="border-b align-top last:border-0 hover:bg-secondary/40">
              <td className="py-3 pr-3 whitespace-nowrap">
                {r.url ? <a className="font-mono text-xs font-semibold text-primary hover:underline" href={r.url} target="_blank" rel="noreferrer">{r.id_contrato}</a> : r.id_contrato}
                <div className="text-xs text-muted-foreground">{r.fecha} · {r.rubro_sugerido}</div>
              </td>
              <td className="pr-3">
                {r.entidad}
                <div className="text-xs text-muted-foreground">→ {r.proveedor} · {r.departamento}</div>
              </td>
              <td className="pr-3 text-foreground/80">{r.objeto.slice(0, 160)}</td>
              <td className="pr-3 text-right whitespace-nowrap">{cop(r.valor)}</td>
              <td className="pr-3 whitespace-nowrap">
                {r.reglas.map((g) => (
                  <span key={g} title={AGENTES[g]} className="mr-1 rounded-full bg-warning/20 px-2 py-0.5 font-mono text-xs font-bold text-amber-900">{g}</span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Tab({ href, activo, children }: { href: string; activo: boolean; children: React.ReactNode }) {
  return (
    <a href={href} className={`rounded-full px-4 py-1.5 text-sm font-bold transition ${activo ? "bg-card text-primary shadow-xs" : "text-muted-foreground hover:text-foreground"}`}>
      {children}
    </a>
  );
}
