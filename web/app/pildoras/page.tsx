import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { pildorasAprobadas } from "@/lib/publico/pildoras.ts";
import { REELS, archivoReel } from "@/lib/reels";
import { Encabezado, campo } from "@/components/panel";
import { Tarjeta, type VistaPildora } from "./tarjeta";

export const metadata = metadatosPagina("/pildoras");

type SP = Record<string, string | string[] | undefined>;

// Página pública (sin login): las píldoras APROBADAS, para ver y descargar. Las mismas filas que /api/v1/pildoras.
export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Píldoras informativas · Control previo" titulo="Qué pasó con el dinero, en video"
        bajada="Conoce cómo funciona el control previo y qué detectó el sistema. Cada video sale de un hecho del libro. Comunicaciones lo revisa antes de publicarlo.">
        <form className="flex max-w-sm flex-col gap-2 sm:flex-row sm:items-center">
          <label className="sr-only" htmlFor="q">Buscar en la plataforma</label>
          <input id="q" name="q" placeholder="Buscar en la plataforma..." className={campo} />
          <button className="rounded-md bg-primary px-4 py-2 text-sm font-bold text-primary-foreground hover:opacity-90">Buscar</button>
        </form>
        <p className="text-sm text-[#6B7280]">
          <Link href="/pildoras/cola" className="font-bold text-primary underline-offset-4 hover:underline">Cola de aprobación</Link>
          {" · "}
          <Link href="/pildoras/guion" className="font-bold text-primary underline-offset-4 hover:underline">Guiones de 45 s</Link>
        </p>
      </Encabezado>
      <Senales />
      <Suspense fallback={<p className="mx-auto max-w-7xl px-6 py-10 text-muted-foreground">Leyendo píldoras aprobadas…</p>}>
        <Lista searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Cada señal en sus dos versiones: la que presenta el Tigre Vigía y la editorial.
function Senales() {
  const videos = REELS.flatMap((r) => [
    { ...r, clave: `${r.id}-tigre`, src: archivoReel(r.id), version: "Tigre Vigía" },
    { ...r, clave: r.id, src: `/reels/${r.id}`, version: `Formato ${r.formato.toLowerCase()}` },
  ]);
  return (
    <section aria-labelledby="senales" className="mx-auto max-w-7xl px-6 pt-8">
      <h2 id="senales" className="text-2xl font-extrabold">Señales de riesgo en contratos de SECOP II</h2>
      <p className="mt-1 max-w-3xl text-muted-foreground">Cinco señales explicadas con la cifra y el número del contrato. Una señal no es una condena: es una pregunta que la entidad tiene que responder.</p>
      <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {videos.map((v) => (
          <figure key={v.clave} className="overflow-hidden rounded-2xl border bg-card">
            <video src={`${v.src}.mp4`} poster={`${v.src}.jpg`} controls playsInline preload="none" aria-describedby={`d-${v.clave}`}
              className="aspect-[9/16] w-full bg-[#0a1c33] object-contain" />
            <figcaption id={`d-${v.clave}`} className="space-y-1 p-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">{v.version}</p>
              <p className="font-semibold leading-snug">{v.senal} · <span className="tabular-nums">{v.cifra}</span></p>
              <p className="text-sm text-muted-foreground">{v.titulo}</p>
              <a href={`${v.src}.mp4`} download={`${v.clave}.mp4`} className="inline-block text-sm font-medium underline">Descargar MP4</a>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

async function Lista({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  await io();
  const e = (Array.isArray(sp.e) ? sp.e[0] : sp.e) ?? "";
  const q = ((Array.isArray(sp.q) ? sp.q[0] : sp.q) ?? "").trim().toLowerCase();
  const r = await pildorasAprobadas(new URLSearchParams({ limite: "100", ...(e ? { emergencia: e } : {}) }));
  const lista = (r.datos as unknown as (VistaPildora & { aprobada_ts: string })[])
    .filter((p) => !q || `${p.titular} ${p.frase}`.toLowerCase().includes(q));
  if (!lista.length) return null;
  return (
    <>
    <h2 className="mx-auto max-w-7xl px-6 pt-10 text-2xl font-extrabold">Píldoras del libro</h2>
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-6 py-8 sm:grid-cols-2 lg:grid-cols-3">
      {lista.map((p) => (
        <Tarjeta key={p.id} p={p} pie={p.mp4 && <a href={p.mp4} download={`pildora-${p.id}.mp4`} className="inline-block pt-1 font-medium underline">Descargar MP4 (vertical, sin sonido)</a>} />
      ))}
    </div>
    </>
  );
}
