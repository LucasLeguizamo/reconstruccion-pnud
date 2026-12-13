"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowRight, BarChart3, Check, ChevronDown, ChevronLeft, ChevronRight,
  Clapperboard, ClipboardCheck, HardHat, HeartHandshake, Layers, Play, Users, X,
} from "lucide-react";
import { REELS, archivoReel } from "@/lib/reels";

export type ProyectoResumen = {
  id: string;
  nombre: string;
  uso: number;
  comprometido: string;
  alertas: string;
  bloqueos: string;
};

export type PildoraResumen = {
  id: string;
  titular: string;
  frase: string;
  mp4: string;
};

type ReelItem = {
  id: string;
  titulo: string;
  subtitulo: string;
  portada: string;
  mp4?: string;
  etiqueta: string;
  corto?: string;
  guion: string[];
  enlace?: { texto: string; href: string };
};

// Pinta directo en el DOM una vez por cuadro, sin inercia: seguir al scroll nativo evita que se sienta trabado.
function useRecorrido<T extends HTMLElement>(modo: "salida" | "recorrido", pintar: (p: number) => void) {
  const ref = useRef<T>(null);
  const pintarRef = useRef(pintar);
  const [quieto, setQuieto] = useState(false);
  useEffect(() => { pintarRef.current = pintar; });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- matchMedia solo existe en el navegador
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setQuieto(true); return; }
    let marco = 0;
    const meta = () => {
      const el = ref.current;
      if (!el) return 0;
      const r = el.getBoundingClientRect();
      const largo = modo === "salida" ? r.height : r.height - window.innerHeight;
      return Math.min(1, Math.max(0, -r.top / Math.max(largo, 1)));
    };
    const paso = () => {
      marco = 0;
      pintarRef.current(meta());
    };
    const despertar = () => { if (!marco) marco = requestAnimationFrame(paso); };
    paso();
    window.addEventListener("scroll", despertar, { passive: true });
    window.addEventListener("resize", despertar);
    return () => {
      cancelAnimationFrame(marco);
      window.removeEventListener("scroll", despertar);
      window.removeEventListener("resize", despertar);
    };
  }, [modo]);
  return { ref, quieto };
}

const PASOS_FLUJO = [
  {
    titulo: "Donaciones y recursos",
    detalle: "Cada aporte público o privado entra asignado a un rubro con tope visible.",
    icono: HeartHandshake,
    fondo: "from-violet-100/95 via-white to-violet-50/95 border-violet-200/90",
    colorIcono: "text-violet-600",
    giro: "lg:-rotate-2",
  },
  {
    titulo: "Validación del gasto",
    detalle: "Antes de pagar, se valida el cupo disponible, el proveedor y que la factura no esté repetida.",
    icono: ClipboardCheck,
    fondo: "from-sky-100/95 via-white to-blue-50/95 border-sky-200/90",
    colorIcono: "text-primary",
    giro: "lg:rotate-1",
  },
  {
    titulo: "Ejecución del proyecto",
    detalle: "Contratistas y proveedores entregan agua, albergues o infraestructura con soporte firmado.",
    icono: HardHat,
    fondo: "from-amber-100/95 via-white to-yellow-50/95 border-amber-200/90",
    colorIcono: "text-amber-600",
    giro: "lg:-rotate-1",
  },
  {
    titulo: "Resultados que se ven",
    detalle: "Cualquier ciudadano sigue el avance real, ve cada bloqueo y reporta si algo no cuadra.",
    icono: Users,
    fondo: "from-emerald-100/95 via-white to-green-50/95 border-emerald-200/90",
    colorIcono: "text-success",
    giro: "lg:rotate-2",
  },
];

const MINIATURAS = ["/reel-riesgo.jpg", "/relato-sismo.jpg", "/relato-inundacion.jpg"];

