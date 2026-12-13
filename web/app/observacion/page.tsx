import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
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
    <main className="mx-auto w-full max-w-7xl px-6 py-8">
      <header className="mb-6">
        <p className="text-sm uppercase tracking-wide text-zinc-500">Observación externa · SECOP II · solo alerta, no bloquea</p>
        <h1 className="text-3xl font-semibold">Contratos de urgencia manifiesta</h1>
        <p className="mt-1 max-w-3xl text-zinc-600 dark:text-zinc-400">
          Índice de contratación directa por urgencia manifiesta y lo que encontraron los agentes de control. Cada alerta
          muestra su regla y su número. Una alerta no prueba irregularidad: es una razón para revisar.
        </p>
      </header>
      <Suspense fallback={<p className="text-zinc-500">Consultando ClickHouse…</p>}>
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
  const [resumen, deptos, cobertura, sev] = await Promise.all([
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
  ]);
  const cob = cobertura[0];
  const severidad = sev[0]?.v ?? 0;
  const link = (cambios: Partial<typeof f>) =>
    "?" + new URLSearchParams(Object.entries({ ...f, ...cambios }).filter(([, v]) => v)).toString();

  return (
    <>
      <section className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-6">
        <Kpi titulo="Contratos indexados" valor={Number(cob.n).toLocaleString("es-CO")} />
        <Kpi titulo="Contratos con alerta" valor={Number(cob.afectados).toLocaleString("es-CO")} />
        {resumen.map((r) => (
          <a key={r.regla} href={link({ vista: "alertas", regla: f.regla === r.regla ? "" : r.regla })}>
            <Kpi
              titulo={`${r.regla} · ${AGENTES[r.regla] ?? r.regla}`}
              valor={Number(r.n).toLocaleString("es-CO")}
              nota={r.regla === "C4" && !c4todas ? `${(Number(r.total) - Number(r.n)).toLocaleString("es-CO")} más de severidad normal fuera de la vista (total ${Number(r.total).toLocaleString("es-CO")})` : undefined}
              activo={f.regla === r.regla}
            />
          </a>
        ))}
      </section>

      <form className="mb-4 flex flex-wrap items-end gap-3 text-sm" method="get">
        <input type="hidden" name="vista" value={f.vista} />
        <input type="hidden" name="regla" value={f.regla} />
        <input type="hidden" name="c4" value={f.c4} />
        <label className="flex flex-col">
          Buscar
          <input name="q" defaultValue={f.q} placeholder="entidad, proveedor, objeto, id" className="w-72 rounded border px-2 py-1" />
        </label>
        <label className="flex flex-col">
          Departamento
          <select name="depto" defaultValue={f.depto} className="rounded border px-2 py-1">
            <option value="">Todos</option>
            {deptos.map((d) => (
              <option key={d.departamento}>{d.departamento}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col">
          Rubro sugerido (UNSPSC)
          <select name="rubro" defaultValue={f.rubro} className="rounded border px-2 py-1">
            <option value="">Todos</option>
            {RUBROS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <button className="rounded bg-zinc-900 px-3 py-1 text-white dark:bg-zinc-100 dark:text-zinc-900">Filtrar</button>
        <nav className="ml-auto flex gap-1">
          <Tab href={link({ vista: "alertas" })} activo={f.vista === "alertas"}>Alertas de afectados</Tab>
          <Tab href={link({ vista: "indice", regla: "" })} activo={f.vista === "indice"}>Índice de contratos</Tab>
        </nav>
      </form>

      {f.vista === "alertas" && (
        <p className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-50">
          {c4todas
            ? "Mostrando todas las alertas C4 (monto atípico), también las de severidad normal. "
            : `C4 (monto atípico) se muestra solo con severidad alta: valor ≥ ${severidad} veces la mediana de su categoría (PARAMETROS §14). `}
          <a className="underline" href={link({ c4: c4todas ? "" : "todas" })}>{c4todas ? "Volver a solo severidad alta" : "Ver todas las C4"}</a>
        </p>
      )}
      {f.vista === "alertas" ? <Alertas f={f} /> : <Indice f={f} />}
      <p className="mt-6 text-xs text-zinc-500">
        Fuente: SECOP II datos abiertos (jbjy-vk9h), justificación «Urgencia manifiesta». Última ingesta {cob.ultima} UTC; la
        fuente se actualiza a diario. Personas naturales sin nombre ni documento (Ley 1581).
      </p>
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
  if (!filas.length) return <p className="text-zinc-500">Sin alertas abiertas con estos filtros.</p>;
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-sm text-zinc-500">{filas.length === 300 ? "Primeras 300" : filas.length} alertas, más recientes primero.</p>
      <table className="w-full text-sm">
        <thead className="border-b text-left text-zinc-500">
          <tr>
            <th className="py-2 pr-3">Regla</th>
            <th className="pr-3">Contrato</th>
            <th className="pr-3">Entidad → proveedor</th>
            <th className="pr-3">Hallazgo (el número)</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r, i) => (
            <tr key={i} className="border-b align-top">
              <td className="py-2 pr-3 whitespace-nowrap">
                <span className="rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-900">{r.regla}</span>
                <div className="mt-1 text-xs text-zinc-500">{AGENTES[r.regla]}</div>
              </td>
              <td className="pr-3 whitespace-nowrap">
                {r.url ? <a className="underline" href={r.url} target="_blank" rel="noreferrer">{r.id_contrato}</a> : r.id_contrato}
                <div className="text-xs text-zinc-500">{r.fecha} · {cop(r.valor_contrato)} · {r.rubro_sugerido}</div>
              </td>
              <td className="pr-3">
                {r.entidad}
                <div className="text-xs text-zinc-500">→ {r.proveedor} · {r.ciudad}, {r.departamento}</div>
              </td>
              <td className="pr-3">
                {r.detalle}
                <div className="text-xs text-zinc-500">valor {r.valor} {r.unidad} · umbral {r.umbral}</div>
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
      <p className="mb-2 text-sm text-zinc-500">{filas.length === 300 ? "Primeros 300" : filas.length} contratos, más recientes primero.</p>
      <table className="w-full text-sm">
        <thead className="border-b text-left text-zinc-500">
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
            <tr key={r.id_contrato} className="border-b align-top">
              <td className="py-2 pr-3 whitespace-nowrap">
                {r.url ? <a className="underline" href={r.url} target="_blank" rel="noreferrer">{r.id_contrato}</a> : r.id_contrato}
                <div className="text-xs text-zinc-500">{r.fecha} · {r.rubro_sugerido}</div>
              </td>
              <td className="pr-3">
                {r.entidad}
                <div className="text-xs text-zinc-500">→ {r.proveedor} · {r.departamento}</div>
              </td>
              <td className="pr-3 text-zinc-700 dark:text-zinc-300">{r.objeto.slice(0, 160)}</td>
              <td className="pr-3 text-right whitespace-nowrap">{cop(r.valor)}</td>
              <td className="pr-3 whitespace-nowrap">
                {r.reglas.map((g) => (
                  <span key={g} title={AGENTES[g]} className="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">{g}</span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Kpi({ titulo, valor, activo, nota }: { titulo: string; valor: string; activo?: boolean; nota?: string }) {
  return (
    <div className={`rounded-lg border p-3 ${activo ? "border-amber-500 bg-amber-50 dark:bg-amber-950" : ""}`}>
      <div className="text-xs text-zinc-500">{titulo}</div>
      <div className="text-2xl font-semibold tabular-nums">{valor}</div>
      {nota && <div className="mt-1 text-xs text-zinc-500">{nota}</div>}
    </div>
  );
}

function Tab({ href, activo, children }: { href: string; activo: boolean; children: React.ReactNode }) {
  return (
    <a href={href} className={`rounded px-3 py-1 ${activo ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "border"}`}>
      {children}
    </a>
  );
}
