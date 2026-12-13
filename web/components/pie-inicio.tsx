import Link from "next/link";
import { ArrowUpRight, ShieldCheck } from "lucide-react";
import { REDES } from "@/components/redes";

const COLUMNAS: { titulo: string; enlaces: [string, string][] }[] = [
  {
    titulo: "Explora",
    enlaces: [
      ["Proyectos y contratos", "/proyectos"],
      ["Tablero público", "/transparencia"],
      ["Reels: así funciona", "/#reels"],
      ["Al día con el influencer", "/#al-dia"],
    ],
  },
  {
    titulo: "Participa",
    enlaces: [
      ["Hacer un reporte", "/ciudadano/reportes"],
      ["Seguir mi radicado", "/ciudadano/reportes?v=seguimiento"],
      ["Radicar una PQRS", "/pqrs"],
      ["Preguntas frecuentes", "/#preguntas"],
    ],
  },
  {
    titulo: "Entidades y empresas",
    enlaces: [
      ["Validadores PNUD y UNGRD", "/tenant"],
      ["Contratistas", "/login?volver=/contractors"],
      ["Proveedores", "/login?volver=/providers"],
      ["Crear mi cuenta", "/login/registro"],
    ],
  },
];

export function PieInicio() {
  return (
    <footer className="bg-ink text-white">
      <div className="mx-auto max-w-7xl px-5 pt-16 pb-8 md:px-8">
        <div className="grid gap-12 lg:grid-cols-[1.2fr_2fr]">
          <div>
            <Link href="/" className="inline-flex items-center gap-3" aria-label="Inicio">
              <img src="/logo.png" alt="" width={44} height={44} className="h-11 w-11 rounded-xl bg-white p-1" />
              <span className="leading-tight">
                <span className="block font-display text-xl font-extrabold tracking-tight">Control Previo</span>
                <span className="block text-[11px] font-semibold text-white/70">Transparencia en la Emergencia</span>
              </span>
            </Link>
            <p className="mt-5 max-w-sm text-sm leading-6 text-white/75">
              Cada peso de la emergencia se valida antes de pagarse y queda en un libro público que no se borra.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-semibold text-white/60">Síguenos en</span>
              {REDES.map(({ red, url, Logo, clase }) => {
                const contenido = (
                  <>
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full ${clase}`}>
                      <Logo className="h-4 w-4" />
                    </span>
                    {red}
                  </>
                );
                const estilo = "inline-flex items-center gap-2 rounded-full bg-white/10 py-1 pr-3.5 pl-1 text-xs font-bold";
                return url ? (
                  <a key={red} href={url} target="_blank" rel="noopener noreferrer" className={`${estilo} transition hover:bg-white/20`}>{contenido}</a>
                ) : (
                  <span key={red} className={estilo}>{contenido}</span>
                );
              })}
            </div>
          </div>

          <nav aria-label="Pie de página" className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {COLUMNAS.map((c) => (
              <div key={c.titulo}>
                <p className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-accent">{c.titulo}</p>
                <ul className="mt-4 space-y-2.5">
                  {c.enlaces.map(([texto, href]) => (
                    <li key={href}>
                      <Link href={href} className="text-sm text-white/80 transition hover:text-white hover:underline hover:underline-offset-4">
                        {texto}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="mt-12 flex flex-col gap-4 rounded-2xl border border-white/10 bg-white/5 p-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-3 text-sm text-white/80">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            Los datos personales de quien reporta nunca se publican. Una alerta es una señal para revisar, no una condena.
          </p>
          <Link href="/transparencia" className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full bg-white px-4 py-2 text-xs font-bold text-primary sm:self-auto">
            Ver el tablero público <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="mt-8 flex flex-col gap-2 border-t border-white/10 pt-6 text-xs text-white/55 sm:flex-row sm:items-center sm:justify-between">
          <p>Control Previo · GovTech Hackathon 2026 · PNUD y UNGRD</p>
          <p>Datos de contratación pública de SECOP II · Colombia</p>
        </div>
      </div>
    </footer>
  );
}