const REELS_BASE: ReelItem[] = [
  {
    id: "boletin-del-gasto",
    titulo: "Boletín del gasto",
    subtitulo: "Todo gasto se valida antes de asignarse y queda en un libro que no se borra.",
    portada: "/reels/resumen-del-dia.jpg",
    mp4: "/reels/resumen-del-dia.mp4",
    etiqueta: "Así funciona",
    corto: "Boletín",
    guion: ["Todo gasto se valida antes de asignarse y queda en un libro que no se borra."],
    enlace: { texto: "Ver tablero público", href: "/transparencia" },
  },
  ...REELS.map((r) => ({
    id: r.id,
    titulo: r.senal,
    subtitulo: r.titulo,
    portada: `${archivoReel(r.id)}.jpg`,
    mp4: `${archivoReel(r.id)}.mp4`,
    etiqueta: `Lupa a SECOP · ${r.cifra}`,
    corto: r.corto,
    guion: [r.titulo],
  })),
];

const EXPEDIENTES = [
  { cifra: "$496 M", estado: "Validado", ok: true, pos: "left-[5%]", giro: "-5deg", retraso: "0s" },
  { cifra: "$2.400 M", estado: "Revisar", ok: false, pos: "right-[5%]", giro: "4deg", retraso: "-3.25s" },
  { cifra: "$600 M", estado: "Validado", ok: true, pos: "left-[5%]", giro: "3deg", retraso: "-6.5s" },
  { cifra: "$463 M", estado: "Revisar", ok: false, pos: "right-[5%]", giro: "-4deg", retraso: "-9.75s" },
];

