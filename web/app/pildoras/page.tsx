import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { pildorasAprobadas } from "@/lib/publico/pildoras.ts";
import { Tarjeta, type VistaPildora } from "./tarjeta";

export const metadata = metadatosPagina("/pildoras");

type SP = Record<string, string | string[] | undefined>;

// Página pública (sin login): las píldoras APROBADAS, para ver y descargar. Las mismas filas que /api/v1/pildoras.
export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <section className="bg-gradient-to-br from-[#0468B1] via-[#0b4f8a] to-[#0f766e] text-white">
        <div className="mx-auto max-w-7xl px-6 pt-8 pb-6">
          <p className="text-sm font-medium tracking-wide text-white/75 uppercase">Píldoras · para la ciudadanía y las veedurías</p>
          <h1 className="mt-2 text-3xl font-semibold">Qué pasó con el dinero de la emergencia, en videos de pocos segundos</h1>
          <p className="mt-1 max-w-2xl text-white/80">
            Cada video cuenta un hecho del libro: un gasto detenido, un rubro bloqueado o reabierto, recursos que entraron o salieron.
            Claude redacta el texto; las cifras salen del libro sin pasar por Claude. Una persona de comunicaciones aprueba cada uno antes de publicarlo.
          </p>
          <p className="mt-3 text-sm text-white/80">
            <Link href="/pildoras/cola" className="underline">Cola de aprobación</Link> · <Link href="/pildoras/guion" className="underline">Guiones de 45 s</Link> · <a href="/api/v1/pildoras" className="underline">/api/v1/pildoras</a>
          </p>
        </div>
      </section>
      <Suspense fallback={<p className="mx-auto max-w-7xl px-6 py-10 text-muted-foreground">Leyendo píldoras aprobadas…</p>}>
        <Lista searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Lista({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  await io();
  const e = (Array.isArray(sp.e) ? sp.e[0] : sp.e) ?? "";
  const r = await pildorasAprobadas(new URLSearchParams({ limite: "100", ...(e ? { emergencia: e } : {}) }));
  const lista = r.datos as unknown as (VistaPildora & { aprobada_ts: string })[];
  if (!lista.length) return <p className="mx-auto max-w-7xl px-6 py-10 text-lg">Todavía no hay píldoras aprobadas. Las que están por revisar se ven en la <Link href="/pildoras/cola" className="underline">cola</Link>.</p>;
  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-6 py-8 sm:grid-cols-2 lg:grid-cols-3">
      {lista.map((p) => (
        <Tarjeta key={p.id} p={p} pie={p.mp4 && <a href={p.mp4} download={`pildora-${p.id}.mp4`} className="inline-block pt-1 font-medium underline">Descargar MP4 (vertical, sin sonido)</a>} />
      ))}
    </div>
  );
}
