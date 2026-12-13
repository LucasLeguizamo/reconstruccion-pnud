import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import { io } from "next/cache";
import { emergencia } from "@/lib/paneles.ts";
import { Detenido, Libro, Operar, RubrosCuadre, Sobregiros, cargarCuadre, cop } from "./piezas";

export const metadata = metadatosPagina("/cuadre");

type SP = Record<string, string | string[] | undefined>;

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-6 py-10 text-muted-foreground">Leyendo el libro…</p>}>
        <Cuadre searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Cuadre({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  await io(); // sesión y libro se leen en cada petición (Cache Components)
  const e = await emergencia(sp);
  const d = await cargarCuadre(e);
  if (!d.rubros.length) return <p className="mx-auto max-w-7xl px-6 py-10">No hay emergencia «{e}».</p>;

  return (
    <>
      {/* Franja de color: el vidrio de los controles necesita algo que refractar. Las cifras van en paneles planos. */}
      <section className="border-t-4 border-accent bg-ink text-ink-foreground">
        <div className="mx-auto max-w-7xl px-6 pt-8 pb-6">
          <p className="text-sm font-medium tracking-wide text-white/75 uppercase">Control integrado · la regla impide gastar · {e}</p>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-6">
            <div>
              <h1 className="text-3xl font-semibold">Cuadre por rubro</h1>
              <p className="mt-1 max-w-xl text-white/80">Cada tope es el total vigente por el peso del rubro, calculado desde el libro en cada lectura.</p>
            </div>
            <dl className="flex gap-10 tabular-nums">
              <div><dt className="text-sm text-white/75">Total vigente</dt><dd className="text-4xl font-semibold">{cop(d.rubros[0].total_vigente)}</dd></div>
              <div><dt className="text-sm text-white/75">Rubros bloqueados</dt><dd className="text-4xl font-semibold">{d.bloqueados} / {d.rubros.length}</dd></div>
            </dl>
          </div>
          <div className="mt-6"><Operar d={d} /></div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-8 px-6 py-8">
        <Sobregiros d={d} />
        <RubrosCuadre d={d} />
        <Detenido d={d} />
        <Libro d={d} />
      </div>
    </>
  );
}