// Capa decorativa: solo transform y opacity animados, para que no cueste al hacer scroll.
function FondoContratos() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[1.5rem]">
      <div className="absolute inset-0 bg-gradient-to-b from-card via-secondary/60 to-primary/15" />
      <div
        className="absolute inset-0 opacity-70 [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_75%,transparent)]"
        style={{
          backgroundImage:
            "linear-gradient(to right, color-mix(in oklab, var(--primary) 9%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in oklab, var(--primary) 9%, transparent) 1px, transparent 1px)",
          backgroundSize: "26px 26px",
        }}
      />
      <div className="animate-escaneo absolute inset-x-0 top-0 h-[10%] bg-gradient-to-b from-transparent to-primary/10">
        <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-primary/50 to-transparent" />
      </div>
      <div className="absolute bottom-[-4rem] left-1/2 h-72 w-72 -translate-x-1/2">
        <div className="animate-respirar h-full w-full rounded-full bg-accent/45 blur-3xl" />
      </div>
      {EXPEDIENTES.map((e) => (
        <div
          key={e.cifra}
          className={`animate-expediente absolute top-[58%] hidden w-[7.5rem] lg:block rounded-xl border border-primary/10 bg-card/90 p-2.5 shadow-[0_10px_24px_-12px_rgba(20,30,75,0.35)] ${e.pos}`}
          style={{ "--giro": e.giro, animationDelay: e.retraso } as CSSProperties}
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[8px] font-bold uppercase tracking-wider text-muted-foreground">Contrato</span>
            <span className={`h-1.5 w-1.5 rounded-full ${e.ok ? "bg-success" : "bg-warning"}`} />
          </div>
          <div className="mt-1.5 space-y-1">
            <div className="h-1 w-full rounded-full bg-primary/15" />
            <div className="h-1 w-3/4 rounded-full bg-primary/10" />
          </div>
          <div className="mt-2 flex items-center justify-between gap-1">
            <span className="font-display text-[11px] font-extrabold whitespace-nowrap text-foreground">{e.cifra}</span>
            <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[8px] font-bold ${e.ok ? "bg-success/15 text-success" : "bg-warning/20 text-warning-foreground"}`}>
              {e.ok && <Check className="h-2 w-2" strokeWidth={3.5} />}
              {e.estado}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function PortadaHero({
  proyectosSlot,
  pildoras = [],
}: {
  proyectosSlot: ReactNode;
  pildoras?: PildoraResumen[];
}) {
  const foto = useRef<HTMLImageElement>(null);
  const texto = useRef<HTMLDivElement>(null);
  const [pasoActivo, setPasoActivo] = useState<number>(1);
  const [reelAbierto, setReelAbierto] = useState<ReelItem | null>(null);
  const [carrusel, setCarrusel] = useState(0);

  const reels: ReelItem[] = [
    REELS_BASE[0],
    ...pildoras.map((p, idx) => ({
      id: p.id,
      titulo: p.titular,
      subtitulo: p.frase,
      portada: MINIATURAS[idx % MINIATURAS.length],
      mp4: p.mp4,
      etiqueta: "Píldora aprobada",
      guion: [p.frase],
      enlace: { texto: "Ver todas las píldoras", href: "/pildoras" },
    })),
    ...REELS_BASE.slice(1),
  ];

  const { ref } = useRecorrido<HTMLElement>("salida", (p) => {
    if (foto.current) {
      foto.current.style.transform = `translate3d(0, ${p * 14}%, 0) scale(${1.03 + p * 0.07})`;
    }
    if (texto.current) {
      texto.current.style.opacity = String(Math.max(0, 1 - p * 1.45));
      texto.current.style.transform = `translate3d(0, ${p * -34}px, 0)`;
    }
  });

  const actual = carrusel % reels.length;
  const reelActual = reels[actual];
  const [vuelta, setVuelta] = useState(0);
  const [avance, setAvance] = useState(0);
  const mover = (dir: -1 | 1) => {
    setCarrusel((c) => (c + dir + reels.length) % reels.length);
    setVuelta((v) => v + 1);
    setAvance(0);
  };

  return (
    <div className="relative overflow-x-clip bg-background pb-16 md:pb-20">
      {/* HERO FULL-BLEED LUMINOSO */}
      <section ref={ref} className="relative min-h-[560px] w-full overflow-hidden bg-slate-900 pt-22 pb-28 text-white md:min-h-[600px] md:pt-24 md:pb-32">
        <img
          ref={foto}
          src="/hero-esperanza.jpg"
          alt="Madre colombiana abrazando con alegría a sus dos hijos en un pueblo andino"
          className="absolute inset-0 h-full w-full scale-[1.02] object-cover object-[72%_20%] will-change-transform md:object-[center_18%]"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-950/40 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-slate-950/30" />

        <div ref={texto} className="relative mx-auto flex max-w-7xl flex-col justify-center px-5 pt-4 will-change-transform md:px-8 md:pt-6">
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-accent">
            Fondos de emergencia · Colombia
          </p>
          <h1 className="mt-4 max-w-2xl text-[clamp(2.5rem,5.4vw,4.8rem)] leading-[0.98] font-extrabold tracking-[-0.035em] drop-shadow-sm">
            La ayuda llega
            <br />
            con{" "}
            <span className="relative inline-block text-accent">
              transparencia.
              <svg
                viewBox="0 0 320 20"
                fill="none"
                aria-hidden
                className="pointer-events-none absolute -bottom-2 left-0 w-full"
              >
                <path
                  d="M4 13C84 4 210 3 316 14"
                  stroke="currentColor"
                  strokeWidth="5"
                  strokeLinecap="round"
                  className="opacity-90"
                />
              </svg>
            </span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-7 text-white/90 md:text-lg">
            Control Previo valida el gasto de la emergencia antes de pagar, para que cada donación y recurso público se use bien, se ejecute a tiempo y llegue a quienes más lo necesitan.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              onClick={() => setReelAbierto(reels[0])}
              className="inline-flex h-12 cursor-pointer items-center gap-2.5 rounded-full bg-accent px-6 text-sm font-extrabold text-accent-foreground shadow-lg shadow-amber-950/20 transition hover:scale-[1.02] hover:brightness-105"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-accent-foreground/80">
                <Play className="h-3 w-3 fill-current" />
              </span>
              Conoce cómo funciona
            </button>
            <a
              href="#proyectos"
              className="inline-flex h-12 items-center gap-2.5 rounded-full border border-white/60 bg-slate-950/35 px-6 text-sm font-bold text-white backdrop-blur-md transition hover:bg-white/15"
            >
              <BarChart3 className="h-4 w-4" />
              Ver proyectos activos
            </a>
          </div>
        </div>
      </section>

      {/* FLUJO LUMINOSO DE 4 PASOS FLOTANDO ENTRE EL HERO Y EL TRÍO */}
      <div className="relative z-20 mx-auto -mt-20 max-w-7xl px-5 md:-mt-24 md:px-8">
        <div className="relative py-4">
          <svg
            viewBox="0 0 1200 110"
            fill="none"
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-1/2 hidden w-[108%] -translate-x-1/2 -translate-y-1/2 lg:block"
          >
            <defs>
              <linearGradient id="haz-grad" x1="0" y1="0" x2="1200" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#a78bfa" stopOpacity="0" />
                <stop offset="22%" stopColor="#60a5fa" stopOpacity="0.95" />
                <stop offset="55%" stopColor="#fbbf24" stopOpacity="0.95" />
                <stop offset="82%" stopColor="#34d399" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#34d399" stopOpacity="0" />
              </linearGradient>
              <filter id="haz-glow" x="-10%" y="-60%" width="120%" height="220%">
                <feGaussianBlur stdDeviation="7" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            <path
              d="M20 55 C 240 20, 420 95, 620 58 C 820 20, 980 80, 1180 48"
              stroke="url(#haz-grad)"
              strokeWidth="6"
              strokeLinecap="round"
              filter="url(#haz-glow)"
              opacity="0.7"
            />
            <path
              d="M20 55 C 240 20, 420 95, 620 58 C 820 20, 980 80, 1180 48"
              stroke="#ffffff"
              strokeWidth="3"
              strokeLinecap="round"
              className="animate-haz"
            />
          </svg>

          <div className="relative grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:items-center lg:justify-center lg:gap-3">
            {PASOS_FLUJO.map((paso, i) => {
              const Icono = paso.icono;
              const activo = pasoActivo === i;
              return (
                <div key={paso.titulo} className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setPasoActivo(i)}
                    onMouseEnter={() => setPasoActivo(i)}
                    className={`group flex w-full cursor-pointer items-center gap-3.5 rounded-[1.25rem] border bg-gradient-to-br px-5 py-4 text-left shadow-[0_14px_34px_rgba(25,35,85,0.12)] transition duration-300 lg:w-[248px] ${paso.fondo} ${paso.giro} ${activo ? "scale-[1.03] ring-2 ring-primary/35 lg:rotate-0" : "hover:scale-[1.02] hover:lg:rotate-0"}`}
                  >
                    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/90 shadow-xs transition-transform duration-300 group-hover:scale-110 ${paso.colorIcono}`}>
                      <Icono className="h-5 w-5" strokeWidth={2.2} />
                    </span>
                    <span className="text-[15px] leading-tight font-extrabold text-foreground">
                      {paso.titulo}
                    </span>
                  </button>
                  {i < PASOS_FLUJO.length - 1 && (
                    <ChevronRight className="hidden h-5 w-5 shrink-0 text-white drop-shadow lg:block" strokeWidth={3} />
                  )}
                </div>
              );
            })}
          </div>

          <p className="mx-auto mt-3 max-w-2xl text-center text-xs font-semibold text-muted-foreground transition-all">
            <span className="inline-flex items-center gap-1.5 rounded-full border bg-card/90 px-3.5 py-1 shadow-xs">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              {PASOS_FLUJO[pasoActivo].detalle}
            </span>
          </p>
        </div>

        {/* TRÍO DE TARJETAS FLOTANTES: INFLUENCER VIRTUAL · REELS · PROYECTOS ACTIVOS */}
        <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-[1.05fr_1.08fr_1.02fr]">
          {/* TARJETA 1: ¿QUÉ ES CONTROL PREVIO? + INFLUENCER VIRTUAL */}
          <section
            id="que-es"
            className="relative flex flex-col justify-between overflow-visible rounded-[1.5rem] border bg-card/95 p-6 shadow-[0_18px_50px_rgba(25,35,85,0.08)] sm:flex-row sm:items-end sm:gap-3 lg:flex-col-reverse lg:items-stretch lg:justify-between"
          >
            <FondoContratos />
            <div className="relative mx-auto -mt-10 w-40 shrink-0 sm:mx-0 sm:-mt-14 sm:-mb-6 sm:-ml-6 sm:w-44 lg:mx-auto lg:mt-4 lg:-mb-6 lg:w-72">
              <svg viewBox="0 0 36 36" fill="none" aria-hidden className="pointer-events-none absolute top-14 -left-2 h-8 w-8 text-accent">
                <path d="M6 16L14 14M9 24L16 20M12 8L17 11" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
              <img
                src="/tigre-control-previo.png"
                alt="Tigre de Control Previo de traje, con los brazos cruzados y el sello de Control Previo en la solapa"
                className="animate-flotar relative z-10 w-full select-none drop-shadow-[0_14px_20px_rgba(20,30,75,0.22)]"
              />
              <button
                type="button"
                onClick={() => setReelAbierto(reels[0])}
                aria-label="Ver presentación del influencer virtual de Control Previo"
                className="absolute right-2 bottom-5 z-20 flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border-2 border-white bg-ink/90 text-white shadow-lg transition hover:scale-110 hover:bg-primary"
              >
                <Play className="ml-0.5 h-5 w-5 fill-current" />
              </button>
            </div>

            <div className="relative mt-3 sm:my-auto sm:mt-0 lg:my-0">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
                Tu guía en vivo
              </span>
              <h2 className="mt-2.5 text-2xl leading-tight font-extrabold tracking-tight">
                ¿Qué es Control Previo?
              </h2>
              <p className="mt-2.5 text-sm leading-6 text-muted-foreground">
                Una iniciativa tecnológica que genera confianza en las donaciones, pagos y la ejecución de proyectos de emergencia —como inundaciones, deslizamientos o terremotos— en Colombia.
              </p>
            </div>
          </section>

          {/* TARJETA 2: REELS: ASÍ FUNCIONA */}
          <section
            id="reels"
            className="flex flex-col justify-between rounded-[1.5rem] border bg-card/95 p-6 shadow-[0_18px_50px_rgba(25,35,85,0.08)]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Clapperboard className="h-4 w-4" strokeWidth={2.3} />
                </span>
                <h2 className="text-xl font-extrabold tracking-tight">Reels: así funciona</h2>
              </div>
              <Link href="/pildoras" className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
                Ver todos <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="-mx-1 mt-4 flex gap-3 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Reels">
              {reels.map((r, idx) => {
                const on = idx === actual;
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => { setCarrusel(idx); setAvance(0); }}
                    className="group flex w-16 shrink-0 cursor-pointer flex-col items-center gap-1.5"
                  >
                    <span className={`rounded-full p-[2.5px] transition ${on ? "bg-gradient-to-tr from-accent via-amber-400 to-primary" : "bg-border group-hover:bg-primary/40"}`}>
                      <span className="block rounded-full bg-card p-[2px]">
                        <img src={r.portada} alt="" className={`h-12 w-12 rounded-full object-cover transition ${on ? "" : "opacity-80 group-hover:opacity-100"}`} />
                      </span>
                    </span>
                    <span className={`w-full truncate text-center text-[10.5px] leading-tight font-bold ${on ? "text-foreground" : "text-muted-foreground"}`}>
                      {r.corto ?? r.titulo}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="group/reel relative mx-auto mt-3 aspect-[9/16] w-full max-w-[23rem] overflow-hidden rounded-2xl bg-slate-950 text-white shadow-[0_14px_30px_rgba(20,30,75,0.18)]">
              {reelActual.mp4 ? (
                <video
                  key={`video-${reelActual.id}`}
                  src={reelActual.mp4}
                  poster={reelActual.portada}
                  muted
                  autoPlay
                  playsInline
                  preload="metadata"
                  aria-hidden
                  onTimeUpdate={(e) => setAvance(e.currentTarget.currentTime / (e.currentTarget.duration || 1))}
                  onEnded={() => mover(1)}
                  className="absolute inset-0 h-full w-full object-contain"
                />
              ) : (
                <img key={`foto-${reelActual.id}`} src={reelActual.portada} alt={reelActual.titulo} className="absolute inset-0 h-full w-full object-cover" />
              )}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent" />

              <div className="absolute inset-x-3 top-3 flex gap-1">
                {reels.map((r, idx) => (
                  <span key={r.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
                    {idx < actual && <span className="block h-full w-full bg-white" />}
                    {idx === actual && reelActual.mp4 && (
                      <span className="block h-full bg-white transition-[width] duration-300 ease-linear" style={{ width: `${avance * 100}%` }} />
                    )}
                    {idx === actual && !reelActual.mp4 && (
                      <span
                        key={`${r.id}-${vuelta}`}
                        onAnimationEnd={() => { setCarrusel((c) => (c + 1) % reels.length); setVuelta((v) => v + 1); }}
                        className="animate-avance block h-full w-full origin-left bg-white group-hover/reel:[animation-play-state:paused]"
                      />
                    )}
                  </span>
                ))}
              </div>

              <span className="absolute top-6 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-bold backdrop-blur-xs">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                {reelActual.etiqueta}
              </span>

              <button type="button" aria-label="Reel anterior" onClick={() => mover(-1)}
                className="absolute top-1/2 left-2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/40 opacity-0 transition group-hover/reel:opacity-100 hover:bg-black/65 focus-visible:opacity-100">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Reel siguiente" onClick={() => mover(1)}
                className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/40 opacity-0 transition group-hover/reel:opacity-100 hover:bg-black/65 focus-visible:opacity-100">
                <ChevronRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setReelAbierto(reelActual)}
                aria-label={`Ver reel con sonido: ${reelActual.titulo}`}
                className="absolute right-3 bottom-3 inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-white pr-4 pl-3 text-xs font-extrabold text-primary shadow-xl transition hover:scale-105"
              >
                <Play className="h-4 w-4 fill-current" /> Ver con sonido
              </button>
            </div>

            <div key={reelActual.id} className="mt-3.5 animate-in fade-in slide-in-from-bottom-1 duration-500">
              <h3 className="text-[17px] leading-tight font-extrabold">{reelActual.titulo}</h3>
              <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{reelActual.subtitulo}</p>
            </div>
          </section>

          {/* TARJETA 3: PROYECTOS ACTIVOS */}
          <section className="flex flex-col rounded-[1.5rem] border bg-card/95 p-6 shadow-[0_18px_50px_rgba(25,35,85,0.08)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Layers className="h-4 w-4" strokeWidth={2.3} />
                </span>
                <h2 className="text-xl font-extrabold tracking-tight">Proyectos activos</h2>
              </div>
              <Link href="/transparencia" className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
                Ver todos <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="mt-4 space-y-2.5">
              {proyectosSlot}
            </div>

            <Link href="/proyectos" className="group relative mt-5 hidden min-h-48 flex-1 overflow-hidden rounded-2xl text-white lg:block">
              <img src="/relato-veeduria.jpg" alt="Vecinos revisando las cuentas de una obra" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" />
              <span className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/30 to-transparent" />
              <span className="absolute inset-x-4 bottom-4">
                <span className="block text-lg leading-tight font-extrabold">Mira cada proyecto en el mapa</span>
                <span className="mt-1 block text-xs text-white/80">Contrato, proveedor, avance y evidencia, sin crear cuenta.</span>
                <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-primary">
                  Ver proyectos <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </span>
            </Link>
          </section>
        </div>
      </div>

      {/* MODAL REPRODUCTOR DE REEL / INFLUENCER VIRTUAL */}
      {reelAbierto && (
        <ReelModal
          reel={reelAbierto}
          alCerrar={() => setReelAbierto(null)}
          alCambiar={(dir) => {
            const i = reels.findIndex((r) => r.id === reelAbierto.id);
            setReelAbierto(reels[(i + dir + reels.length) % reels.length]);
          }}
        />
      )}
    </div>
  );
}

