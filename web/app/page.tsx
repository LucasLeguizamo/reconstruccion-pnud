// Portada (ADR 0029): emergencias activas, accesos por rol, PQRS y píldoras. El cuadre operativo sigue en /cuadre.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { leer } from "@/lib/publico/ch.ts";
import { mill } from "@/lib/paneles.ts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const ACCESOS: [string, string, string, string][] = [
  ["Validadores", "PNUD, UNGRD y Contraloría (solo lectura): validar proveedores, decidir solicitudes, revisar alertas y la bitácora.", "/tenant", "Ingresar"],
  ["Contratistas", "Pedir gasto por rubro, comparar cotizaciones, asignar por la compuerta y cargar factura con recibido.", "/login?volver=/contractors", "Ingresar"],
  ["Proveedores", "Ver convocatorias abiertas por rubro y postularse con el objeto del contrato y la cotización.", "/login?volver=/providers", "Ingresar"],
  ["Ciudadanía", "Veeduría con identidad verificada: reportar con evidencia y seguir el radicado.", "/ciudadano/login", "Entrar"],
  ["Público", "Sin cuenta: cuadre por rubro, alertas, bloqueos y descarga en CSV sin datos personales.", "/transparencia", "Ver el tablero"],
];

export default function Inicio() {
  return (
    <main className="w-full">
      <section className="bg-gradient-to-br from-[#0468B1] via-[#0b4f8a] to-[#0f766e] text-white">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-16">
          <p className="text-xs font-medium tracking-wide text-white/75 uppercase sm:text-sm">Control previo del gasto de emergencias · PNUD × UNGRD</p>
          <h1 className="mt-3 max-w-3xl text-3xl leading-tight font-semibold sm:text-5xl">Ningún peso sale sin pasar la compuerta.</h1>
          <p className="mt-4 max-w-2xl text-base text-white/85 sm:text-lg">
            Topes por rubro que se recalculan solos, proveedores validados antes de asignar, facturas con constancia de recibido y
            alertas antes del giro. Todo queda en un libro que nadie puede editar, y lo que se bloqueó también se publica.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/transparencia" className="rounded-lg bg-white px-5 py-3 font-medium text-[#0468B1]">Ver en qué va la plata</Link>
            <Link href="/ciudadano/registro" className="rounded-lg border border-white/60 px-5 py-3 font-medium hover:bg-white/10">Hacer veeduría</Link>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:px-6">
        <section aria-labelledby="proyectos" className="space-y-3">
          <h2 id="proyectos" className="text-xl font-semibold">Emergencias activas</h2>
          <Suspense fallback={<p className="text-muted-foreground">Leyendo el libro…</p>}><Emergencias /></Suspense>
        </section>

        <section aria-labelledby="accesos" className="space-y-3">
          <h2 id="accesos" className="text-xl font-semibold">¿Quién eres?</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {ACCESOS.map(([t, d, href, cta]) => (
              <Card key={t}>
                <CardHeader><CardTitle>{t}</CardTitle></CardHeader>
                <CardContent className="flex h-full flex-col justify-between gap-3">
                  <p className="text-sm text-muted-foreground">{d}</p>
                  <Link href={href} className="text-sm font-medium text-[#0468B1] underline-offset-4 hover:underline">{cta} →</Link>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section aria-labelledby="pildoras" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 id="pildoras" className="text-xl font-semibold">Píldoras: lo que pasó con la plata, en video</h2>
            <Link href="/pildoras" className="text-sm underline underline-offset-4">Ver todas</Link>
          </div>
          <Suspense fallback={null}><Pildoras /></Suspense>
        </section>

        <section aria-labelledby="pqrs" className="grid grid-cols-1 gap-4 rounded-2xl border p-5 md:grid-cols-[2fr_1fr]">
          <div>
            <h2 id="pqrs" className="text-xl font-semibold">PQRS y reportes</h2>
            <p className="mt-2 text-muted-foreground">
              ¿Viste una entrega que no llegó, un precio inflado o una obra parada? Repórtalo con foto o documento: recibes un radicado y un hash
              como comprobante. Tu reporte entra sin verificar y nadie ve quién lo hizo; el contratista señalado tiene derecho de respuesta.
            </p>
          </div>
          <div className="flex flex-col gap-2 self-center">
            <Link href="/ciudadano/reportes" className="rounded-lg bg-[#0468B1] px-4 py-2 text-center font-medium text-white">Hacer un reporte</Link>
            <Link href="/ciudadano/reportes?v=seguimiento" className="rounded-lg border px-4 py-2 text-center font-medium">Seguir mi radicado</Link>
          </div>
        </section>
      </div>
    </main>
  );
}

async function Emergencias() {
  await io();
  const filas = await leer<{ id: string; nombre: string; total: string; comprometido: string; alertas: string; bloqueos: string }>(
    `SELECT e.id AS id, e.nombre AS nombre, ifNull(t.total, 0) AS total, ifNull(t.comp, 0) AS comprometido, ifNull(a.n, 0) AS alertas, ifNull(b.n, 0) AS bloqueos
     FROM (SELECT * FROM emergencias FINAL) AS e
     LEFT JOIN (SELECT emergencia_id, sum(total_delta) AS total, sum(comprometido) AS comp FROM cuadre_rubro GROUP BY emergencia_id) AS t ON t.emergencia_id = e.id
     LEFT JOIN (SELECT emergencia_id, count() AS n FROM alertas FINAL WHERE estado = 'ABIERTA' GROUP BY emergencia_id) AS a ON a.emergencia_id = e.id
     LEFT JOIN (SELECT emergencia_id, count() AS n FROM eventos_libro WHERE tipo = 'RECHAZO' GROUP BY emergencia_id) AS b ON b.emergencia_id = e.id
     ORDER BY startsWith(e.id, 'r08-') DESC, e.ts DESC LIMIT 6`);
  if (!filas.length) return <p className="text-muted-foreground">Todavía no hay emergencias. Crear la de la demo: <code>db/escena_r08.sh</code></p>;
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {filas.map((f) => {
        const uso = Number(f.total) ? Math.round((100 * Number(f.comprometido)) / Number(f.total)) : 0;
        return (
          <Link key={f.id} href={`/transparencia?e=${encodeURIComponent(f.id)}`} className="rounded-xl border p-4 hover:bg-muted/50">
            <p className="font-medium">{f.nombre}</p>
            <p className="font-mono text-xs text-muted-foreground">{f.id}</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-[#0468B1]" style={{ width: `${Math.min(100, uso)}%` }} /></div>
            <p className="mt-2 text-sm tabular-nums">{mill(f.comprometido)} asignados de {mill(f.total)} ({uso} %)</p>
            <p className="text-sm text-muted-foreground tabular-nums">{f.alertas} alertas abiertas · {f.bloqueos} operaciones bloqueadas</p>
          </Link>
        );
      })}
    </div>
  );
}

async function Pildoras() {
  await io();
  const p = await leer<{ id: string; titular: string; frase: string; mp4: string }>(
    `SELECT id, titular, frase, mp4 FROM pildoras_vigentes WHERE estado = 'APROBADA' ORDER BY ts DESC LIMIT 3`);
  if (!p.length) return <p className="text-muted-foreground">Todavía no hay píldoras aprobadas. Las genera el equipo desde el libro y las aprueba Comunicaciones antes de publicarlas.</p>;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {p.map((x) => (
        <figure key={x.id} className="space-y-2">
          {x.mp4 ? <video src={x.mp4} controls playsInline preload="metadata" className="aspect-[9/16] w-full rounded-xl bg-black" /> : null}
          <figcaption><p className="font-medium">{x.titular}</p><p className="text-sm text-muted-foreground">{x.frase}</p></figcaption>
        </figure>
      ))}
    </div>
  );
}
