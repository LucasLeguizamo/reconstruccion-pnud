// Gráficas en SVG puro (sin dependencias): se pintan en el servidor y se leen igual en un proyector y en un celular.
import type { ReactNode } from "react";

export const COLORES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "oklch(0.62 0.17 305)", "oklch(0.7 0.13 40)"];

// Curva suave (Catmull-Rom a Bézier) por una lista de puntos.
function curva(p: [number, number][]) {
  if (p.length < 2) return p.length ? `M${p[0][0]},${p[0][1]}` : "";
  let d = `M${p[0][0]},${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, e] = [p[i - 1] ?? p[i], p[i], p[i + 1], p[i + 2] ?? p[i + 1]];
    d += ` C${b[0] + (c[0] - a[0]) / 6},${b[1] + (c[1] - a[1]) / 6} ${c[0] - (e[0] - b[0]) / 6},${c[1] - (e[1] - b[1]) / 6} ${c[0]},${c[1]}`;
  }
  return d;
}

export type Serie = { nombre: string; color: string; valores: number[] };

export function Lineas({ series, etiquetas, formato = (n: number) => String(n), alto = 190 }: {
  series: Serie[]; etiquetas: string[]; formato?: (n: number) => string; alto?: number;
}) {
  const W = 560, H = alto, izq = 8, der = 8, arr = 10, aba = 24;
  const n = Math.max(...series.map((s) => s.valores.length), 1);
  const max = Math.max(1, ...series.flatMap((s) => s.valores));
  const x = (i: number) => izq + (n === 1 ? (W - izq - der) / 2 : (i * (W - izq - der)) / (n - 1));
  const y = (v: number) => arr + (1 - v / max) * (H - arr - aba);
  const paso = Math.max(1, Math.ceil(etiquetas.length / 6));
  const id = `g${series.map((s) => s.nombre).join("").length}${n}`;
  return (
    <figure className="w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible" role="img"
        aria-label={series.map((s) => `${s.nombre}: ${formato(s.valores.at(-1) ?? 0)}`).join(" · ")}>
        <defs>
          {series.map((s, k) => (
            <linearGradient key={k} id={`${id}-${k}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={izq} x2={W - der} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" strokeOpacity="0.09" strokeDasharray={f ? "3 5" : undefined} />
        ))}
        {series.map((s, k) => {
          const pts = s.valores.map((v, i) => [x(i), y(v)] as [number, number]);
          const d = curva(pts);
          return (
            <g key={s.nombre}>
              {k === 0 && pts.length > 1 && <path d={`${d} L${pts.at(-1)![0]},${y(0)} L${pts[0][0]},${y(0)} Z`} fill={`url(#${id}-${k})`} />}
              <path d={d} fill="none" stroke={s.color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              {pts.length > 0 && <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="4" fill="var(--card)" stroke={s.color} strokeWidth="2.4" />}
            </g>
          );
        })}
        {etiquetas.map((t, i) => (i % paso === 0 || i === etiquetas.length - 1) && (
          <text key={i} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === etiquetas.length - 1 ? "end" : "middle"} className="fill-muted-foreground text-[10.5px]">{t}</text>
        ))}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {series.map((s) => (
          <span key={s.nombre} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.nombre}
            <strong className="font-bold text-foreground tabular-nums">{formato(s.valores.at(-1) ?? 0)}</strong>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

export function Mini({ valores, color = "var(--chart-1)" }: { valores: number[]; color?: string }) {
  if (valores.length < 2) return null;
  const W = 84, H = 26, max = Math.max(1, ...valores), min = Math.min(...valores);
  const pts = valores.map((v, i) => [(i * W) / (valores.length - 1), H - 3 - ((v - min) / Math.max(1, max - min)) * (H - 6)] as [number, number]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[26px] w-[84px] overflow-visible" aria-hidden>
      <path d={curva(pts)} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export type Segmento = { etiqueta: string; valor: number; color: string };

export function Dona({ segmentos, total, centro, sub, tam = 196 }: { segmentos: Segmento[]; total: number; centro: string; sub: string; tam?: number }) {
  const r = 78, c = 2 * Math.PI * r, base = Math.max(total, segmentos.reduce((s, x) => s + x.valor, 0), 1);
  const visibles = segmentos.filter((s) => s.valor > 0);
  const desde = visibles.map((_, i) => visibles.slice(0, i).reduce((s, x) => s + (x.valor / base) * c, 0));
  return (
    <div className="relative mx-auto" style={{ width: tam, height: tam }}>
      <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90" role="img" aria-label={`${centro} ${sub}`}>
        <circle cx="100" cy="100" r={r} fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="20" strokeDasharray="2 4" />
        {visibles.map((s, i) => (
          <circle key={s.etiqueta} cx="100" cy="100" r={r} fill="none" stroke={s.color} strokeWidth="20" strokeLinecap="butt"
            strokeDasharray={`${Math.max(0, (s.valor / base) * c - 1.5)} ${c}`} strokeDashoffset={-desde[i]} />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display text-3xl font-extrabold tabular-nums">{centro}</span>
        <span className="mt-0.5 max-w-[60%] text-xs leading-tight text-muted-foreground">{sub}</span>
      </div>
    </div>
  );
}

export function BarraFila({ marca, color, titulo, valor, pct, detalle }: { marca: string; color: string; titulo: ReactNode; valor: string; pct: number; detalle?: string }) {
  return (
    <div className="grid grid-cols-[1.75rem_minmax(0,1fr)_minmax(4.5rem,38%)_2.75rem] items-center gap-2.5">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg text-[11px] font-extrabold" style={{ background: `color-mix(in oklch, ${color} 16%, transparent)`, color }}>{marca}</span>
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold">{titulo}</span>
        {detalle && <span className="block truncate text-[11px] text-muted-foreground">{detalle}</span>}
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-muted" title={valor}>
        <span className="block h-full rounded-full" style={{ width: `${Math.min(100, Math.max(pct > 0 ? 3 : 0, pct))}%`, background: color }} />
      </span>
      <span className="text-right text-[13px] font-bold tabular-nums">{Math.round(pct)}%</span>
    </div>
  );
}

// Mapa estático con teselas de OpenStreetMap: encuadra todos los puntos sin iframe ni script de terceros.
export type Punto = { lat: number; lon: number; etiqueta: string; detalle?: string; peso?: number; tono?: "bien" | "aviso" | "mal" | "neutro" };
const TONO: Record<NonNullable<Punto["tono"]>, string> = { bien: "var(--success)", aviso: "var(--warning)", mal: "var(--destructive)", neutro: "var(--primary)" };

const mundo = (lat: number, lon: number, z: number) => {
  const r = (lat * Math.PI) / 180, n = 256 * 2 ** z;
  return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
};

export function MapaPuntos({ puntos, alto = 300, vacio = "Sin ubicaciones registradas." }: { puntos: Punto[]; alto?: number; vacio?: string }) {
  if (!puntos.length) return <div className="flex items-center justify-center rounded-2xl border border-dashed bg-muted/40 text-sm text-muted-foreground" style={{ height: alto }}>{vacio}</div>;
  const lats = puntos.map((p) => p.lat), lons = puntos.map((p) => p.lon);
  const centro = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lon: (Math.min(...lons) + Math.max(...lons)) / 2 };
  let z = puntos.length > 1 ? 11 : 9;
  while (z > 4) {
    const [x0, y0] = mundo(Math.max(...lats), Math.min(...lons), z), [x1, y1] = mundo(Math.min(...lats), Math.max(...lons), z);
    if (x1 - x0 <= 420 && y1 - y0 <= alto - 90) break;
    z--;
  }
  const [cx, cy] = mundo(centro.lat, centro.lon, z);
  const tx = Math.floor(cx / 256), ty = Math.floor(cy / 256), n = 2 ** z;
  const maxPeso = Math.max(1, ...puntos.map((p) => p.peso ?? 1));
  return (
    <div className="relative w-full overflow-hidden rounded-2xl border bg-[#e8eef2]" style={{ height: alto }} role="img"
      aria-label={`Mapa con ${puntos.length} ubicación(es): ${puntos.map((p) => p.etiqueta).join(", ")}`}>
      <div className="absolute" style={{ left: `calc(50% - ${cx - (tx - 3) * 256}px)`, top: `calc(50% - ${cy - (ty - 2) * 256}px)`, width: 7 * 256, height: 5 * 256 }}>
        {[-2, -1, 0, 1, 2].flatMap((dy) => [-3, -2, -1, 0, 1, 2, 3].map((dx) => {
          const X = (((tx + dx) % n) + n) % n, Y = ty + dy;
          if (Y < 0 || Y >= n) return null;
          return <img key={`${dx},${dy}`} src={`https://tile.openstreetmap.org/${z}/${X}/${Y}.png`} alt="" width={256} height={256} loading="lazy"
            className="absolute size-64 max-w-none saturate-[0.65]" style={{ left: (dx + 3) * 256, top: (dy + 2) * 256 }} />;
        }))}
        {puntos.map((p, i) => {
          const [px, py] = mundo(p.lat, p.lon, z);
          const t = 14 + 18 * Math.sqrt((p.peso ?? 1) / maxPeso), col = TONO[p.tono ?? "neutro"];
          return (
            <div key={i} className="group absolute -translate-x-1/2 -translate-y-1/2" style={{ left: px - (tx - 3) * 256, top: py - (ty - 2) * 256 }}>
              <span className="absolute inset-0 m-auto animate-ping rounded-full opacity-30 [animation-duration:2.6s]" style={{ width: t, height: t, background: col }} />
              <span className="relative block rounded-full border-[3px] border-white shadow-md" style={{ width: t, height: t, background: col }} title={`${p.etiqueta}${p.detalle ? ` · ${p.detalle}` : ""}`} />
              <span className="pointer-events-none absolute top-full left-1/2 mt-1 -translate-x-1/2 rounded-md bg-card/95 px-1.5 py-0.5 text-[10.5px] font-bold whitespace-nowrap shadow-sm">
                {p.etiqueta}{p.detalle && <span className="font-medium text-muted-foreground"> · {p.detalle}</span>}
              </span>
            </div>
          );
        })}
      </div>
      <span className="absolute right-1.5 bottom-1.5 rounded bg-white/85 px-1.5 text-[10px] text-slate-700">© colaboradores de OpenStreetMap</span>
    </div>
  );
}

export function Panelito({ titulo, icono, accion, children, className = "" }: { titulo: string; icono?: ReactNode; accion?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col rounded-[1.35rem] border bg-card p-5 shadow-[0_1px_2px_rgba(20,30,70,0.04),0_10px_30px_-18px_rgba(20,30,70,0.18)] ${className}`}>
      <header className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-extrabold tracking-tight">{icono}{titulo}</h2>
        {accion}
      </header>
      {children}
    </section>
  );
}

export function KpiIcono({ icono, etiqueta, valor, nota, tono = "primary", serie }: {
  icono: ReactNode; etiqueta: string; valor: string; nota?: ReactNode; tono?: "primary" | "success" | "warning" | "destructive" | "civic"; serie?: number[];
}) {
  const color = `var(--${tono})`;
  return (
    <div className="flex items-start gap-3.5 rounded-[1.35rem] border bg-card p-4 shadow-[0_1px_2px_rgba(20,30,70,0.04),0_10px_30px_-18px_rgba(20,30,70,0.18)]">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1" style={{ background: `color-mix(in oklch, ${color} 13%, transparent)`, color, ["--tw-ring-color" as string]: `color-mix(in oklch, ${color} 25%, transparent)` }}>{icono}</span>
      <div className="min-w-0 flex-1">
        <p className="font-display text-[1.7rem] leading-none font-extrabold tabular-nums">{valor}</p>
        <p className="mt-1 text-[13px] font-semibold">{etiqueta}</p>
        {nota && <p className="mt-0.5 text-[11px] text-muted-foreground">{nota}</p>}
      </div>
      {serie && <div className="hidden self-end sm:block xl:hidden 2xl:block"><Mini valores={serie} color={color} /></div>}
    </div>
  );
}
