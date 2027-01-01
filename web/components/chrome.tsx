"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell, Building2, Siren, Clapperboard, Eye, FolderKanban, Gauge, HandCoins, HardHat, Inbox, LayoutDashboard, ListChecks, LogIn, Landmark, MapPinned, Menu,
  MessageSquareText, MessageSquareWarning, RefreshCw, PieChart, Scale, ScrollText, Search, ShieldCheck, Truck, UserCheck, Wallet, X,
} from "lucide-react";

type Item = { href: string; etiqueta: string; icono: typeof Eye };

type Grupo = { titulo: string; items: Item[] };
type Perfil = "publico" | "proveedor" | "contratista" | "revisor";

// Cada perfil ve solo sus módulos; leer lo público (transparencia) queda para todos.
const MENUS: Record<Perfil, Grupo[]> = {
  publico: [
    { titulo: "Ciudadanía", items: [
      { href: "/bogota", etiqueta: "Contratos de Bogotá", icono: Landmark },
      { href: "/proyectos", etiqueta: "Proyectos", icono: MapPinned },
      { href: "/pqrs", etiqueta: "PQRS", icono: MessageSquareText },
      { href: "/ciudadano/reportes", etiqueta: "Aportar evidencia", icono: MessageSquareWarning },
      { href: "/ciudadano/registro", etiqueta: "Cuenta de veeduría", icono: UserCheck },
      { href: "/pildoras", etiqueta: "Píldoras", icono: Clapperboard },
    ] },
    { titulo: "Control", items: [
      { href: "/", etiqueta: "Inicio", icono: LayoutDashboard },
      { href: "/transparencia", etiqueta: "Transparencia", icono: Eye },
      { href: "/auditoria", etiqueta: "Auditoría de contratos", icono: Gauge },
      { href: "/observacion", etiqueta: "Urgencia manifiesta", icono: Siren },
    ] },
    { titulo: "Cuenta", items: [
      { href: "/login", etiqueta: "Ingresar", icono: LogIn },
      { href: "/login/registro", etiqueta: "Registrar empresa", icono: Building2 },
    ] },
  ],
  proveedor: [
    { titulo: "Mi espacio", items: [
      { href: "/empresa", etiqueta: "Mi empresa", icono: Building2 },
      { href: "/providers", etiqueta: "Convocatorias", icono: Truck },
    ] },
    { titulo: "Público", items: [
      { href: "/bogota", etiqueta: "Contratos de Bogotá", icono: Landmark },
      { href: "/transparencia", etiqueta: "Transparencia", icono: Eye },
      { href: "/proyectos", etiqueta: "Proyectos", icono: MapPinned },
      { href: "/", etiqueta: "Inicio", icono: LayoutDashboard },
    ] },
  ],
  contratista: [
    { titulo: "Mi espacio", items: [
      { href: "/empresa", etiqueta: "Mi empresa", icono: Building2 },
      { href: "/contractors/proyectos", etiqueta: "Mis proyectos", icono: FolderKanban },
      { href: "/contractors", etiqueta: "Solicitudes de gasto", icono: HardHat },
    ] },
    { titulo: "Público", items: [
      { href: "/bogota", etiqueta: "Contratos de Bogotá", icono: Landmark },
      { href: "/transparencia", etiqueta: "Transparencia", icono: Eye },
      { href: "/proyectos", etiqueta: "Proyectos", icono: MapPinned },
      { href: "/", etiqueta: "Inicio", icono: LayoutDashboard },
    ] },
  ],
  revisor: [
    { titulo: "Ciudadanía", items: [
      { href: "/bogota", etiqueta: "Contratos de Bogotá", icono: Landmark },
      { href: "/proyectos", etiqueta: "Proyectos", icono: MapPinned },
      { href: "/ciudadano/reportes", etiqueta: "Reportes", icono: MessageSquareWarning },
      { href: "/pildoras", etiqueta: "Píldoras", icono: Clapperboard },
      { href: "/", etiqueta: "Inicio", icono: LayoutDashboard },
    ] },
    { titulo: "Revisión", items: [
      { href: "/tenant/panel", etiqueta: "Panel validador", icono: ShieldCheck },
      { href: "/tenant/empresas", etiqueta: "Proveedores y contratistas", icono: Building2 },
      { href: "/tenant/proyectos", etiqueta: "Solicitud de proyecto", icono: FolderKanban },
      { href: "/tenant/controles", etiqueta: "Controles", icono: ListChecks },
      { href: "/tenant/sincronizacion", etiqueta: "Sincronización SECOP", icono: RefreshCw },
      { href: "/tenant/panel?v=bitacora", etiqueta: "Bitácora", icono: ScrollText },
      { href: "/auditoria", etiqueta: "Auditoría de contratos", icono: Gauge },
      { href: "/observacion", etiqueta: "Urgencia manifiesta", icono: Siren },
      { href: "/tenant/pqrs", etiqueta: "PQRS ciudadanas", icono: Inbox },
      { href: "/pqr", etiqueta: "PQR a la Contraloría", icono: Scale },
    ] },
    { titulo: "Gestión", items: [
      { href: "/tenant/rubros", etiqueta: "Rubros y topes", icono: PieChart },
      { href: "/tenant/presupuesto", etiqueta: "Presupuesto", icono: Wallet },
      { href: "/tenant/donaciones", etiqueta: "Donaciones", icono: HandCoins },
      { href: "/transparencia", etiqueta: "Transparencia", icono: Eye },
    ] },
  ],
};

