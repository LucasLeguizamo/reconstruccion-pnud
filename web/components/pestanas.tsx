"use client";
// Pestañas accesibles (patrón WAI-ARIA tabs). La pestaña activa se refleja en el #hash: un enlace a #alertas la abre,
// y el refresco periódico del tablero no la pierde. Todos los paneles se renderizan en el servidor; solo se ocultan.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type Pestana = { id: string; etiqueta: string; cuenta?: number; alerta?: boolean; contenido: ReactNode };

export function Pestanas({ pestanas, etiqueta }: { pestanas: Pestana[]; etiqueta: string }) {
  const [activa, setActiva] = useState(pestanas[0]?.id ?? "");
  const botones = useRef<Record<string, HTMLButtonElement | null>>({});
  const ids = pestanas.map((p) => p.id).join(" ");

  useEffect(() => {
    const leer = (ir: boolean) => {
      const h = decodeURIComponent(location.hash.slice(1));
      if (!ids.split(" ").includes(h)) return;
      setActiva(h);
      if (ir) document.getElementById(`tab-${h}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    leer(true);
    const cambio = () => leer(true);
    window.addEventListener("hashchange", cambio);
    return () => window.removeEventListener("hashchange", cambio);
  }, [ids]);

  const elegir = (id: string, foco = false) => {
    setActiva(id);
    history.replaceState(null, "", `#${id}`);
    if (foco) botones.current[id]?.focus();
    botones.current[id]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const teclado = (ev: KeyboardEvent) => {
    const i = pestanas.findIndex((p) => p.id === activa);
    const ir = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: pestanas.length - 1 }[ev.key];
    if (ir === undefined) return;
    ev.preventDefault();
    elegir(pestanas[(ir + pestanas.length) % pestanas.length].id, true);
  };

  return (
    <div>
      <div role="tablist" aria-label={etiqueta} onKeyDown={teclado}
        className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {pestanas.map((p) => {
          const sel = p.id === activa;
          return (
            <button key={p.id} ref={(b) => { botones.current[p.id] = b; }} role="tab" id={`tab-${p.id}`} type="button"
              aria-selected={sel} aria-controls={`panel-${p.id}`} tabIndex={sel ? 0 : -1} onClick={() => elegir(p.id)}
              className={`-mb-px flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold transition-colors
                ${sel ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              {p.etiqueta}
              {p.cuenta !== undefined && (
                <span className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums leading-none
                  ${p.alerta && p.cuenta ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground"}`}>{p.cuenta}</span>
              )}
            </button>
          );
        })}
      </div>
      {pestanas.map((p) => (
        <div key={p.id} role="tabpanel" id={`panel-${p.id}`} aria-labelledby={`tab-${p.id}`} hidden={p.id !== activa} tabIndex={0}
          className="pt-5 outline-none">
          {p.contenido}
        </div>
      ))}
    </div>
  );
}
