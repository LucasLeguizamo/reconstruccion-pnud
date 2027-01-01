// Contratos de Bogotá en lenguaje sencillo (ADR 0038, PARAMETROS §28): qué se contrató, para qué, con quién y por cuánto.
// Solo lectura y sin cuenta. Los filtros son un formulario GET: funciona sin JavaScript y cada búsqueda se puede compartir.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { ExternalLink, Search } from "lucide-react";
import { metadatosPagina } from "@/lib/seo";
import { leer } from "@/lib/publico/ch.ts";
import { aQuien, comoSeEligio, enlace, fecha, filtros, legible, LOCALIDADES, nombre, palabras, PERIODOS, plata, TEMAS, type Filtros } from "@/lib/bogota.ts";
import { boton, botonSecundario, campo, Encabezado, etiqueta, Kpi, Seccion } from "@/components/panel";

export const metadata = metadatosPagina("/bogota");
const POR_PAGINA = 20;
const entero = (n: number) => n.toLocaleString("es-CO");
const pct = (parte: number, total: number) => total ? Math.round((parte / total) * 100) : 0;

type Contrato = { id_contrato: string; entidad: string; tipo_de_contrato: string; modalidad: string; objeto: string; firma: string; fin: string | null;
  persona_natural: number; proveedor: string; valor: number; valor_pagado: number; url: string; tema: string; localidad: string };