function perfilDe(roles: string[]): Perfil {
  if (roles.some((r) => r !== "PROVEEDOR" && r !== "CONTRATISTA")) return "revisor";
  if (roles.includes("CONTRATISTA")) return "contratista";
  if (roles.includes("PROVEEDOR")) return "proveedor";
  return "publico";
}

function usePerfil(path: string): Perfil {
  const [perfil, setPerfil] = useState<Perfil>("publico");
  useEffect(() => {
    let vivo = true;
    fetch("/api/yo", { cache: "no-store" }).then((r) => r.json()).then((d: { roles: string[] }) => { if (vivo) setPerfil(perfilDe(d.roles)); }).catch(() => {});
    return () => { vivo = false; };
  }, [path]);
  return perfil;
}

const TITULOS: [string, string][] = [
  ["/tenant/panel", "Panel validador"],
  ["/tenant/empresas", "Proveedores y contratistas"],
  ["/tenant/proyectos", "Solicitud de proyecto"],
  ["/tenant/controles", "Controles sobre validadores"],
  ["/tenant/sincronizacion", "Sincronización con SECOP"],
  ["/tenant/rubros", "Rubros y topes"],
  ["/contractors/proyectos", "Mis proyectos"],
  ["/empresa", "Mi empresa"],
  ["/tenant/presupuesto", "Presupuesto"],
  ["/tenant/donaciones", "Donaciones"],
  ["/tenant/pqrs", "PQRS ciudadanas"],
  ["/tenant", "Validadores"],
  ["/contractors", "Contratistas"],
  ["/providers", "Proveedores"],
  ["/bogota", "Contratos de Bogotá"],
  ["/transparencia", "Transparencia"],
  ["/ciudadano/reportes", "Reportes ciudadanos"],
  ["/ciudadano/registro", "Registro ciudadano"],
  ["/ciudadano/login", "Ciudadanía"],
  ["/login/registro", "Registro de empresa"],
  ["/login", "Ingreso"],
  ["/pildoras/guion", "Guion de píldora"],
  ["/pildoras", "Píldoras"],
  ["/cuadre", "Cuadre"],
  ["/factura", "Factura y pago"],
  ["/proveedores", "Proveedores"],
  ["/parametros", "Parámetros"],
  ["/observacion", "Urgencia manifiesta"],
  ["/auditoria", "Auditoría de contratos"],
  ["/pqrs", "PQRS"],
  ["/proyectos", "Proyectos"],
  ["/pqr", "PQR a la Contraloría"],
  ["/", "Inicio"],
];

function tituloDe(path: string) {
  const hit = TITULOS.find(([p]) => path === p || (p !== "/" && path.startsWith(p)));
  return hit?.[1] ?? "Control Previo";
}

function activo(path: string, href: string) {
  if (href === "/" || href === "/login" || href === "/contractors") return path === href;
  return path === href || path.startsWith(`${href}/`);
}

