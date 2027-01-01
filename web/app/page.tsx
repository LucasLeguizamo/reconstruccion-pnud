// Portada: hero luminoso, flujo de validación, influencer virtual, reels, proyectos activos, impacto y preguntas.
import { Suspense } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { io } from "next/cache";
import { leer } from "@/lib/publico/ch.ts";
import { mill, VISIBLES } from "@/lib/paneles.ts";
import { fecha, LOCALIDADES, plata } from "@/lib/bogota.ts";
import { boton, campo, etiqueta } from "@/components/panel";
import {
  Aparece, PortadaHero, Preguntas, Relato,
  type ProyectoResumen,
} from "@/components/portada";
import { PieInicio } from "@/components/pie-inicio";
import { ReelsAlDia } from "@/components/reels-al-dia";

const ACCESOS: [string, string, string, string][] = [
  ["Contratos de Bogotá", "En qué se gasta la plata de la ciudad, en lenguaje sencillo y por localidad. Sin cuenta.", "/bogota", "Ver los contratos"],
  ["Validadores", "PNUD y UNGRD deciden. Contraloría entra en solo lectura.", "/tenant", "Ingresar"],
  ["Contratistas", "Piden gasto, comparan cotizaciones y cargan factura con recibido.", "/login?volver=/contractors", "Ingresar"],
  ["Proveedores", "Ven licitaciones por rubro y se postulan con cotización.", "/login?volver=/providers", "Ingresar"],
  ["Ciudadanía", "Ven los proyectos sin cuenta. Con cuenta verificada aportan evidencia desde el celular.", "/proyectos", "Ver proyectos"],
  ["PQRS", "Peticiones, quejas, reclamos y denuncias a la entidad, incluso anónimas.", "/pqrs", "Radicar"],
  ["Público", "Cuadre, alertas, bloqueos y CSV sin datos personales.", "/transparencia", "Ver el tablero"],
];

const FOTOS_PROYECTO = ["/reel-riesgo.jpg", "/relato-sismo.jpg", "/relato-inundacion.jpg", "/reel-ayuda.jpg", "/relato-veeduria.jpg", "/hero-comunidad.jpg"];

async function cargarProyectos(): Promise<ProyectoResumen[]> {
  await io();
  try {
    const filas = await leer<{ id: string; nombre: string; total: string; comprometido: string; alertas: string; bloqueos: string }>(
      `SELECT e.id AS id, e.nombre AS nombre, ifNull(t.total, 0) AS total, ifNull(t.comp, 0) AS comprometido, ifNull(a.n, 0) AS alertas, ifNull(b.n, 0) AS bloqueos
       FROM (SELECT * FROM emergencias FINAL WHERE ${VISIBLES}) AS e
       LEFT JOIN (SELECT emergencia_id, sum(total_delta) AS total, sum(comprometido) AS comp FROM cuadre_rubro GROUP BY emergencia_id) AS t ON t.emergencia_id = e.id
       LEFT JOIN (SELECT emergencia_id, count() AS n FROM alertas FINAL WHERE estado = 'ABIERTA' GROUP BY emergencia_id) AS a ON a.emergencia_id = e.id
       LEFT JOIN (SELECT emergencia_id, count() AS n FROM eventos_libro WHERE tipo = 'RECHAZO' GROUP BY emergencia_id) AS b ON b.emergencia_id = e.id
       ORDER BY e.ts DESC LIMIT 6`);
    return filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      uso: Number(f.total) ? Math.round((100 * Number(f.comprometido)) / Number(f.total)) : 0,
      comprometido: f.comprometido,
      alertas: f.alertas,
      bloqueos: f.bloqueos,
    }));
  } catch {
    return [];
  }
}

async function ProyectosCompactos() {
  const filas = await cargarProyectos();
  if (!filas.length) {
    return (
      <p className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground">
        Los proyectos activos aparecen aquí en cuanto se registra la primera emergencia.
      </p>
    );
  }
  return (
    <>
      {filas.slice(0, 3).map((pr, idx) => (
        <Link
          key={pr.id}
          href={`/proyectos?e=${encodeURIComponent(pr.id)}`}
          className="group flex items-center gap-3 rounded-2xl border bg-background/60 p-2.5 transition duration-300 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-card hover:shadow-sm"
        >
          <img
            src={FOTOS_PROYECTO[idx % FOTOS_PROYECTO.length]}
            alt={pr.nombre}
            className="h-12 w-16 shrink-0 rounded-xl object-cover"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="line-clamp-2 text-xs leading-snug font-bold text-foreground group-hover:text-primary">
                {pr.nombre}
              </p>
              <span className="shrink-0 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-bold text-success">
                En ejecución
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-700"
                  style={{ width: `${Math.min(100, Math.max(6, pr.uso))}%` }}
                />
              </div>
              <span className="font-mono text-[11px] font-bold text-foreground">{pr.uso}%</span>
            </div>
          </div>
        </Link>
      ))}
    </>
  );
}

