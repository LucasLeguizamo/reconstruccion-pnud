"use client";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Eye, EyeOff, Loader2, LockKeyhole, Search } from "lucide-react";
import { entrar } from "./acciones";
import { iniciales, type Operador } from "@/lib/roles-texto";

const TONOS = [
  "from-primary to-civic",
  "from-civic to-success",
  "from-ink to-primary",
  "from-warning to-destructive",
  "from-success to-civic",
];
const tono = (id: string) => TONOS[[...id].reduce((s, c) => s + c.charCodeAt(0), 0) % TONOS.length];

export function Ingreso({ operadores, actual, volver }: { operadores: Operador[]; actual: string | null; volver: string }) {
  const [r, accion, pendiente] = useActionState(entrar, null);
  const [buscar, setBuscar] = useState("");
  const [rol, setRol] = useState<string | null>(null);
  const [elegido, setElegido] = useState<string | null>(null);
  const [ver, setVer] = useState(false);
  const pin = useRef<HTMLInputElement>(null);

  const roles = useMemo(() => {
    const m = new Map<string, string>();
    operadores.forEach((o) => o.roles.forEach((x) => m.set(x.codigo, x.nombre)));
    return [...m].sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [operadores]);

  const visibles = useMemo(() => {
    const t = buscar.trim().toLocaleLowerCase("es");
    return operadores.filter((o) =>
      (!rol || o.roles.some((x) => x.codigo === rol)) &&
      (!t || o.nombre.toLocaleLowerCase("es").includes(t) || o.id.includes(t) || o.roles.some((x) => x.nombre.toLocaleLowerCase("es").includes(t))));
  }, [operadores, buscar, rol]);

  const sel = operadores.find((o) => o.id === elegido) ?? null;

  useEffect(() => { if (elegido) pin.current?.focus(); }, [elegido]);

  return (
    <form action={accion} className="grid gap-4">
      <input type="hidden" name="usuario" value={elegido ?? ""} />
      <input type="hidden" name="volver" value={volver} />

      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Busca por nombre o rol"
          aria-label="Buscar usuario"
          className="h-12 w-full rounded-xl border border-input bg-card pl-10 pr-3.5 text-[15px] shadow-xs outline-none transition placeholder:text-muted-foreground/60 focus:border-primary focus:ring-4 focus:ring-primary/15" />
      </div>

      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Filtrar por rol">
        {[[null, "Todos"] as const, ...roles].map(([c, n]) => (
          <button key={c ?? "todos"} type="button" onClick={() => setRol(c)} aria-pressed={rol === c}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${rol === c ? "bg-foreground text-background" : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground"}`}>
            {n}
          </button>
        ))}
      </div>

      <div role="radiogroup" aria-label="Usuario" className="grid max-h-[min(23rem,45vh)] gap-2 overflow-y-auto overscroll-contain rounded-2xl p-0.5">
        {visibles.length === 0 && <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">Nadie coincide con esa búsqueda.</p>}
        {visibles.map((o) => {
          const on = o.id === elegido;
          return (
            <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => setElegido(o.id)}
              className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${on ? "border-primary bg-primary/[0.06] ring-2 ring-primary/20" : "border-border bg-card hover:border-primary/40 hover:shadow-sm"}`}>
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-sm font-bold text-white ${tono(o.id)}`}>{iniciales(o.nombre)}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-[15px] font-bold">{o.nombre}</span>
                  {o.entidad && <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[11px] font-extrabold text-primary-foreground">{o.entidad}</span>}
                  {actual === o.id && <span className="shrink-0 rounded-full bg-success/12 px-2 py-0.5 text-[10px] font-bold text-success">Sesión actual</span>}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {o.roles.slice(0, 2).map((x) => x.nombre).join(" · ")}{o.roles.length > 2 ? ` · +${o.roles.length - 2}` : ""}
                  <span className="text-muted-foreground/60"> — {o.alcance}</span>
                </span>
              </span>
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition ${on ? "border-primary bg-primary text-white" : "border-border"}`}>
                {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              </span>
            </button>
          );
        })}
      </div>

      <div className={`grid transition-all duration-300 ease-out ${sel ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`} aria-hidden={!sel}>
        <div className="overflow-hidden">
          <div className="grid gap-3 rounded-2xl border bg-card p-4 shadow-sm">
            <label htmlFor="pin" className="text-sm font-semibold">PIN de <span className="text-primary">{sel?.nombre ?? ""}</span></label>
            <p className="-mt-1 text-sm font-bold text-muted-foreground">(PIN DEMO: 1234)</p>
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input ref={pin} id="pin" type={ver ? "text" : "password"} name="pin" inputMode="numeric" autoComplete="off" required={!!sel} defaultValue="1234"
                disabled={!sel} tabIndex={sel ? 0 : -1} placeholder="••••"
                className="h-12 w-full rounded-xl border border-input bg-background pl-10 pr-11 text-lg tracking-[0.3em] outline-none transition placeholder:tracking-[0.3em] placeholder:text-muted-foreground/40 focus:border-primary focus:ring-4 focus:ring-primary/15" />
              <button type="button" onClick={() => setVer((v) => !v)} tabIndex={sel ? 0 : -1} aria-label={ver ? "Ocultar PIN" : "Mostrar PIN"}
                className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
                {ver ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {r?.error && <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm font-semibold text-destructive">{r.error}</p>}
            <button disabled={!sel || pendiente}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-[15px] font-bold text-primary-foreground shadow-lg shadow-primary/25 transition hover:-translate-y-px hover:brightness-110 disabled:pointer-events-none disabled:opacity-50">
              {pendiente ? <><Loader2 className="h-4 w-4 animate-spin" /> Verificando…</> : <>Entrar <ArrowRight className="h-4 w-4" /></>}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
