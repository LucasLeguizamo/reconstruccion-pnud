// Proyectos y contratos de la emergencia para la ciudadanía (ADR 0029, PARAMETROS §25): solo lectura y sin cuenta.
// Se ve qué se contrató, dónde, con quién y por cuánto, y los hallazgos confirmados (sin quién los reportó). Aportar
// evidencia exige cuenta verificada; una PQRS no.
import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { Camera, Eye, MapPin, MessageSquareText, Search } from "lucide-react";
import { q } from "@/lib/ch.ts";
import { objetivos } from "@/lib/ciudadano-objetivos.ts";
import { documentosPN } from "@/lib/publico/datos.ts";
import { ocultarPN } from "@/lib/publico/redaccion.ts";
import { cop, emergencia, mill, uno, VISIBLES, type SP } from "@/lib/paneles.ts";
import { fotoReferencia } from "@/lib/fotos.ts";
import { centroMunicipio } from "@/lib/secop/fuentes.ts";
import { MapaPuntos, type Punto } from "@/components/graficas";
import { Encabezado, Sello, botonSecundario, campo, etiqueta, boton } from "@/components/panel";

export const metadata = metadatosPagina("/proyectos");

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Ciudadanía · sin cuenta" titulo="Proyectos y contratos de la emergencia"
        bajada="Qué se contrató, dónde, con quién y por cuánto. Los hallazgos aparecen solo cuando un validador los confirma." />
      <Suspense fallback={<p className="mx-auto max-w-5xl px-4 py-6 text-muted-foreground">Leyendo los proyectos…</p>}><Lista searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Lista({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const buscar = uno(sp.q).trim().toLowerCase();
  const [emergencias, todos, hallazgos, pn] = await Promise.all([
    q<{ id: string; nombre: string }>(`SELECT id, nombre FROM emergencias FINAL WHERE ${VISIBLES} ORDER BY ts DESC LIMIT 12`),
    objetivos(e),
    q<{ objetivo: string; radicado: string; descripcion: string; ts: string; gravedad: string }>(
      `SELECT objetivo, radicado, descripcion, toString(ts_servidor) AS ts, toString(gravedad) AS gravedad
       FROM reportes_vigentes WHERE emergencia_id = {e:String} AND estado = 'CONFIRMADO' ORDER BY ts_servidor DESC`, { e }),
    documentosPN(),
  ]);
  const detalle = (id: string) => `/proyectos/${encodeURIComponent(id)}?e=${encodeURIComponent(e)}`;
  const lista = buscar ? todos.filter((o) => `${o.nombre} ${o.municipio} ${o.contratista} ${o.rubro}`.toLowerCase().includes(buscar)) : todos;
  const porMpio = new Map<string, { monto: number; n: number; hallazgo: boolean }>();
  for (const o of lista) {
    if (!o.municipio_dane) continue;
    const a = porMpio.get(o.municipio_dane) ?? { monto: 0, n: 0, hallazgo: false };
    porMpio.set(o.municipio_dane, { monto: a.monto + o.monto, n: a.n + 1, hallazgo: a.hallazgo || o.confirmados > 0 });
  }
  const puntos = (await Promise.all([...porMpio].map(async ([cod, v]) => {
    const c = await centroMunicipio(cod);
    return c ? { lat: c.lat, lon: c.lon, etiqueta: c.nombre, detalle: `${mill(v.monto)} · ${v.n} obra(s)`, peso: v.monto, tono: v.hallazgo ? "mal" : "neutro" } satisfies Punto : null;
  }))).filter((p) => p !== null);
  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-6">
      <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className={etiqueta}>Emergencia<select name="e" defaultValue={e} className={campo}>{emergencias.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
        <label className={etiqueta}>Buscar municipio, contratista u obra<input name="q" defaultValue={uno(sp.q)} className={campo} placeholder="Ej.: Majagual" /></label>
        <button className={`${boton} justify-center`}><Search className="size-4" aria-hidden />Buscar</button>
      </form>
      <MapaPuntos puntos={puntos} alto={260} vacio="Ninguno de estos proyectos tiene municipio registrado." />
      <p className="text-sm text-muted-foreground">{lista.length} de {todos.length} proyecto(s) y contrato(s).</p>
      {!lista.length && <p className="text-muted-foreground">No hay proyectos ni contratos con ese criterio.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {lista.map((o) => {
          const hs = hallazgos.filter((h) => h.objetivo === o.id);
          return (
            <article key={o.id} className="group flex flex-col overflow-hidden rounded-[1.35rem] border bg-card shadow-[0_1px_2px_rgba(20,30,70,0.04),0_10px_30px_-18px_rgba(20,30,70,0.18)] transition hover:-translate-y-0.5 hover:shadow-lg">
              <Link href={detalle(o.id)} className="relative block aspect-[16/8] overflow-hidden bg-muted" tabIndex={-1} aria-hidden>
                <img src={fotoReferencia(o.rubro, `${o.nombre} ${o.objeto}`)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                <span className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-950/10 to-transparent" />
                <span className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full bg-white/90 px-2 py-0.5 font-bold text-foreground">{o.tipo === "PROYECTO" ? "Proyecto" : "Contrato"}</span>
                  {hs.length > 0 && <span className="rounded-full bg-destructive px-2 py-0.5 font-bold text-white">{hs.length} hallazgo(s)</span>}
                </span>
                <span className="absolute right-3 bottom-2.5 left-3 flex items-end justify-between gap-2 text-white">
                  <span className="flex items-center gap-1 text-xs font-semibold"><MapPin className="size-3.5" />{o.municipio || "sin municipio"}</span>
                  <span className="font-display text-lg font-extrabold tabular-nums drop-shadow">{mill(o.monto)}</span>
                </span>
              </Link>
              <div className="flex flex-1 flex-col gap-2 p-4">
              <p className="flex flex-wrap items-center gap-2 text-xs"><Sello estado={o.estado} /><span className="text-muted-foreground">Rubro {o.rubro}</span></p>
              <h2 className="text-base leading-snug font-bold"><Link href={detalle(o.id)} className="hover:text-primary">{o.nombre}</Link></h2>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                <dt className="text-muted-foreground">Valor</dt><dd className="font-medium tabular-nums">{cop(o.monto)}</dd>
                <dt className="text-muted-foreground">Contratista</dt><dd>{o.contratista}{o.nit && <span className="text-muted-foreground"> · NIT {o.nit}</span>}</dd>
                <dt className="text-muted-foreground">Dónde</dt><dd className="flex items-center gap-1"><MapPin className="size-3.5 shrink-0" aria-hidden />{o.municipio || o.municipio_dane || "sin municipio"}</dd>                <dt className="text-muted-foreground">Desde</dt><dd>{o.inicio.slice(0, 10)}</dd>
              </dl>
              {hs.length > 0 && (
                <details className="rounded-lg border p-2 text-sm">
                  <summary className="cursor-pointer font-medium">Ver hallazgos confirmados</summary>
                  <ul className="mt-2 space-y-2">
                    {hs.map((h) => <li key={h.radicado}><span className="text-xs text-muted-foreground">{h.radicado} · {h.ts.slice(0, 10)}{h.gravedad === "GRAVE" ? " · grave" : ""}</span><br />{ocultarPN(h.descripcion, pn)}</li>)}
                  </ul>
                </details>
              )}
              <div className="mt-auto grid gap-2 pt-1 sm:grid-cols-2">
                <Link className={`${boton} justify-center sm:col-span-2`} href={detalle(o.id)}><Eye className="size-4" aria-hidden />Ver detalle</Link>
                <Link className={`${botonSecundario} justify-center`} href={`/ciudadano/reportes?${new URLSearchParams({ e, o: o.id })}`}><Camera className="size-4" aria-hidden />Aportar evidencia</Link>
                <Link className={`${botonSecundario} justify-center`} href={`/pqrs?${new URLSearchParams({ e, o: o.id })}`}><MessageSquareText className="size-4" aria-hidden />Hacer una PQRS</Link>
              </div>
              </div>
            </article>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">Para aportar evidencia hace falta una cuenta con identidad verificada. Las personas naturales contratadas no se identifican (Ley 1581 de 2012).</p>
    </div>
  );
}
