"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { REDES } from "@/components/redes";
import { REELS, archivoReel, type Reel } from "@/lib/reels";


function Tarjeta({ r, alAbrir }: { r: Reel; alAbrir: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [vivo, setVivo] = useState(false);
  const empezar = () => {
    const v = video.current;
    if (!v || window.matchMedia("(hover: none)").matches) return;
    v.currentTime = 0;
    v.play().then(() => setVivo(true)).catch(() => {});
  };
  const parar = () => { video.current?.pause(); setVivo(false); };
  return (
    <button type="button" onClick={alAbrir} onMouseEnter={empezar} onMouseLeave={parar} onFocus={empezar} onBlur={parar}
      aria-label={`Ver reel: ${r.senal}. ${r.titulo}`}
      className="group relative aspect-[9/16] w-[200px] shrink-0 snap-start overflow-hidden rounded-[1.6rem] bg-slate-900 text-left text-white shadow-[0_18px_40px_-18px_rgba(0,0,0,0.6)] ring-1 ring-white/10 transition duration-300 hover:-translate-y-1.5 focus-visible:-translate-y-1.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent sm:w-[220px]">
      <img src={`${archivoReel(r.id)}.jpg`} alt="" className="absolute inset-0 h-full w-full object-contain" loading="lazy" />
      <video ref={video} src={`${archivoReel(r.id)}.mp4`} muted playsInline loop preload="none" aria-hidden
        className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-300 ${vivo ? "opacity-100" : "opacity-0"}`} />
      <span className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent" />
      <span className="absolute top-3 left-3 rounded-full bg-black/55 px-2.5 py-1 text-[10.5px] font-bold backdrop-blur">{r.senal}</span>
      <span className={`absolute top-1/2 left-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-primary shadow-xl transition ${vivo ? "scale-75 opacity-0" : "opacity-100"}`}>
        <Play className="ml-0.5 h-5 w-5 fill-current" />
      </span>
      <span className="absolute inset-x-3.5 bottom-3.5">
        <span className="block font-display text-xl font-extrabold tabular-nums text-accent drop-shadow">{r.cifra}</span>
        <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-snug font-semibold">{r.titulo}</span>
      </span>
    </button>
  );
}

function Reproductor({ i, alCerrar, alMover }: { i: number; alCerrar: () => void; alMover: (d: -1 | 1) => void }) {
  const r = REELS[i];
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") alCerrar();
      if (ev.key === "ArrowRight") alMover(1);
      if (ev.key === "ArrowLeft") alMover(-1);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [alCerrar, alMover]);
  return (
    <div role="dialog" aria-modal="true" aria-label={`${r.senal}: ${r.titulo}`} onClick={alCerrar}
      className="fixed inset-0 z-50 flex items-center justify-center gap-3 bg-slate-950/80 p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <button type="button" aria-label="Video anterior" onClick={(ev) => { ev.stopPropagation(); alMover(-1); }}
        className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 sm:flex"><ChevronLeft className="h-5 w-5" /></button>
      <div onClick={(ev) => ev.stopPropagation()} className="relative w-full overflow-hidden rounded-[2rem] border border-white/15 bg-black shadow-2xl"
        style={{ maxWidth: "min(24rem, calc((100dvh - 2rem) * 9 / 16))" }}>
        <video key={r.id} src={`${archivoReel(r.id)}.mp4`} poster={`${archivoReel(r.id)}.jpg`} controls autoPlay playsInline onEnded={() => alMover(1)}
          className="aspect-[9/16] w-full bg-black object-contain" />
        <button type="button" onClick={alCerrar} aria-label="Cerrar"
          className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"><X className="h-4 w-4" /></button>
      </div>
      <button type="button" aria-label="Video siguiente" onClick={(ev) => { ev.stopPropagation(); alMover(1); }}
        className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 sm:flex"><ChevronRight className="h-5 w-5" /></button>
    </div>
  );
}

export function ReelsAlDia() {
  const [abierto, setAbierto] = useState<number | null>(null);
  const pista = useRef<HTMLDivElement>(null);
  const correr = (d: -1 | 1) => pista.current?.scrollBy({ left: d * 240, behavior: "smooth" });
  return (
    <section id="al-dia" className="relative overflow-hidden bg-gradient-to-br from-ink via-primary to-ink py-20 text-white md:py-24">
      <div aria-hidden className="pointer-events-none absolute -top-32 -right-24 h-96 w-96 rounded-full bg-accent/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-20 h-96 w-96 rounded-full bg-civic/30 blur-3xl" />
      <div className="relative mx-auto grid max-w-7xl gap-10 px-5 md:px-8 lg:grid-cols-[0.95fr_1.6fr] lg:items-center">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.22em] text-accent">Tu influencer del gasto público</p>
          <h2 className="mt-3 text-4xl leading-[1.05] font-extrabold md:text-5xl">Te mantiene al día, en menos de 30 segundos.</h2>
          <div className="mt-6 flex items-end gap-4">
            <img src="/tigre-pulgar-arriba.png" alt="Tigre de Control Previo de traje, con gafas y el pulgar arriba" className="h-40 w-auto shrink-0 drop-shadow-[0_14px_24px_rgba(0,0,0,0.35)] md:h-44" />
            <p className="relative mb-3 rounded-2xl rounded-bl-sm bg-white px-4 py-3 text-[14px] leading-snug font-semibold text-foreground shadow-xl">
              Cada día reviso los contratos publicados en SECOP II con las reglas del control previo y te cuento qué encontré.
            </p>
          </div>
          <p className="mt-6 max-w-xl text-[15px] leading-7 text-white/80">
            Compras partidas, proveedores que concentran el gasto, contratos repetidos, montos fuera de lo común y cobros de más,
            explicados con la cifra y el número del contrato para que cualquiera lo verifique. Una señal no es una condena: es una pregunta
            que la entidad tiene que responder.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-white/70">Síguelo en</span>
            {REDES.map(({ red, url, Logo, clase }) => {
              const cuerpo = <><span className={`flex h-8 w-8 items-center justify-center rounded-xl ${clase}`}><Logo className="h-[18px] w-[18px]" /></span>{red}</>;
              const estilo = "inline-flex h-11 items-center gap-2.5 rounded-2xl bg-white/10 pr-4 pl-1.5 text-sm font-bold ring-1 ring-white/20 backdrop-blur transition";
              return url
                ? <a key={red} href={url} target="_blank" rel="noopener noreferrer" className={`${estilo} hover:bg-white/20`}>{cuerpo}</a>
                : <span key={red} className={estilo}>{cuerpo}</span>;
            })}
          </div>
        </div>

        <div className="min-w-0">
          <div className="mb-4 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-white/75">{REELS.length} reels · señales reales de SECOP II</p>
            <div className="flex gap-2">
              <button type="button" aria-label="Ver reels anteriores" onClick={() => correr(-1)} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/20 hover:bg-white/20"><ChevronLeft className="h-5 w-5" /></button>
              <button type="button" aria-label="Ver más reels" onClick={() => correr(1)} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/20 hover:bg-white/20"><ChevronRight className="h-5 w-5" /></button>
            </div>
          </div>
          <div ref={pista} className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth px-5 pt-2 pb-6 [scrollbar-width:none] md:mx-0 md:px-0">
            {REELS.map((r, i) => <Tarjeta key={r.id} r={r} alAbrir={() => setAbierto(i)} />)}
          </div>
        </div>
      </div>
      {abierto !== null && (
        <Reproductor i={abierto} alCerrar={() => setAbierto(null)} alMover={(d) => setAbierto((x) => (x === null ? x : (x + d + REELS.length) % REELS.length))} />
      )}
    </section>
  );
}