export default function Page({ searchParams }: PageProps<"/bogota">) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Bogotá · sin cuenta" titulo="¿En qué se gasta la plata de Bogotá?"
        bajada="Los contratos que firman la Alcaldía, las alcaldías locales, los hospitales y las demás entidades del Distrito, explicados sin palabras raras." />
      <Suspense fallback={<p role="status" className="mx-auto max-w-5xl px-4 py-6 text-muted-foreground">Buscando los contratos…</p>}>
        <Contratos searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Contratos({ searchParams }: Pick<PageProps<"/bogota">, "searchParams">) {
  await io();
  const f = filtros(await searchParams);
  const params = { dias: f.dias, tema: f.tema, localidad: f.localidad, palabras: palabras(f.q), n: POR_PAGINA, salto: (f.pagina - 1) * POR_PAGINA };
  const base = `FROM v_contratos_bogota WHERE fecha_firma >= now() - toIntervalDay({dias:UInt32})
    AND ({localidad:String} = '' OR localidad = {localidad:String})
    AND arrayAll(w -> position(lower(replaceRegexpAll(normalizeUTF8NFD(concat(entidad, ' ', proveedor, ' ', objeto)), '\\\\p{Mn}', '')), w) > 0, {palabras:Array(String)})`;
  const porTema = "AND ({tema:String} = '' OR tema = {tema:String})";
  const [temas, [r], lista, [corte]] = await Promise.all([
    leer<{ tema: string; contratos: number; valor: number }>(`SELECT tema, count() AS contratos, sum(valor) AS valor ${base} GROUP BY tema ORDER BY valor DESC`, params),
    leer<{ contratos: number; total: number; personas: number; valor_personas: number; mayor: number }>(
      `SELECT count() AS contratos, sum(valor) AS total, countIf(persona_natural = 1) AS personas, sumIf(valor, persona_natural = 1) AS valor_personas, max(valor) AS mayor ${base} ${porTema}`, params),
    leer<Contrato>(`SELECT id_contrato, entidad, tipo_de_contrato, modalidad, objeto, toString(toDate(fecha_firma)) AS firma, toString(toDate(fecha_fin)) AS fin,
        persona_natural, proveedor, valor, valor_pagado, url, tema, localidad ${base} ${porTema}
      ORDER BY ${f.orden === "valor" ? "valor DESC" : "fecha_firma DESC"}, id_contrato LIMIT {n:UInt32} OFFSET {salto:UInt32}`, params),
    leer<{ hasta: string }>("SELECT toString(toDate(max(fecha_firma))) AS hasta FROM v_contratos_bogota"),
  ]);
  const paginas = Math.ceil(r.contratos / POR_PAGINA);
  const maximo = Math.max(1, ...temas.map((t) => t.valor));
  const periodo = PERIODOS.find(([d]) => Number(d) === f.dias)![1].toLowerCase();
  const filtrado = Boolean(f.q || f.tema || f.localidad);

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-6 [&_h2]:scroll-mt-24">
      <form action="/bogota" className="grid gap-3 rounded-2xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto] lg:items-end">
        <label className={`${etiqueta} sm:col-span-2 lg:col-span-1`}>¿Qué quieres buscar?
          <input name="q" type="search" defaultValue={f.q} maxLength={100} className={campo} placeholder="Ej.: parque, comedor, vías" /></label>
        <label className={etiqueta}>Tu localidad
          <select name="localidad" defaultValue={f.localidad} className={campo}><option value="">Toda Bogotá</option>{LOCALIDADES.map((l) => <option key={l}>{l}</option>)}</select></label>
        <label className={etiqueta}>Fecha de firma
          <select name="dias" defaultValue={f.dias} className={campo}>{PERIODOS.map(([d, t]) => <option key={d} value={d}>{t}</option>)}</select></label>
        {f.tema && <input type="hidden" name="tema" value={f.tema} />}
        {f.orden === "valor" && <input type="hidden" name="orden" value="valor" />}
        <button className={boton}><Search className="size-4" aria-hidden />Buscar</button>
        {f.localidad && <p className="text-sm text-muted-foreground sm:col-span-2 lg:col-span-4">Ves los contratos de la alcaldía local de {f.localidad}. Otras entidades, como Salud o Educación, también gastan en la localidad, pero SECOP no dice en qué barrio.</p>}
      </form>

      <Seccion id="resumen" titulo={`En resumen: ${periodo}${f.localidad ? `, ${f.localidad}` : ""}${f.tema ? `, ${f.tema.toLowerCase()}` : ""}${f.q ? `, «${f.q}»` : ""}`}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Kpi etiqueta="Contratos firmados" valor={entero(r.contratos)} nota={`SECOP tiene contratos firmados hasta el ${fecha(corte.hasta)}`} />
          <Kpi etiqueta="Suman" valor={plata(r.total)} nota={r.mayor > 0 ? `El más grande es de ${plata(r.mayor)}: ${pct(r.mayor, r.total)} % del total` : undefined} />
          <Kpi etiqueta="De los contratos son con personas" valor={`${pct(r.personas, r.contratos)} %`} nota={`Pero reciben el ${pct(r.valor_personas, r.total)} % de la plata`} />
        </div>
        <p className="text-sm text-muted-foreground">Es lo que se acordó pagar, no lo que ya se pagó. Los traslados de plata entre entidades públicas también aparecen como contratos.</p>
      </Seccion>

      <Seccion id="temas" titulo="En qué se gasta" accion={f.tema && <Link href={enlace(f, { tema: "" })} className="py-2 text-sm font-bold text-primary underline underline-offset-4">Ver todos los temas</Link>}>
        <p className="text-sm text-muted-foreground">Toca un tema para ver solo esos contratos.</p>
        <ul className="grid gap-2">
          {temas.map((t) => (
            <li key={t.tema}>
              <Link href={enlace(f, { tema: t.tema })} aria-current={f.tema === t.tema ? "true" : undefined}
                className={`block rounded-xl border p-3 transition hover:border-primary ${f.tema === t.tema ? "border-primary bg-secondary" : "bg-card"}`}>
                <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <span className="font-bold">{t.tema}</span>
                  <span className="text-sm"><strong className="tabular-nums">{plata(t.valor)}</strong> en {entero(t.contratos)} {t.contratos === 1 ? "contrato" : "contratos"}</span>
                </span>
                <span className="mt-2 block h-2 rounded-full bg-muted" aria-hidden><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(1, (t.valor / maximo) * 100)}%` }} /></span>
              </Link>
            </li>
          ))}
        </ul>
      </Seccion>

      <Seccion id="contratos" titulo="Los contratos" accion={
        <nav aria-label="Ordenar contratos" className="flex gap-2">
          {([["recientes", "Más recientes"], ["valor", "Más grandes"]] as const).map(([o, t]) => (
            <Link key={o} href={`${enlace(f, { orden: o })}#contratos`} aria-current={f.orden === o ? "true" : undefined}
              className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm font-bold ${f.orden === o ? "bg-primary text-primary-foreground" : "border bg-card"}`}>{t}</Link>
          ))}
        </nav>}>
        {!lista.length && (
          <p className="rounded-xl border border-dashed bg-card p-4">No encontramos contratos con esa búsqueda.{" "}
            {filtrado || f.pagina > 1 ? <Link href="/bogota" className="font-bold text-primary underline underline-offset-4">Borrar la búsqueda</Link> : "Prueba con más meses."}</p>
        )}
        <ol className="grid gap-3">{lista.map((c) => <li key={c.id_contrato}><Ficha c={c} /></li>)}</ol>
        {paginas > 1 && <Paginas f={f} paginas={paginas} />}
      </Seccion>

      <Seccion id="ayuda" titulo="Para entender mejor">
        <div className="grid gap-2">
          {AYUDA.map(([p, t]) => <details key={p} className="rounded-xl border bg-card p-4"><summary className="cursor-pointer font-bold">{p}</summary><p className="mt-2 leading-7">{t}</p></details>)}
          <details className="rounded-xl border bg-card p-4">
            <summary className="cursor-pointer font-bold">Algo no me cuadra. ¿Qué hago?</summary>
            <p className="mt-2 leading-7">Abre el contrato en SECOP y lee los documentos. Si sigues con dudas, pregunta a la entidad o denuncia en{" "}
              <a href="https://bogota.gov.co/sdqs/" className="font-bold text-primary underline underline-offset-4">Bogotá te escucha</a>, el canal oficial del Distrito. Copia el número del contrato que aparece en la ficha.</p>
          </details>
        </div>
      </Seccion>
    </div>
  );
}

const AYUDA: [string, string][] = [
  ["¿Qué es SECOP?", "Es la página oficial donde las entidades públicas de Colombia están obligadas a publicar sus contratos. De ahí sale todo lo que ves aquí. Si una entidad publica tarde o con errores, aquí también se ve así."],
  ["¿Por qué tantos contratos son con personas?", "Las entidades contratan por meses a profesores, enfermeras, profesionales y personal de apoyo. Cada persona es un contrato. Por ley no mostramos su nombre ni su cédula."],
  ["¿«Sin concurso» quiere decir que hubo corrupción?", "No. Quiere decir que la entidad escogió directamente a quién contratar. La ley lo permite en ciertos casos. Sí es una buena razón para preguntar por qué y a qué precio."],
  ["¿Cuánto es un billón?", "Un millón de millones de pesos: $1.000.000.000.000. Mil millones es $1.000.000.000."],
];

function Ficha({ c }: { c: Contrato }) {
  const e = comoSeEligio(c.modalidad);
  const objeto = legible(c.objeto);
  return (
    <article className="rounded-2xl border bg-card p-4 sm:p-5">
      <p className="text-sm text-muted-foreground">{c.tema}{c.localidad && ` · ${c.localidad}`} · Firmado el {fecha(c.firma)}</p>
      <h3 className="mt-1 text-lg leading-snug font-bold">{nombre(c.entidad)} {c.valor > 0 ? <>acordó pagar <span className="whitespace-nowrap text-primary">{plata(c.valor)}</span></> : "firmó un contrato sin valor publicado"}</h3>
      <dl className="mt-3 grid gap-x-4 gap-y-2 sm:grid-cols-[9rem_1fr]">
        <dt className="text-sm text-muted-foreground">Para qué</dt>
        <dd className="leading-7 break-words">{objeto.length > 260
          ? <details><summary className="cursor-pointer">{objeto.slice(0, objeto.lastIndexOf(" ", 220))}… <span className="font-bold text-primary">Leer todo</span></summary><p className="mt-2 border-l-2 pl-3">{objeto}</p></details>
          : objeto}</dd>
        <dt className="text-sm text-muted-foreground">A quién</dt><dd className="break-words">{aQuien(c)}</dd>
        {c.fin && <><dt className="text-sm text-muted-foreground">Termina</dt><dd>{fecha(c.fin)}</dd></>}
        <dt className="text-sm text-muted-foreground">Cómo se escogió</dt><dd><strong>{e.corto}.</strong> {e.explica}</dd>
        {c.valor_pagado > 0 && <><dt className="text-sm text-muted-foreground">Ya se pagó</dt><dd>{plata(c.valor_pagado)}, según la entidad</dd></>}
      </dl>
      <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {c.url.startsWith("https://") && <a href={c.url} target="_blank" rel="noreferrer" className={botonSecundario}>Ver el contrato en SECOP<ExternalLink className="size-4" aria-hidden /><span className="sr-only">(se abre en otra pestaña)</span></a>}
        <span className="font-mono text-xs text-muted-foreground">{c.id_contrato}</span>
      </p>
    </article>
  );
}

function Paginas({ f, paginas }: { f: Filtros; paginas: number }) {
  const ir = (p: number) => `${enlace(f, { pagina: p })}#contratos`;
  return (
    <nav aria-label="Páginas de contratos" className="flex flex-wrap items-center justify-between gap-3">
      {f.pagina > 1 ? <Link href={ir(f.pagina - 1)} className={botonSecundario}>Anteriores</Link> : <span />}
      <span className="text-sm">Página {entero(f.pagina)} de {entero(paginas)}</span>
      {f.pagina < Math.min(paginas, 500) ? <Link href={ir(f.pagina + 1)} className={botonSecundario}>Siguientes</Link> : <span />}
    </nav>
  );
}
