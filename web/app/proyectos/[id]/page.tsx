// Ficha pública de un proyecto o contrato (PARAMETROS §25): solo lectura y sin cuenta. Qué es, dónde, quién lo ejecuta,
// qué entidades lo revisaron y con qué decisión, qué se facturó y pagó, y la evidencia ciudadana confirmada.
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { ArrowLeft, Building2, Camera, CalendarDays, ExternalLink, FileText, Landmark, MapPin, MessageSquareText, ShieldCheck, Wallet } from "lucide-react";
import { cop, uno, type SP } from "@/lib/paneles.ts";
import { REGLAS } from "@/lib/publico/datos.ts";
import { ficha, type Ficha } from "@/lib/proyecto-publico.ts";
import { Sello, boton, botonSecundario } from "@/components/panel";
import { Pestanas } from "@/components/pestanas";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Detalle del proyecto" };
// ponytail: el Chrome del layout lee usePathname() y con [id] la ruta no se conoce al prerender; se renderiza al pedirla.
// Si se quiere shell estático, mover el usePathname de Chrome a un hijo con <Suspense>.
export const instant = false;

export default function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-6xl px-4 py-10 text-muted-foreground">Leyendo el proyecto…</p>}>
        <Detalle params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Detalle({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  await io();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const e = uno(sp.e);
  const f = e ? await ficha(e, decodeURIComponent(id), process.env.SESION_SECRETO ?? "") : null;
  if (!f) notFound();
  const { o } = f;
  const qs = new URLSearchParams({ e, o: o.id }).toString();
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-6 sm:px-6">
      <Link href={`/proyectos?e=${encodeURIComponent(e)}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
        <ArrowLeft className="size-4" aria-hidden />Proyectos de «{f.emergencia}»
      </Link>

      <section className="grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-start">
        <figure className="relative overflow-hidden rounded-[1.35rem] border bg-slate-900">
          <img src={f.imagen.src} alt={f.imagen.referencia ? `Imagen de referencia del rubro ${f.rubro_nombre || o.rubro}` : `Foto de evidencia verificada de ${o.nombre}`}
            className="aspect-[16/10] w-full object-cover" />
          <figcaption className="absolute bottom-3 left-3 rounded-full bg-card/95 px-3 py-1 text-[11px] font-bold shadow-xs backdrop-blur-xs">
            {f.imagen.referencia ? "Imagen de referencia del rubro" : "Foto de evidencia verificada por la entidad"}
          </figcaption>
        </figure>

        <div className="space-y-4">
          <p className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-muted px-1.5 py-0.5 font-medium">{o.tipo === "PROYECTO" ? "Proyecto" : "Contrato"}</span>
            <Sello estado={o.estado} />
            {f.proyecto?.urgente && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">Urgente</span>}
            {f.hallazgos.length > 0 && <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-800">{f.hallazgos.length} hallazgo(s) confirmado(s)</span>}
          </p>
          <h1 className="text-3xl leading-tight font-extrabold tracking-tight">{o.nombre}</h1>
          {o.objeto && o.objeto !== o.nombre && <p className="leading-relaxed text-muted-foreground">{o.objeto}</p>}
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Dato icono={<Wallet className="size-4" />} etiqueta="Valor"><span className="font-display text-xl font-bold tabular-nums">{cop(o.monto)}</span></Dato>
            <Dato icono={<Building2 className="size-4" />} etiqueta="Contratista">{o.contratista}{o.nit && <span className="block text-xs text-muted-foreground">NIT {o.nit}</span>}</Dato>
            <Dato icono={<MapPin className="size-4" />} etiqueta="Ubicación">{f.lugar?.nombre || o.municipio || "sin municipio"}<span className="block text-xs text-muted-foreground">DIVIPOLA {o.municipio_dane || "—"}</span></Dato>
            <Dato icono={<CalendarDays className="size-4" />} etiqueta="Desde">{o.inicio.slice(0, 10)}<span className="block text-xs text-muted-foreground">Rubro {o.rubro}{f.rubro_nombre ? ` · ${f.rubro_nombre}` : ""}</span></Dato>
          </dl>
          <div className="grid gap-2 sm:grid-cols-2">
            <Link className={boton} href={`/ciudadano/reportes?${qs}`}><Camera className="size-4" aria-hidden />Aportar evidencia</Link>
            <Link className={botonSecundario} href={`/pqrs?${qs}`}><MessageSquareText className="size-4" aria-hidden />Hacer una PQRS</Link>
          </div>
        </div>
      </section>

      <Pestanas etiqueta="Detalle del proyecto" pestanas={[
        { id: "contrato", etiqueta: "Contrato", contenido: <Contrato f={f} /> },
        { id: "ubicacion", etiqueta: "Ubicación", contenido: <Ubicacion f={f} /> },
        { id: "proveedores", etiqueta: "Proveedores", cuenta: (f.proveedor ? 1 : 0) + f.cotizaciones.filter((c) => !c.ganadora).length, contenido: <Proveedores f={f} /> },
        { id: "revision", etiqueta: "Entidades revisoras", cuenta: entidadesRevisoras(f).length, contenido: <Revision f={f} /> },
        { id: "pagos", etiqueta: "Facturas y pagos", cuenta: f.facturas.length + f.pagos.length, contenido: <Pagos f={f} /> },
        { id: "evidencia", etiqueta: "Evidencia", cuenta: f.hallazgos.length, alerta: true, contenido: <Evidencia f={f} qs={qs} /> },
      ]} />
      <p className="text-xs text-muted-foreground">Fuente: libro de la emergencia y registro de decisiones (append-only). Las personas naturales contratadas no se identifican y quien reporta nunca se publica (Ley 1581 de 2012).</p>
    </div>
  );
}

function Dato({ icono, etiqueta, children }: { icono: ReactNode; etiqueta: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-xl border bg-card p-3">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary" aria-hidden>{icono}</span>
      <div className="min-w-0"><dt className="text-xs text-muted-foreground">{etiqueta}</dt><dd className="text-sm font-medium break-words">{children}</dd></div>
    </div>
  );
}

const Vacio = ({ children }: { children: ReactNode }) => <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">{children}</p>;
const Fila = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="grid grid-cols-1 gap-0.5 border-b py-2.5 last:border-0 sm:grid-cols-[14rem_1fr]"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="text-sm">{children}</dd></div>
);

function Contrato({ f }: { f: Ficha }) {
  const { o, proyecto: p } = f;
  return (
    <dl className="rounded-xl border bg-card px-4">
      <Fila k="Objeto">{o.objeto || o.nombre}</Fila>
      <Fila k="Tipo">{o.tipo === "PROYECTO" ? "Proyecto radicado por el contratista y revisado antes de cada pago" : "Contrato asignado en el libro de la emergencia"}</Fila>
      <Fila k="Estado"><Sello estado={o.estado} /></Fila>
      <Fila k="Valor"><span className="tabular-nums">{cop(o.monto)}</span></Fila>
      <Fila k="Rubro">{o.rubro}{f.rubro_nombre ? ` · ${f.rubro_nombre}` : ""}</Fila>
      <Fila k="Emergencia">{f.emergencia}</Fila>
      <Fila k="Inicio">{o.inicio.slice(0, 16)} UTC</Fila>
      {p?.urgente && <Fila k="Urgencia">{p.urgencia || "marcado urgente"}</Fila>}
      {p && p.excepcion !== "NINGUNA" && <Fila k="Excepción de pago rápido"><Sello estado={p.excepcion} /></Fila>}
      {p?.bloqueos.length ? <Fila k="Controles que lo detuvieron">{p.bloqueos.map((b) => REGLAS[b] ?? b).join(" · ")}</Fila> : null}
      {f.id_secop && <Fila k="Proceso en SECOP">{f.id_secop}</Fila>}
      {p?.documento && (
        <Fila k="Documento radicado">
          <span className="inline-flex items-center gap-1.5"><FileText className="size-4" aria-hidden />{p.documento}</span>
          <span className="block text-xs text-muted-foreground">Lo consultan las entidades revisoras y la empresa. <Link className="underline" href={`/anexos/${p.documento_sha}`}>Abrir (requiere ingreso)</Link></span>
        </Fila>
      )}
    </dl>
  );
}

function Ubicacion({ f }: { f: Ficha }) {
  if (!f.lugar) return <Vacio>El proyecto no tiene un municipio registrado.</Vacio>;
  const { lat, lon } = f.lugar;
  // Mapa estático: 3×3 teselas de OpenStreetMap centradas en el municipio, sin iframe ni script de terceros.
  const z = 12, n = 2 ** z, r = (lat * Math.PI) / 180;
  const fx = ((lon + 180) / 360) * n, fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const tx = Math.floor(fx), ty = Math.floor(fy);
  const px = (fx - tx + 1) * 256, py = (fy - ty + 1) * 256;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border bg-muted" role="img" aria-label={`Mapa de ${f.lugar.nombre}`}>
        <div className="absolute grid grid-cols-3" style={{ width: 768, left: `calc(50% - ${px}px)`, top: `calc(50% - ${py}px)` }}>
          {[-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => (
            <img key={`${dx},${dy}`} src={`https://tile.openstreetmap.org/${z}/${tx + dx}/${ty + dy}.png`} alt="" width={256} height={256} className="block size-64 max-w-none" loading="lazy" />
          )))}
        </div>
        <MapPin className="absolute top-1/2 left-1/2 size-9 -translate-x-1/2 -translate-y-full fill-primary text-white drop-shadow-md" aria-hidden />
        <span className="absolute right-1 bottom-1 rounded bg-white/85 px-1.5 text-[10px] text-slate-700">© colaboradores de OpenStreetMap</span>
      </div>
      <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
        <p className="flex items-center gap-2 text-lg font-bold"><MapPin className="size-5 text-primary" aria-hidden />{f.lugar.nombre}</p>
        <p className="text-muted-foreground">Código DIVIPOLA {f.o.municipio_dane}. El punto marca el centro del municipio, no la obra exacta.</p>
        <p className="tabular-nums text-muted-foreground">{lat.toFixed(4)}, {lon.toFixed(4)}</p>
        <a className={`${botonSecundario} w-full`} href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=12/${lat}/${lon}`} target="_blank" rel="noreferrer">
          <ExternalLink className="size-4" aria-hidden />Abrir en el mapa
        </a>
      </div>
    </div>
  );
}

function Proveedores({ f }: { f: Ficha }) {
  const p = f.proveedor;
  return (
    <div className="space-y-5">
      <div className="rounded-xl border bg-card p-4">
        <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Contratista</p>
        <p className="mt-1 text-lg font-bold">{f.o.contratista}</p>
        {p ? (
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div><dt className="inline text-muted-foreground">NIT: </dt><dd className="inline">{p.nit}</dd></div>
            {p.estado && <div><dt className="inline text-muted-foreground">Estado en la plataforma: </dt><dd className="inline"><Sello estado={p.estado} /></dd></div>}
            {p.rues && <div><dt className="inline text-muted-foreground">Cámara de Comercio (RUES): </dt><dd className="inline">{p.rues}</dd></div>}
            {p.matricula && <div><dt className="inline text-muted-foreground">Matrícula: </dt><dd className="inline">{p.matricula}</dd></div>}
            {p.ciiu && <div><dt className="inline text-muted-foreground">Actividad (CIIU): </dt><dd className="inline">{p.ciiu}</dd></div>}
            {p.municipio && <div><dt className="inline text-muted-foreground">Domicilio: </dt><dd className="inline">{p.municipio}</dd></div>}
            {p.score !== null && <div><dt className="inline text-muted-foreground">Puntaje de riesgo: </dt><dd className="inline tabular-nums">{p.score} / 100</dd></div>}
          </dl>
        ) : <p className="mt-1 text-sm text-muted-foreground">Persona natural: no se identifica (Ley 1581 de 2012).</p>}
      </div>
      <div>
        <h3 className="mb-2 font-semibold">Cotizaciones recibidas</h3>
        {f.cotizaciones.length ? (
          <Table>
            <TableHeader><TableRow><TableHead>Proveedor</TableHead><TableHead className="text-right">Cotización</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{f.cotizaciones.map((c, i) => (
              <TableRow key={i}><TableCell className="whitespace-normal">{c.nombre}</TableCell><TableCell className="text-right tabular-nums">{cop(c.monto)}</TableCell>
                <TableCell>{c.ganadora && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-800">Elegida</span>}</TableCell></TableRow>
            ))}</TableBody>
          </Table>
        ) : <Vacio>{f.o.tipo === "PROYECTO" ? "El contratista radicó el proyecto directamente; no hubo convocatoria abierta." : "Este contrato no salió de una convocatoria con cotizaciones registradas."}</Vacio>}
      </div>
    </div>
  );
}

const CGR = "Contraloría General de la República";
const NOMBRE_ENTIDAD: Record<string, string> = { CONTRALORIA: CGR, PROCURADURIA: "Procuraduría General de la Nación" };

// Una tarjeta por entidad con todo lo que hizo; la Contraloría siempre está (control fiscal en solo lectura).
function entidadesRevisoras(f: Ficha): [string, string[]][] {
  const m = new Map<string, string[]>();
  for (const r of f.revisores) {
    const n = NOMBRE_ENTIDAD[r.entidad] ?? r.entidad;
    const rol = r.quien ? `${r.rol} (${r.quien})` : r.rol;
    if (!(m.get(n) ?? []).includes(rol)) m.set(n, [...(m.get(n) ?? []), rol]);
  }
  m.set(CGR, ["control fiscal en solo lectura", ...(m.get(CGR) ?? [])]);
  return [...m];
}

function Revision({ f }: { f: Ficha }) {
  return (
    <div className="space-y-6">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {entidadesRevisoras(f).map(([entidad, roles]) => (
          <li key={entidad} className="flex gap-3 rounded-xl border bg-card p-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary" aria-hidden>
              {entidad === CGR ? <Landmark className="size-4" /> : <ShieldCheck className="size-4" />}
            </span>
            <div><p className="font-semibold">{entidad}</p><p className="text-sm text-muted-foreground">{roles.join(" · ")}</p></div>
          </li>
        ))}
      </ul>
      {f.pasos.length ? (
        <div>
          <h3 className="mb-3 font-semibold">Historial de decisiones</h3>
          <ol className="relative space-y-4 border-l pl-5 text-sm">
            {f.pasos.map((p, i) => (
              <li key={i} className="relative">
                <span className="absolute -left-[1.6rem] top-1.5 size-2.5 rounded-full border-2 border-background bg-primary" aria-hidden />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{p.titulo}</span>
                  {p.a && p.a !== p.de && <span className="text-xs">{p.de ? <><Sello estado={p.de} /> → </> : null}<Sello estado={p.a} /></span>}
                  {p.entidad && <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">{p.entidad}</span>}
                </div>
                <p className="text-xs text-muted-foreground tabular-nums">{p.ts.slice(0, 16)} UTC · huella {p.hash.slice(0, 12)}…</p>
                {p.texto && <p className="mt-1">{p.texto}</p>}
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">Cada paso queda encadenado con SHA-256 en el registro de decisiones; la huella de cada día se publica en <Link className="underline" href="/transparencia#integridad">Transparencia</Link>.</p>
        </div>
      ) : null}
    </div>
  );
}

function Pagos({ f }: { f: Ficha }) {
  if (!f.facturas.length && !f.pagos.length) return <Vacio>Todavía no hay facturas ni pagos registrados.</Vacio>;
  return (
    <div className="space-y-5">
      {f.facturas.length > 0 && (
        <Table>
          <TableHeader><TableRow><TableHead>Factura</TableHead><TableHead>Emitida</TableHead><TableHead className="text-right">Total</TableHead><TableHead>DIAN</TableHead></TableRow></TableHeader>
          <TableBody>{f.facturas.map((x, i) => (
            <TableRow key={i}><TableCell>{x.numero}</TableCell><TableCell className="tabular-nums">{x.fecha}</TableCell><TableCell className="text-right tabular-nums">{cop(x.total)}</TableCell>
              <TableCell>{x.dian ? <span className="text-emerald-700">validada</span> : <span className="text-muted-foreground">sin validar</span>}</TableCell></TableRow>
          ))}</TableBody>
        </Table>
      )}
      {f.pagos.length > 0 && (
        <ul className="space-y-2 text-sm">
          {f.pagos.map((x, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border bg-card p-3">
              <Sello estado={x.tipo} /><span className="tabular-nums text-muted-foreground">{x.ts.slice(0, 16)} UTC</span><strong className="ml-auto tabular-nums">{cop(x.monto)}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Evidencia({ f, qs }: { f: Ficha; qs: string }) {
  if (!f.hallazgos.length)
    return (
      <div className="space-y-3 rounded-lg border border-dashed p-6 text-center">
        <p className="text-muted-foreground">Sin hallazgos confirmados. La evidencia ciudadana se publica solo cuando una entidad la verifica.</p>
        <Link className={boton} href={`/ciudadano/reportes?${qs}`}><Camera className="size-4" aria-hidden />Aportar evidencia</Link>
      </div>
    );
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {f.hallazgos.map((h) => (
        <li key={h.radicado} className="overflow-hidden rounded-xl border bg-card">
          {h.foto ? <img src={h.foto} alt={`Evidencia del hallazgo ${h.radicado}`} className="aspect-[4/3] w-full object-cover" loading="lazy" />
            : <p className="bg-muted px-4 py-3 text-xs text-muted-foreground">Evidencia en {h.tipo.startsWith("video/") ? "video" : "documento"}: la revisó la entidad; no se publica el archivo.</p>}
          <div className="space-y-1.5 p-4 text-sm">
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{h.radicado}</span>· {h.ts.slice(0, 10)}
              {h.gravedad === "GRAVE" && <span className="rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-800">grave</span>}
            </p>
            <p>{h.descripcion}</p>
            <p className="text-muted-foreground">Respuesta del contratista: {h.respuesta ? `«${h.respuesta}»` : "pendiente"}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