function ReelModal({
  reel,
  alCerrar,
  alCambiar,
}: {
  reel: ReelItem;
  alCerrar: () => void;
  alCambiar: (dir: -1 | 1) => void;
}) {
  const [paso, setPaso] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reiniciar el paso al cambiar de reel
  useEffect(() => { setPaso(0); }, [reel.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") alCerrar();
      if (e.key === "ArrowRight") alCambiar(1);
      if (e.key === "ArrowLeft") alCambiar(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [alCerrar, alCambiar]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={reel.titulo}
      onClick={alCerrar}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex w-full max-w-sm flex-col overflow-hidden rounded-[2rem] border border-white/15 bg-slate-950 text-white shadow-2xl"
        style={reel.mp4 ? { maxWidth: "min(24rem, calc((100dvh - 2rem) * 9 / 16))" } : undefined}
      >
        <div className={`absolute inset-x-4 top-3 z-20 flex gap-1.5 ${reel.mp4 ? "hidden" : ""}`}>
          {reel.guion.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setPaso(i)}
              aria-label={`Paso ${i + 1}`}
              className="h-1 flex-1 cursor-pointer overflow-hidden rounded-full bg-white/25"
            >
              <span className={`block h-full rounded-full bg-accent transition-all duration-500 ${i <= paso ? "w-full" : "w-0"}`} />
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={alCerrar}
          aria-label="Cerrar"
          className="absolute top-6 right-4 z-20 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-black/50 text-white hover:bg-black/75"
        >
          <X className="h-4 w-4" />
        </button>

        {reel.mp4 ? (
          <video src={reel.mp4} poster={reel.portada} controls autoPlay playsInline className="aspect-[9/16] w-full bg-black object-contain" />
        ) : (
          <div className="relative aspect-[9/14] w-full overflow-hidden">
            <img src={reel.portada} alt={reel.titulo} className="h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/35 to-slate-950/40" />
            <div className="absolute inset-x-5 bottom-6 space-y-3">
              <span className="inline-block rounded-full bg-accent px-3 py-1 font-mono text-[10px] font-extrabold uppercase tracking-wider text-accent-foreground">
                {reel.etiqueta}
              </span>
              <h3 className="text-2xl leading-tight font-extrabold">{reel.titulo}</h3>
              <p className="rounded-2xl border border-white/15 bg-black/50 p-4 text-sm leading-6 text-white/95 backdrop-blur-md">
                {reel.guion[paso]}
              </p>
              <div className="flex items-center justify-between pt-1">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => (paso > 0 ? setPaso(paso - 1) : alCambiar(-1))}
                    className="inline-flex h-9 items-center gap-1 rounded-full border border-white/25 bg-white/10 px-3 text-xs font-bold hover:bg-white/20"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Anterior
                  </button>
                  <button
                    type="button"
                    onClick={() => (paso < reel.guion.length - 1 ? setPaso(paso + 1) : alCambiar(1))}
                    className="inline-flex h-9 items-center gap-1 rounded-full bg-white px-3.5 text-xs font-bold text-slate-950 hover:bg-white/90"
                  >
                    Siguiente <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                {reel.enlace && (
                  <Link
                    href={reel.enlace.href}
                    onClick={alCerrar}
                    className="text-xs font-bold text-accent underline underline-offset-4"
                  >
                    {reel.enlace.texto}
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const ESCENAS = [
  {
    foto: "/relato-sismo.jpg",
    alt: "Familia sonriendo frente a su casa reconstruida después de un sismo",
    tag: "Terremoto",
    titulo: "Cuando tiembla, la casa vuelve a levantarse.",
    texto: "El dinero para albergue y reconstrucción sale de un rubro con tope. Si no hay cupo, no se compromete.",
    checks: ["Cupo de albergues disponible", "Proveedor con RUT y RUES al día", "Precio dentro del techo de referencia"],
  },
  {
    foto: "/relato-inundacion.jpg",
    alt: "Brigada en lancha entregando agua y alimentos a una familia en casa palafítica",
    tag: "Inundación",
    titulo: "Cuando sube el agua, la ayuda llega en orden.",
    texto: "Agua y alimentación tienen su propio tope. Cada entrega se paga una sola vez, contra recibido firmado en el sitio.",
    checks: ["Factura única, sin CUFE repetido", "Recibido firmado en la entrega", "Pago solo con soporte"],
  },
  {
    foto: "/relato-veeduria.jpg",
    alt: "Vecinos revisando juntos las cuentas en un celular y una hoja impresa",
    tag: "Ciudadanía",
    titulo: "Y después, todos pueden revisar las cuentas.",
    texto: "El cuadre por rubro, los pagos y lo que se frenó quedan publicados. Quien reporta está protegido.",
    checks: ["Cuadre público por rubro", "Cada bloqueo con su regla", "Reportes sin exponer a nadie"],
  },
];

export function Relato() {
  return (
    <section id="impacto" aria-labelledby="impacto-titulo" className="bg-ink py-16 text-white md:py-24">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-accent">Antes, durante y después</p>
            <h2 id="impacto-titulo" className="mt-3 text-3xl leading-tight font-extrabold tracking-tight md:text-5xl">
              Así se cuida el dinero en cada emergencia.
            </h2>
          </div>
          <p className="max-w-sm text-sm leading-6 text-white/70">
            Ningún peso sale sin pasar por las mismas reglas, y todo lo que se decide queda a la vista.
          </p>
        </div>

        <ol className="mt-10 grid gap-5 md:grid-cols-3">
          {ESCENAS.map((e, i) => (
            <li key={e.tag} className="group flex flex-col overflow-hidden rounded-[1.5rem] border border-white/10 bg-white/[0.04]">
              <div className="relative aspect-[4/3] overflow-hidden">
                <img
                  src={e.foto}
                  alt={e.alt}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                />
                <span className="absolute inset-0 bg-gradient-to-t from-ink via-ink/10 to-transparent" />
                <span className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-full bg-black/50 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.18em]">
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[9px] text-accent-foreground">{i + 1}</span>
                  {e.tag}
                </span>
              </div>
              <div className="flex flex-1 flex-col p-6 pt-2">
                <h3 className="text-xl leading-snug font-extrabold md:text-2xl">{e.titulo}</h3>
                <p className="mt-2.5 text-sm leading-6 text-white/75">{e.texto}</p>
                <ul className="mt-5 space-y-2 border-t border-white/10 pt-5">
                  {e.checks.map((c) => (
                    <li key={c} className="flex items-center gap-2.5 text-sm font-semibold">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                        <Check className="h-3 w-3" strokeWidth={3} />
                      </span>
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const FAQS: [string, string][] = [
  [
    "¿Cómo evita Control Previo que el dinero se pierda o se pague dos veces?",
    "Cada pago pasa por control previo automático: valida el cupo del rubro, verifica el proveedor (RUT y RUES), compara precios contra techos de referencia y bloquea cualquier factura con CUFE repetido antes de girar.",
  ],
  [
    "¿Cualquier persona puede ver en qué se gastan las donaciones y recursos públicos?",
    "Sí. El tablero de transparencia es abierto y no requiere cuenta. Muestra cuánto se asignó a cada rubro, cuánto está comprometido, qué pagos se ejecutaron y cuáles fueron bloqueados junto con la regla que los frenó.",
  ],
  [
    "¿Qué pasa si reporto una irregularidad desde mi municipio?",
    "Tu reporte entra con radicado para seguimiento. Los datos personales nunca se publican y el contratista responde al hallazgo sin conocer la identidad de quien reportó.",
  ],
  [
    "¿Cómo me postulo como proveedor o contratista en una emergencia?",
    "Desde el acceso de Proveedores o Contratistas creas tu cuenta, validas tu documentación y puedes ver las licitaciones abiertas por rubro para enviar tu cotización.",
  ],
];

export function Preguntas() {
  const [abierta, setAbierta] = useState<number | null>(0);
  return (
    <div className="divide-y rounded-[1.5rem] border bg-card shadow-xs">
      {FAQS.map(([q, r], idx) => {
        const on = abierta === idx;
        return (
          <div key={q}>
            <button
              type="button"
              aria-expanded={on}
              onClick={() => setAbierta(on ? null : idx)}
              className="flex w-full cursor-pointer items-center justify-between gap-4 px-6 py-5 text-left font-bold transition hover:text-primary"
            >
              <span className="text-base md:text-lg">{q}</span>
              <ChevronDown className={`h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-300 ${on ? "rotate-180 text-primary" : ""}`} />
            </button>
            <div className={`grid transition-all duration-300 ease-out ${on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
              <div className="overflow-hidden">
                <p className="px-6 pb-5 text-sm leading-6 text-muted-foreground">{r}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Aparece({ children, retraso = 0, className = "" }: { children: ReactNode; retraso?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [entrando, setEntrando] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top <= window.innerHeight * 0.96) return;
    setEntrando(true);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting || entry.boundingClientRect.top <= window.innerHeight) {
          setEntrando(false);
          io.disconnect();
        }
      },
      { threshold: 0, rootMargin: "180px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const delay = Math.min(retraso, 140);
  return (
    <div
      ref={ref}
      className={`transition-transform duration-500 ease-out ${entrando ? "translate-y-4" : "translate-y-0"} ${className}`}
      style={{ transitionDelay: entrando ? "0ms" : `${delay}ms` }}
    >
      {children}
    </div>
  );
}