function EsqueletoProyectos() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 rounded-2xl border bg-background/60 p-2.5">
          <div className="h-12 w-16 shrink-0 animate-pulse rounded-xl bg-secondary" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-3/4 animate-pulse rounded bg-secondary" />
            <div className="h-1.5 w-full animate-pulse rounded-full bg-secondary" />
          </div>
        </div>
      ))}
    </>
  );
}

export default function Inicio() {
  return (
    <main>
      <PortadaHero
        proyectosSlot={
          <Suspense fallback={<EsqueletoProyectos />}>
            <ProyectosCompactos />
          </Suspense>
        }
      />

      <section id="bogota" aria-labelledby="bogota-titulo" className="mx-auto max-w-7xl scroll-mt-20 px-5 pb-20 md:px-8">
        <div className="grid gap-8 rounded-[1.75rem] border bg-card p-6 md:grid-cols-2 md:items-center md:p-10">
          <div>
            <h2 id="bogota-titulo" className="text-3xl font-extrabold md:text-4xl">¿En qué se gasta la plata de Bogotá?</h2>
            <Suspense fallback={<p className="mt-4 text-muted-foreground">Leyendo los contratos…</p>}><ResumenBogota /></Suspense>
          </div>
          <form action="/bogota" className="grid gap-4">
            <label className={etiqueta}>Tu localidad
              <select name="localidad" className={campo}><option value="">Toda Bogotá</option>{LOCALIDADES.map((l) => <option key={l}>{l}</option>)}</select></label>
            <label className={etiqueta}>¿Qué quieres buscar? (opcional)
              <input name="q" type="search" maxLength={100} className={campo} placeholder="Ej.: parque, comedor, vías" /></label>
            <button className={boton}>Ver los contratos</button>
          </form>
        </div>
      </section>

      <Relato />

      <ReelsAlDia />

      <section id="proyectos" className="mx-auto max-w-7xl px-5 py-24 md:px-8 md:py-28">
        <Aparece className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-civic">
              Proyectos en ejecución
            </p>
            <h2 className="mt-3 text-4xl font-extrabold md:text-5xl">
              Mirá en qué va cada emergencia.
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/transparencia"
              className="inline-flex items-center gap-2 rounded-full border bg-card px-5 py-2.5 text-sm font-bold shadow-xs transition hover:border-primary hover:text-primary"
            >
              Ver el tablero completo <ArrowUpRight className="h-4 w-4" />
            </Link>
            <Link
              href="/proyectos"
              className="inline-flex items-center gap-2 rounded-full border bg-card px-5 py-2.5 text-sm font-bold shadow-xs transition hover:border-primary hover:text-primary"
            >
              Proyectos y contratos <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </Aparece>
        <div className="mt-10">
          <Suspense fallback={<p className="text-muted-foreground">Leyendo el libro…</p>}>
            <Emergencias />
          </Suspense>
        </div>
      </section>

      <section className="bg-secondary/60 py-24">
        <div className="mx-auto max-w-7xl px-5 md:px-8">
          <Aparece>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-civic">Entrá según tu rol</p>
            <h2 className="mt-3 text-4xl font-extrabold">Cada quien ve lo que le toca decidir.</h2>
          </Aparece>
          <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ACCESOS.map(([t, d, href, cta], k) => (
              <Aparece key={t} retraso={k * 80}>
                <Link
                  href={href}
                  className="group flex h-full flex-col rounded-[1.25rem] border bg-card p-6 transition duration-300 hover:-translate-y-1 hover:border-primary hover:shadow-lg"
                >
                  <h3 className="text-xl font-bold group-hover:text-primary">{t}</h3>
                  <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{d}</p>
                  <span className="mt-5 inline-flex items-center gap-1 text-sm font-bold text-primary">
                    {cta} <ArrowUpRight className="h-4 w-4" />
                  </span>
                </Link>
              </Aparece>
            ))}
          </div>
        </div>
      </section>

      <section id="preguntas" className="mx-auto max-w-7xl px-5 py-24 md:px-8">
        <div className="grid items-start gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <Aparece>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-civic">Preguntas frecuentes</p>
            <h2 className="mt-3 text-4xl leading-tight font-extrabold">
              Cuentas claras, sin letra pequeña.
            </h2>
            <p className="mt-4 max-w-md text-sm leading-6 text-muted-foreground">
              Así funciona el control previo del dinero en emergencias y así puedes participar como ciudadano, donante, proveedor o contratista.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/ciudadano/reportes" className="inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground shadow-xs hover:brightness-110">
                Hacer un reporte
              </Link>
              <Link href="/ciudadano/reportes?v=seguimiento" className="inline-flex h-11 items-center rounded-full border bg-card px-6 text-sm font-bold hover:border-primary">
                Seguir mi radicado
              </Link>
            </div>
          </Aparece>
          <Aparece retraso={120}>
            <Preguntas />
          </Aparece>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-24 md:px-8">
        <Aparece>
          <div className="grid items-center gap-6 rounded-[1.75rem] bg-accent p-8 text-accent-foreground md:grid-cols-[1.2fr_auto] md:p-12">
            <div>
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em]">Proveedores y contratistas</p>
              <h2 className="mt-3 text-3xl leading-tight font-extrabold md:text-4xl">
                Hacé que tu trabajo cuente en la emergencia.
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-6 opacity-85">
                Postulate como proveedor o contratista validado. Cada cotización, entrega y aprobación queda registrada con reglas transparentes.
              </p>
            </div>
            <Link
              href="/login/registro"
              className="inline-flex h-12 items-center justify-center rounded-full bg-ink px-7 text-sm font-bold text-ink-foreground shadow-md transition hover:scale-[1.02]"
            >
              Crear mi cuenta
            </Link>
          </div>
        </Aparece>
      </section>

      <PieInicio />
    </main>
  );
}