function Marca({ claro = false, sub = "Control del gasto" }: { claro?: boolean; sub?: string }) {
  return (
    <Link href="/" className="flex items-center gap-3" aria-label="Inicio">
      <img src="/logo.png" alt="" width={40} height={40} className={`h-10 w-10 shrink-0 ${claro ? "rounded-xl bg-white/95 p-1 shadow-sm" : ""}`} />
      <span className="leading-tight">
        <span className="block font-display text-[17px] font-extrabold tracking-tight">Control Previo</span>
        <span className={`block text-[10px] font-semibold ${claro ? "text-white/85" : "text-muted-foreground"}`}>{sub}</span>
      </span>
    </Link>
  );
}

function Navegacion({ path, perfil, alElegir }: { path: string; perfil: Perfil; alElegir?: () => void }) {
  const [buscar, setBuscar] = useState("");
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const atajo = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") { ev.preventDefault(); campo.current?.focus(); }
    };
    window.addEventListener("keydown", atajo);
    return () => window.removeEventListener("keydown", atajo);
  }, []);
  const filtro = buscar.trim().toLowerCase();
  const grupos = MENUS[perfil].map((g) => ({ ...g, items: g.items.filter((it) => !filtro || it.etiqueta.toLowerCase().includes(filtro)) })).filter((g) => g.items.length);
  return (
    <>
      <label className="relative block">
        <span className="sr-only">Buscar en el menú</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input ref={campo} value={buscar} onChange={(ev) => setBuscar(ev.target.value)} placeholder="Buscar"
          className="h-10 w-full rounded-xl border border-sidebar-border/70 bg-card pr-14 pl-9 text-[13px] shadow-xs outline-none placeholder:text-muted-foreground/70 focus:border-primary focus:ring-4 focus:ring-primary/10" />
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-md border bg-muted px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted-foreground">⌘K</kbd>
      </label>
      <nav className="-mx-1 flex flex-1 flex-col gap-5 overflow-y-auto px-1" aria-label="Secciones">
        {grupos.map((g) => (
          <div key={g.titulo}>
            <p className="px-2.5 pb-1.5 text-[11px] font-semibold text-muted-foreground/80">{g.titulo}</p>
            <div className="grid gap-0.5">
              {g.items.map((it) => {
                const on = activo(path, it.href);
                return (
                  <Link
                    key={it.href}
                    href={it.href}
                    aria-current={on ? "page" : undefined}
                    onClick={alElegir}
                    className={`group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] font-semibold transition ${on ? "bg-card text-primary shadow-[0_1px_2px_rgba(20,30,70,0.06),0_6px_16px_-8px_rgba(20,30,70,0.25)] ring-1 ring-sidebar-border/70" : "text-sidebar-foreground/75 hover:bg-card/70 hover:text-sidebar-foreground"}`}
                  >
                    <it.icono className={`h-[18px] w-[18px] shrink-0 ${on ? "text-primary" : "text-sidebar-foreground/55 group-hover:text-sidebar-foreground/80"}`} strokeWidth={2} />
                    <span className="truncate">{it.etiqueta}</span>
                    {on && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
        {!grupos.length && <p className="px-2.5 text-xs text-muted-foreground">Nada coincide con «{buscar}».</p>}
      </nav>
    </>
  );
}

export function Chrome({ sesion, children }: { sesion: ReactNode; children: ReactNode }) {
  const path = usePathname();
  const [abierto, setAbierto] = useState(false);
  const titulo = tituloDe(path);
  const portada = path === "/";
  const perfil = usePerfil(path);

  const [sobreFoto, setSobreFoto] = useState(true);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- cerrar el menú al cambiar de ruta
  useEffect(() => { setAbierto(false); }, [path]);

  useEffect(() => {
    if (!portada) return;
    const medir = () => setSobreFoto(window.scrollY < 180);
    medir();
    window.addEventListener("scroll", medir, { passive: true });
    window.addEventListener("hashchange", medir);
    return () => {
      window.removeEventListener("scroll", medir);
      window.removeEventListener("hashchange", medir);
    };
  }, [portada]);

  if (portada) {
    const anclas: [string, string][] = [
      ["#bogota", "Bogotá"],
      ["#que-es", "¿Qué es?"],
      ["#proyectos", "Proyectos"],
      ["#impacto", "Impacto"],
      ["#reels", "Reels"],
      ["#al-dia", "Al día"],
      ["#preguntas", "Preguntas"],
    ];
    return (
      <>
        <header className={`fixed inset-x-0 top-0 z-40 transition-colors duration-200 ${sobreFoto ? "bg-gradient-to-b from-slate-950/65 via-slate-950/25 to-transparent text-white" : "border-b bg-card/95 text-foreground shadow-xs backdrop-blur-md"}`}>
          <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 md:px-8">
            <Marca claro={sobreFoto} sub="Transparencia en la Emergencia" />
            <nav aria-label="En esta página" className="mx-auto hidden items-center gap-7 lg:flex">
              {anclas.map(([href, texto]) => (
                <a key={href} href={href} className={`text-[13px] font-semibold transition-opacity hover:opacity-100 ${sobreFoto ? "text-white/90 hover:text-accent" : "text-foreground/80 hover:text-primary"}`}>
                  {texto}
                </a>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2.5 lg:ml-0">
              <Link href="/transparencia" className="hidden h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground shadow-sm transition hover:brightness-110 sm:inline-flex">
                <Bell className="h-3.5 w-3.5" /> Seguir proyectos
              </Link>
              {sesion}
              <button type="button" aria-expanded={abierto} aria-controls="menu-principal" onClick={() => setAbierto(true)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold shadow-sm transition ${sobreFoto ? "border-white/40 bg-white/10 backdrop-blur hover:bg-white/20" : "bg-card hover:bg-secondary"}`}>
                <Menu className="h-4 w-4" /> Menú
              </button>
            </div>
          </div>
        </header>
        {abierto && <Cajon path={path} perfil={perfil} onClose={() => setAbierto(false)} />}
        {children}
      </>
    );
  }

  if (path === "/login") return <>{children}</>;

  return (
    <div className="flex min-h-dvh w-full">
      <aside className="sticky top-0 hidden h-dvh w-[264px] shrink-0 flex-col gap-4 border-r border-sidebar-border/60 bg-sidebar px-3.5 py-5 md:flex">
        <div className="px-1.5 pb-1"><Marca /></div>
        <Navegacion path={path} perfil={perfil} />
        <div className="rounded-2xl border border-sidebar-border/70 bg-card p-3.5 shadow-xs">
          <p className="flex items-center gap-2 text-[13px] font-extrabold"><ShieldCheck className="h-4 w-4 text-primary" /> Control antes del giro</p>
          <p className="mt-1 text-[11.5px] leading-snug text-muted-foreground">Cada pago se revisa contra el cupo, el proveedor y la factura.</p>
          <Link href="/transparencia" className="mt-3 flex h-9 items-center justify-center gap-1.5 rounded-xl bg-ink text-[12.5px] font-bold text-ink-foreground transition hover:brightness-110">
            <Eye className="h-4 w-4" /> Ver tablero público
          </Link>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b bg-card/85 px-4 backdrop-blur-md md:px-8">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-muted-foreground">Control Previo</p>
            <p className="truncate font-display text-[17px] font-extrabold leading-tight tracking-tight">{titulo}</p>
          </div>
          <div className="ml-auto flex items-center gap-2.5">
            <span className="hidden items-center gap-2 rounded-full bg-success/10 px-3 py-1.5 text-xs font-bold text-success sm:inline-flex">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
              </span>
              En vivo
            </span>
            {sesion}
            <button type="button" aria-expanded={abierto} aria-controls="menu-principal" onClick={() => setAbierto(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border bg-card md:hidden">
              <Menu className="h-4 w-4" />
              <span className="sr-only">Menú</span>
            </button>
          </div>
        </header>
        {children}
      </div>
      {abierto && <Cajon path={path} perfil={perfil} onClose={() => setAbierto(false)} />}
    </div>
  );
}

function Cajon({ path, perfil, onClose }: { path: string; perfil: Perfil; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-ink/40 animate-in fade-in duration-200" onClick={onClose}>
      <div id="menu-principal" role="dialog" aria-label="Menú principal" className="flex h-full w-[min(100%,290px)] flex-col gap-4 border-r bg-sidebar px-4 py-5 shadow-2xl animate-in slide-in-from-left duration-200" onClick={(ev) => ev.stopPropagation()}>
        <div className="flex items-center justify-between">
          <Marca />
          <button type="button" aria-label="Cerrar" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full border bg-card">
            <X className="h-4 w-4" />
          </button>
        </div>
        <Navegacion path={path} perfil={perfil} alElegir={onClose} />
      </div>
    </div>
  );
}
