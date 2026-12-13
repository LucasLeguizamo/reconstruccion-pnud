import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpenCheck, Building2, Eye, ShieldCheck } from "lucide-react";
import { usuariosDemo, usuarioActual } from "@/lib/sesion.ts";
import { q } from "@/lib/ch.ts";
import { aOperador } from "@/lib/roles-texto";
import { Ingreso } from "./formulario";

export const metadata = { title: "Ingresar para operar", robots: { index: false, follow: true } };

type SP = Record<string, string | string[] | undefined>;

const GARANTIAS = [
  { icono: ShieldCheck, titulo: "Tu rol se revisa en el servidor", texto: "Solo ves y firmas lo que te corresponde en cada emergencia." },
  { icono: BookOpenCheck, titulo: "Cada acción queda en el libro", texto: "Asignaciones, pagos y bloqueos quedan registrados con tu nombre." },
  { icono: Eye, titulo: "La ciudadanía mira contigo", texto: "Leer es público; operar exige usuario y PIN." },
];

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="grid min-h-dvh w-full bg-background lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="relative isolate flex min-h-64 flex-col overflow-hidden text-white lg:sticky lg:top-0 lg:h-dvh">
        <img src="/hero-comunidad.jpg" alt="" className="absolute inset-0 -z-10 h-full w-full object-cover" />
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-ink via-ink/70 to-ink/20" />
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-ink/60 to-transparent" />
        <div className="flex items-center justify-between p-6 lg:p-10">
          <Link href="/" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-primary shadow-lg">
              <ShieldCheck className="h-5 w-5" strokeWidth={2.4} />
            </span>
            <span className="leading-tight">
              <span className="block font-display text-[17px] font-extrabold tracking-tight">Control Previo</span>
              <span className="block text-[10px] font-semibold text-white/80">Transparencia en la Emergencia</span>
            </span>
          </Link>
          <Link href="/" className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 px-3.5 py-1.5 text-xs font-bold backdrop-blur transition hover:bg-white/20">
            <ArrowLeft className="h-3.5 w-3.5" /> Inicio
          </Link>
        </div>
        <div className="mt-auto max-w-xl p-6 pt-0 lg:p-12">
          <p className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.12em] text-accent-foreground">Espacio de trabajo</p>
          <h2 className="mt-4 font-display text-3xl font-extrabold leading-[1.08] tracking-tight sm:text-4xl lg:text-5xl">
            Cada peso de la emergencia, revisado antes del giro.
          </h2>
          <ul className="mt-8 hidden gap-5 lg:grid">
            {GARANTIAS.map((g) => (
              <li key={g.titulo} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/12 ring-1 ring-white/20">
                  <g.icono className="h-5 w-5 text-accent" />
                </span>
                <span>
                  <span className="block text-sm font-bold">{g.titulo}</span>
                  <span className="block text-[13px] leading-snug text-white/75">{g.texto}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <section className="flex items-start justify-center px-5 py-10 sm:px-10 lg:items-center lg:py-12">
        <div className="w-full max-w-[520px]">
          <Suspense fallback={<Cargando />}>
            <Panel searchParams={searchParams} />
          </Suspense>
          <p className="mt-8 border-t pt-6 text-sm text-muted-foreground">
            ¿Solo quieres mirar? <Link href="/transparencia" className="font-bold text-primary underline-offset-4 hover:underline">Sigue los proyectos sin ingresar</Link>
          </p>
        </div>
      </section>
    </main>
  );
}

function Cargando() {
  return (
    <div className="grid gap-3" aria-label="Cargando">
      <div className="h-11 animate-pulse rounded-xl bg-muted" />
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-muted/70" />)}
    </div>
  );
}

const PERFILES = {
  empresa: {
    titulo: "Proveedor o contratista",
    texto: "Registra tu empresa con RUT y Cámara de Comercio, postúlate a convocatorias y gestiona tus proyectos.",
    imagen: "/perfil-empresa.jpg",
    alt: "Contratista con casco y tableta junto a un proveedor que descarga agua de un camión",
    puntos: ["Registro con autollenado", "Estado de tu empresa", "Proyectos, cotizaciones y facturas"],
    roles: new Set(["PROVEEDOR", "CONTRATISTA"]),
    destino: "/empresa",
  },
  revisora: {
    titulo: "Entidad revisora",
    texto: "PNUD, UNGRD y Contraloría: validan empresas, revisan proyectos y deciden antes de cada pago.",
    imagen: "/perfil-revisora.jpg",
    alt: "Funcionarios revisando documentos y un tablero en un computador",
    puntos: ["Empresas por estado", "Revisión de proyectos", "Alertas con justificación"],
    roles: new Set(["COORDINADOR", "APROBADOR", "REVISOR_COMPRAS", "RECEPTOR", "PAGADOR", "SUPERVISOR", "COMUNICACIONES", "CONTROL"]),
    destino: "/tenant/panel",
  },
} as const;

async function Panel({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const perfil = (Array.isArray(sp.perfil) ? sp.perfil[0] : sp.perfil) as keyof typeof PERFILES | undefined;
  const volver = (Array.isArray(sp.volver) ? sp.volver[0] : sp.volver) || "";
  const conVolver = (p: string) => `/login?perfil=${p}${volver ? `&volver=${encodeURIComponent(volver)}` : ""}`;

  if (!perfil || !(perfil in PERFILES)) {
    return (
      <div>
        <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-[2.1rem]">¿Cómo quieres ingresar?</h1>
        <p className="mt-2 text-[15px] leading-6 text-muted-foreground">Cada perfil ve solo lo que le corresponde.</p>
        <div className="mt-7 grid gap-4">
          {(Object.keys(PERFILES) as (keyof typeof PERFILES)[]).map((k) => {
            const p = PERFILES[k];
            return (
              <Link key={k} href={conVolver(k)}
                className="group grid overflow-hidden rounded-3xl border bg-card shadow-[0_10px_30px_rgba(25,35,85,0.06)] transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_18px_40px_rgba(25,35,85,0.12)] sm:grid-cols-[180px_1fr]">
                <span className="relative block h-40 overflow-hidden sm:h-full">
                  <img src={p.imagen} alt={p.alt} className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" />
                </span>
                <span className="flex flex-col p-5">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-display text-xl font-extrabold tracking-tight">{p.titulo}</span>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition group-hover:translate-x-0.5">
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  </span>
                  <span className="mt-1.5 text-sm leading-snug text-muted-foreground">{p.texto}</span>
                  <span className="mt-3 flex flex-wrap gap-1.5">
                    {p.puntos.map((x) => <span key={x} className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-bold text-primary">{x}</span>)}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    );
  }

  const p = PERFILES[perfil];
  let usuarios: Awaited<ReturnType<typeof usuariosDemo>> = [];
  let actual: Awaited<ReturnType<typeof usuarioActual>> = null;
  try {
    [usuarios, actual] = await Promise.all([usuariosDemo(), usuarioActual()]);
  } catch {
    return <p role="alert" className="rounded-xl border-l-4 border-destructive bg-destructive/10 p-4 text-sm">No se pudo leer los usuarios. Vuelve a cargar en un momento.</p>;
  }
  // Un solo usuario por perfil: la coordinación de PNUD y la empresa habilitada con RUT y Cámara de Comercio cargados.
  const [elegido] = await q<{ id: string }>(perfil === "revisora"
    ? `SELECT usuario_id AS id FROM usuarios_entidad_vigente WHERE entidad = 'PNUD'
         AND usuario_id IN (SELECT usuario_id FROM roles_vigentes(a_fecha = now64(3)) WHERE rol = 'COORDINADOR') ORDER BY usuario_id LIMIT 1`
    : `SELECT usuario_id AS id FROM empresas_registro FINAL WHERE estado = 'HABILITADA' AND rut_sha256 != '' AND camara_sha256 != ''
         ORDER BY ts DESC LIMIT 1`);
  const [ent] = elegido ? await q<{ entidad: string; nit: string }>(
    `SELECT entidad, nit FROM usuarios_entidad_vigente WHERE usuario_id = {u:String}`, { u: elegido.id }) : [];
  const operadores = usuarios
    .filter((u) => u.id === elegido?.id && u.roles.some((r) => p.roles.has(r.rol)))
    .map((u) => aOperador(u, ent && (ent.nit ? `NIT ${ent.nit}` : ent.entidad)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  return (
    <div>
      <Link href="/login" className="inline-flex items-center gap-1.5 text-sm font-bold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Cambiar perfil
      </Link>
      <div className="mt-4 flex items-center gap-4">
        <img src={p.imagen} alt="" className="h-14 w-14 rounded-2xl object-cover shadow-sm" />
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">Ingreso · {p.titulo}</h1>
          <p className="text-sm text-muted-foreground">Elige tu usuario y confirma con tu PIN.</p>
        </div>
      </div>
      {perfil === "empresa" && (
        <Link href="/login/registro" className="mt-5 flex items-center gap-3 rounded-2xl border border-dashed border-primary/40 bg-primary/5 p-4 transition hover:bg-primary/10">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Building2 className="h-5 w-5" /></span>
          <span className="flex-1 text-sm"><span className="block font-bold">¿Empresa nueva? Regístrate</span><span className="text-muted-foreground">Sube RUT y Cámara de Comercio: llenamos el formulario por ti.</span></span>
          <ArrowRight className="h-4 w-4 text-primary" />
        </Link>
      )}
      <div className="mt-6">
        <Ingreso operadores={operadores} actual={actual?.id ?? null} volver={volver || p.destino} />
      </div>
    </div>
  );
}