async function ResumenBogota() {
  await io();
  let r: { contratos: number; total: number; hasta: string } | undefined;
  try {
    [r] = await leer<{ contratos: number; total: number; hasta: string }>(
      "SELECT count() AS contratos, sum(valor) AS total, toString(toDate(max(fecha_firma))) AS hasta FROM v_contratos_bogota WHERE fecha_firma >= now() - toIntervalDay(30)");
  } catch {}
  if (!r?.contratos) return <p className="mt-4 leading-7">Mira qué contratan la Alcaldía, las alcaldías locales y los hospitales públicos, explicado en lenguaje sencillo.</p>;
  return (
    <p className="mt-4 text-lg leading-8">
      En el último mes las entidades del Distrito firmaron <strong>{r.contratos.toLocaleString("es-CO")} contratos</strong> por <strong>{plata(r.total)}</strong>.
      <span className="mt-2 block text-sm text-muted-foreground">Fuente: SECOP II, contratos firmados hasta el {fecha(r.hasta)}.</span>
    </p>
  );
}

async function Emergencias() {
  const filas = await cargarProyectos();
  if (!filas.length) {
    return (
      <p className="rounded-[1.25rem] border border-dashed bg-card p-6 text-sm text-muted-foreground">
        Todavía no hay proyectos publicados o no se pudo leer el libro en este momento.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
      {filas.map((f, k) => (
        <Aparece key={f.id} retraso={k * 90}>
          <Link
            href={`/proyectos?e=${encodeURIComponent(f.id)}`}
            className="group flex h-full flex-col overflow-hidden rounded-[1.35rem] border bg-card transition duration-300 hover:-translate-y-1 hover:border-primary/50 hover:shadow-xl"
          >
            <div className="relative h-40 overflow-hidden bg-slate-900">
              <img
                src={FOTOS_PROYECTO[k % FOTOS_PROYECTO.length]}
                alt={f.nombre}
                className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
              />
              <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-card/95 px-3 py-1 text-[11px] font-bold text-success shadow-xs backdrop-blur-xs">
                <span className="h-1.5 w-1.5 rounded-full bg-success" /> En ejecución
              </span>
            </div>
            <div className="flex flex-1 flex-col p-6">
              <h3 className="text-xl leading-snug font-bold group-hover:text-primary">{f.nombre}</h3>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(4, f.uso))}%` }} />
              </div>
              <div className="mt-5 flex items-end justify-between">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Asignado</p>
                  <p className="mt-0.5 font-display text-2xl font-bold">{mill(f.comprometido)}</p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-full border transition group-hover:bg-primary group-hover:text-primary-foreground">
                  <ArrowUpRight className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-4 border-t pt-3.5 text-xs text-muted-foreground">
                {f.alertas} alertas · {f.bloqueos} bloqueos · {f.uso}% ejecutado
              </p>
            </div>
          </Link>
        </Aparece>
      ))}
    </div>
  );
}
