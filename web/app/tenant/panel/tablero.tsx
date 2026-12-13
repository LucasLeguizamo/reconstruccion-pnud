// Resumen del panel validador como tablero: KPIs, uso de cada rubro, evolución del libro, mapa de proyectos, alertas por
// atender y actividad reciente. Todo sale del libro, del cuadre y de las alertas; nada se estima.
import Link from "next/link";
import {
  ArrowRight, BadgeCheck, Ban, CircleDollarSign, FileCheck2, HandCoins, MapPinned, PieChart, Receipt, ShieldAlert, Sparkles, TrendingUp, Undo2, Wallet,
} from "lucide-react";
import { q } from "@/lib/ch.ts";
import { cuadre, mill } from "@/lib/paneles.ts";
import { objetivos } from "@/lib/ciudadano-objetivos.ts";
import { centroMunicipio } from "@/lib/secop/fuentes.ts";
import { fotoReferencia } from "@/lib/fotos.ts";
import { BarraFila, COLORES, Dona, KpiIcono, Lineas, MapaPuntos, Panelito, type Punto } from "@/components/graficas";
import { Sello } from "@/components/panel";

const bogota = (ts: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", ...o }).format(new Date(ts.replace(" ", "T") + "Z"));

const TIPOS: Record<string, { texto: string; icono: typeof Wallet; sello: string; clase: string }> = {
  ADICION: { texto: "Entró presupuesto", icono: Wallet, sello: "Adición", clase: "bg-secondary text-primary" },
  REDUCCION: { texto: "Se redujo presupuesto", icono: Undo2, sello: "Reducción", clase: "bg-muted text-foreground" },
  REPROGRAMACION: { texto: "Topes reprogramados", icono: PieChart, sello: "Topes", clase: "bg-muted text-foreground" },
  ASIGNACION: { texto: "Contrato comprometido", icono: HandCoins, sello: "Comprometido", clase: "bg-secondary text-primary" },
  LIBERACION: { texto: "Cupo liberado", icono: Undo2, sello: "Liberado", clase: "bg-muted text-foreground" },
  FACTURA: { texto: "Factura radicada", icono: Receipt, sello: "Factura", clase: "bg-warning/25 text-foreground" },
  RECIBIDO: { texto: "Recibido a satisfacción", icono: FileCheck2, sello: "Recibido", clase: "bg-civic/15 text-civic" },
  PAGO: { texto: "Pago girado", icono: CircleDollarSign, sello: "Pagado", clase: "bg-success/15 text-success" },
  RECHAZO: { texto: "Frenado por el control previo", icono: Ban, sello: "Frenado", clase: "bg-destructive/12 text-destructive" },
  DESBLOQUEO: { texto: "Rubro desbloqueado", icono: BadgeCheck, sello: "Desbloqueo", clase: "bg-success/15 text-success" },
  SOBREGIRO: { texto: "Sobregiro detectado", icono: ShieldAlert, sello: "Sobregiro", clase: "bg-destructive/12 text-destructive" },
  RESOLUCION: { texto: "Sobregiro resuelto", icono: BadgeCheck, sello: "Resuelto", clase: "bg-success/15 text-success" },
};

const TRAMOS = 12;

export async function Tablero({ e }: { e: string }) {
  const [rubros, libro, alertas, conteo, objs] = await Promise.all([
    cuadre(e),
    q<{ ts: string; tipo: string; rubro: string; monto: string; motivo: string; regla: string }>(
      `SELECT toString(ts) AS ts, toString(tipo) AS tipo, rubro, monto, motivo, regla FROM eventos_libro WHERE emergencia_id = {e:String} ORDER BY ts, id LIMIT 20000`, { e }),
    q<{ id: string; regla: string; nivel: string; entidad_tipo: string; entidad_id: string; detalle: string; ts: string }>(
      `SELECT id, regla, toString(nivel) AS nivel, entidad_tipo, entidad_id, detalle, toString(ts) AS ts FROM alertas FINAL
       WHERE emergencia_id = {e:String} AND estado = 'ABIERTA' ORDER BY nivel DESC, ts DESC LIMIT 6`, { e }),
    q<{ alertas: string; bloquean: string; pendientes: string }>(
      `SELECT (SELECT count() FROM alertas FINAL WHERE emergencia_id = {e:String} AND estado = 'ABIERTA') AS alertas,
              (SELECT count() FROM alertas FINAL WHERE emergencia_id = {e:String} AND estado = 'ABIERTA' AND nivel = 'BLOQUEA') AS bloquean,
              (SELECT count() FROM solicitudes_vigentes WHERE emergencia_id = {e:String} AND estado = 'PENDIENTE') AS pendientes`, { e }),
    objetivos(e),
  ]);
  if (!rubros.length) return <p className="text-muted-foreground">No hay emergencia «{e}».</p>;

  const total = Number(rubros[0].total_vigente);
  const comprometido = rubros.reduce((s, r) => s + Number(r.comprometido), 0);
  const pagado = rubros.reduce((s, r) => s + Number(r.pagado), 0);
  const rechazos = libro.filter((x) => x.tipo === "RECHAZO").length;
  const asignaciones = libro.filter((x) => x.tipo === "ASIGNACION").length;
  const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);
  const [nAlertas, nBloquean, nPend] = [Number(conteo[0]?.alertas ?? 0), Number(conteo[0]?.bloquean ?? 0), Number(conteo[0]?.pendientes ?? 0)];

  // Evolución acumulada en tramos con el mismo número de movimientos; cada tramo se rotula con la hora de su último movimiento.
  const tramos = Math.min(TRAMOS, Math.max(1, libro.length));
  const fin = (k: number) => Math.ceil(((k + 1) * libro.length) / tramos);
  const acum = (f: (x: (typeof libro)[number]) => number) => Array.from({ length: tramos }, (_, k) =>
    libro.slice(0, fin(k)).reduce((s, x) => s + f(x), 0) / 1e6);
  const serieComp = acum((x) => (x.tipo === "ASIGNACION" ? Number(x.monto) : x.tipo === "LIBERACION" ? -Number(x.monto) : 0));
  const seriePago = acum((x) => (x.tipo === "PAGO" ? Number(x.monto) : 0));
  const largo = libro.length > 1 && Date.parse(libro.at(-1)!.ts.replace(" ", "T") + "Z") - Date.parse(libro[0].ts.replace(" ", "T") + "Z") > 2 * 86_400_000;
  const etiquetas = Array.from({ length: tramos }, (_, k) => libro[fin(k) - 1] ? bogota(libro[fin(k) - 1].ts,
    largo ? { day: "numeric", month: "short" } : { hour: "2-digit", minute: "2-digit", hour12: false }) : "");

  // Mapa: un punto por municipio con lo contratado allí.
  const porMpio = new Map<string, { monto: number; n: number; bloqueado: boolean }>();
  for (const o of objs) {
    if (!o.municipio_dane) continue;
    const a = porMpio.get(o.municipio_dane) ?? { monto: 0, n: 0, bloqueado: false };
    porMpio.set(o.municipio_dane, { monto: a.monto + o.monto, n: a.n + 1, bloqueado: a.bloqueado || o.estado === "BLOQUEADO" || o.confirmados > 0 });
  }
  const puntos = (await Promise.all([...porMpio].map(async ([cod, v]) => {
    const c = await centroMunicipio(cod);
    return c ? { lat: c.lat, lon: c.lon, etiqueta: c.nombre, detalle: `${mill(v.monto)} · ${v.n}`, peso: v.monto, tono: v.bloqueado ? "mal" : "neutro" } satisfies Punto : null;
  }))).filter((p) => p !== null);

  const recientes = libro.slice(-6).reverse();
  const destacados = [...objs].sort((a, b) => b.monto - a.monto).slice(0, 3);
  const ee = encodeURIComponent(e);

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiIcono icono={<Wallet className="size-5" />} etiqueta="Presupuesto vigente" valor={mill(total)} nota={`${Math.round(pct(comprometido, total))} % ya comprometido`} />
        <KpiIcono icono={<HandCoins className="size-5" />} tono="civic" etiqueta="Comprometido" valor={mill(comprometido)} nota={`${asignaciones} asignaciones en el libro`} serie={serieComp} />
        <KpiIcono icono={<BadgeCheck className="size-5" />} tono="success" etiqueta="Pagado" valor={mill(pagado)} nota={`${Math.round(pct(pagado, comprometido))} % de lo comprometido`} serie={seriePago} />
        <KpiIcono icono={<ShieldAlert className="size-5" />} tono={nBloquean ? "destructive" : "warning"} etiqueta="Alertas abiertas" valor={String(nAlertas)}
          nota={`${nBloquean} retienen pagos · ${nPend} solicitudes pendientes`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.75fr_1fr]">
        <Panelito titulo="Uso de cada rubro" icono={<PieChart className="size-4 text-primary" />}
          accion={<Link href={`/cuadre?e=${ee}`} className="text-xs font-bold text-primary hover:underline">Cuadre completo</Link>}>
          <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
            <div className="space-y-3.5">
              {rubros.map((r, i) => (
                <BarraFila key={r.rubro} marca={r.rubro.length <= 3 ? r.rubro : r.rubro.slice(0, 2)} color={COLORES[i % COLORES.length]} titulo={r.nombre}
                  detalle={`${mill(r.comprometido)} de ${mill(r.tope)}`} valor={mill(r.comprometido)} pct={pct(Number(r.comprometido), Number(r.tope))} />
              ))}
            </div>
            <div className="lg:border-l lg:pl-6">
              <p className="mb-2 flex items-center gap-1.5 text-[13px] font-bold"><TrendingUp className="size-4 text-primary" />Evolución del libro (millones)</p>
              <Lineas etiquetas={etiquetas} formato={(n) => `$${n.toLocaleString("es-CO", { maximumFractionDigits: 1 })} M`}
                series={[{ nombre: "Comprometido", color: "var(--chart-1)", valores: serieComp }, { nombre: "Pagado", color: "var(--chart-2)", valores: seriePago }]} />
            </div>
          </div>
          <div className="mt-5 grid gap-2 rounded-2xl border bg-muted/40 p-2.5 text-xs sm:grid-cols-3">
            <span className="flex items-center gap-2 rounded-xl px-2 py-1"><Ban className="size-4 text-destructive" /><strong className="tabular-nums">{rechazos}</strong> frenados por el control previo</span>
            <span className="flex items-center gap-2 rounded-xl px-2 py-1"><MapPinned className="size-4 text-civic" /><strong className="tabular-nums">{porMpio.size}</strong> municipio(s) con obras</span>
            <span className="flex items-center gap-2 rounded-xl px-2 py-1"><FileCheck2 className="size-4 text-success" /><strong className="tabular-nums">{objs.length}</strong> proyectos y contratos</span>
          </div>
        </Panelito>

        <Panelito titulo="Presupuesto comprometido" icono={<Wallet className="size-4 text-primary" />}>
          <Dona total={total} centro={`${Math.round(pct(comprometido, total))}%`} sub="del presupuesto vigente"
            segmentos={rubros.map((r, i) => ({ etiqueta: r.rubro, valor: Number(r.comprometido), color: COLORES[i % COLORES.length] }))} />
          <table className="mt-5 w-full text-[13px]">
            <thead><tr className="text-left text-[11px] text-muted-foreground"><th className="pb-2 font-semibold">Rubro</th><th className="pb-2 text-right font-semibold">Disponible</th><th className="pb-2 pl-3 font-semibold">Estado</th></tr></thead>
            <tbody>{rubros.map((r, i) => (
              <tr key={r.rubro} className="border-t border-border/60">
                <td className="py-2"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLORES[i % COLORES.length] }} /><span className="truncate font-semibold">{r.nombre}</span></span></td>
                <td className={`py-2 text-right tabular-nums ${Number(r.disponible) > 0 ? "" : "font-bold text-destructive"}`}>{mill(r.disponible)}</td>
                <td className="py-2 pl-3"><Sello estado={r.estado} /></td>
              </tr>
            ))}</tbody>
          </table>
          <Link href={`/tenant/presupuesto?e=${ee}`} className="mt-4 flex h-10 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-bold transition hover:bg-secondary">
            Cambiar presupuesto <ArrowRight className="size-4" />
          </Link>
        </Panelito>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.75fr_1fr]">
        <Panelito titulo="Dónde está el dinero" icono={<MapPinned className="size-4 text-primary" />}
          accion={<Link href={`/proyectos?e=${ee}`} className="text-xs font-bold text-primary hover:underline">Ver proyectos</Link>}>
          <MapaPuntos puntos={puntos} alto={320} vacio="Los proyectos de esta emergencia no tienen municipio registrado." />
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-primary" />Contratado (el tamaño es el monto)</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-destructive" />Con bloqueo o hallazgo confirmado</span>
            <span>El punto marca el centro del municipio.</span>
          </p>
        </Panelito>

        <Panelito titulo="Actividad reciente" icono={<Sparkles className="size-4 text-primary" />}
          accion={<Link href={`/tenant/panel?e=${ee}&v=bitacora`} className="text-xs font-bold text-primary hover:underline">Bitácora</Link>}>
          <ol className="relative space-y-1">
            {recientes.map((x, i) => {
              const tp = TIPOS[x.tipo] ?? TIPOS.ADICION;
              return (
                <li key={i} className="grid grid-cols-[3.4rem_1.25rem_minmax(0,1fr)_auto] items-center gap-2 py-1.5">
                  <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">{bogota(x.ts, { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
                  <span className="relative flex justify-center"><span className={`h-2.5 w-2.5 rounded-full ${x.tipo === "RECHAZO" ? "bg-destructive" : x.tipo === "PAGO" ? "bg-success" : "bg-primary"}`} /></span>
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tp.clase}`}><tp.icono className="size-4" /></span>
                    <span className="min-w-0"><span className="block truncate text-[13px] font-bold">{tp.texto}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{x.rubro}{Number(x.monto) ? ` · ${mill(x.monto)}` : ""}{x.regla ? ` · ${x.regla}` : ""}</span></span>
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${tp.clase}`}>{tp.sello}</span>
                </li>
              );
            })}
            {!recientes.length && <li className="text-sm text-muted-foreground">El libro todavía no tiene movimientos.</li>}
          </ol>
          {nBloquean > 0 && (
            <Link href={`/tenant/panel?e=${ee}&v=alertas`} className="mt-4 flex items-center gap-2 rounded-xl border border-destructive/20 bg-destructive/8 px-3 py-2.5 text-[12.5px] font-bold text-destructive">
              <ShieldAlert className="size-4" />{nBloquean} alerta(s) retienen un pago <span className="ml-auto font-medium">Resolver</span>
            </Link>
          )}
        </Panelito>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.75fr_1fr]">
        <Panelito titulo="Alertas por atender" icono={<ShieldAlert className="size-4 text-destructive" />}
          accion={<Link href={`/tenant/panel?e=${ee}&v=alertas`} className="text-xs font-bold text-primary hover:underline">Ver todas ({nAlertas})</Link>}>
          {alertas.length ? (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[560px] text-[13px]">
                <thead className="bg-muted/50 text-left text-[11px] text-muted-foreground">
                  <tr><th className="px-3 py-2 font-semibold">Regla</th><th className="px-3 py-2 font-semibold">Detalle</th><th className="px-3 py-2 font-semibold">Nivel</th><th className="px-3 py-2 font-semibold">Sobre</th></tr>
                </thead>
                <tbody>{alertas.map((a) => (
                  <tr key={a.id} className="border-t">
                    <td className="px-3 py-2.5 font-mono text-[11.5px] font-bold">{a.regla}</td>
                    <td className="max-w-[22rem] px-3 py-2.5"><span className="line-clamp-1">{a.detalle}</span></td>
                    <td className="px-3 py-2.5"><Sello estado={a.nivel} /></td>
                    <td className="px-3 py-2.5 text-[11.5px] whitespace-nowrap text-muted-foreground">{a.entidad_tipo.toLowerCase()} · {bogota(a.ts, { day: "numeric", month: "short" })}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Sin alertas abiertas.</p>}
        </Panelito>

        <Panelito titulo="Proyectos de mayor valor" icono={<HandCoins className="size-4 text-primary" />}
          accion={<Link href={`/tenant/proyectos`} className="text-xs font-bold text-primary hover:underline">Tablero</Link>}>
          <div className="space-y-3">
            {destacados.map((o) => (
              <Link key={o.id} href={`/proyectos/${encodeURIComponent(o.id)}?e=${ee}`} className="group flex items-center gap-3 rounded-2xl border p-2 transition hover:border-primary/40 hover:shadow-sm">
                <img src={fotoReferencia(o.rubro, `${o.nombre} ${o.objeto}`)} alt="" className="h-14 w-20 shrink-0 rounded-xl object-cover" loading="lazy" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold group-hover:text-primary">{o.nombre}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{o.municipio || "sin municipio"} · {o.contratista || "sin contratista"}</span>
                  <span className="mt-1 flex items-center gap-2"><span className="text-[13px] font-extrabold tabular-nums">{mill(o.monto)}</span><Sello estado={o.estado} /></span>
                </span>
              </Link>
            ))}
            {!destacados.length && <p className="text-sm text-muted-foreground">Todavía no hay proyectos ni contratos.</p>}
          </div>
        </Panelito>
      </div>
    </div>
  );
}
