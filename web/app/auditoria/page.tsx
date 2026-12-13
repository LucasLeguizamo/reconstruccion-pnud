import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as d from "@/lib/publico/datos.ts";
import { TarjetaA19 } from "./a19/tarjeta";
import { Delta } from "./delta.tsx";

export const metadata = metadatosPagina("/auditoria");

// Auditoría del histórico SECOP (ADR 0010, ADR 0011, PARAMETROS §21). Lee la misma capa pública que /api/v1/contratos/auditoria:
// sin PII, y el desglose de cada contrato suma exactamente su score. Los números de cada regla vienen en el hallazgo, no aquí.
type SP = Record<string, string | string[] | undefined>;
type Fila = Record<string, unknown>;
type Hallazgo = { regla: string; tipo_regla: string; aplicacion: string; severidad: string; puntos: number; puntos_ordinario: number; condicion: string; valor_observado: number | string; umbral: number | string; unidad: string; fuente: string };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const n = (v: unknown) => Number(v).toLocaleString("es-CO");
const pct = (a: unknown, b: unknown) => (Number(b) ? (100 * Number(a) / Number(b)).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " %" : "—");
const cop = (v: unknown) => "$" + Math.round(Number(v)).toLocaleString("es-CO");
const PERIODOS = [["CRISIS", "Crisis del sismo"], ["PRE_CRISIS", "Antes del sismo"], ["", "Todo el histórico"]] as const;
const NIVELES = ["CRITICO", "ALTO", "MEDIO", "BAJO"] as const;
const TIPO: Record<string, string> = {
  CONTRATISTA: "Contratista",
  PRINCIPIO: "Principio",
  PROCEDIMIENTO_LEY80: "Procedimiento Ley 80",
  CALIDAD_DATO: "Calidad del dato",
};
const tono = (nivel: string) =>
  nivel === "CRITICO" || nivel === "CRITICA" ? "destructive" : nivel === "ALTO" || nivel === "ALTA" ? "default" : nivel === "MEDIO" || nivel === "MEDIA" ? "secondary" : "outline";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 py-8">
      <header className="mb-6">
        <p className="text-sm uppercase tracking-wide text-muted-foreground">Auditoría del histórico · SECOP II · datos abiertos + Croma</p>
        <h1 className="text-3xl font-semibold">Score de auditoría por contrato</h1>
        <p className="mt-1 max-w-3xl text-muted-foreground">
          Cada contrato recibe la suma de los puntos de las reglas que no cumple, con tope en 100. Bajo el régimen de la
          emergencia (Ley 1523 art. 66 y DL 1420 de 2026) las reglas de procedimiento de la Ley 80 se registran pero no
          suman: el peso está en el contratista y en los principios. Un score alto es una razón para revisar, no una prueba.
        </p>
      </header>
      <Suspense fallback={null}>
        <Delta searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<p className="text-muted-foreground">Consultando ClickHouse…</p>}>
        <Contenido searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Contenido({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const f = { periodo: sp.periodo === undefined ? "CRISIS" : one(sp.periodo), nivel: one(sp.nivel), regla: one(sp.regla), id: one(sp.id), pagina: one(sp.pagina) };
  const q = new URLSearchParams(Object.entries({ periodo: f.periodo, nivel: f.nivel, regla: f.regla, pagina: f.pagina, limite: "50" }).filter(([, v]) => v));
  const [res, reglas, detalle, gate] = await Promise.all([
    d.auditoriaContratos(q),
    d.auditoriaReglas(new URLSearchParams(f.periodo ? { periodo: f.periodo } : {})),
    f.id ? d.auditoriaContrato(f.id).catch(() => null) : Promise.resolve(null),
    d.auditoriaGate().catch(() => null),
  ]);
  const link = (c: Partial<typeof f>) => "?" + new URLSearchParams(Object.entries({ ...f, pagina: "", id: "", ...c }).filter(([k, v]) => v || k === "periodo")).toString();
  const embudo = res.embudo as { etapa: string; contratos: string }[];
  const tope = Math.max(...embudo.map((e) => Number(e.contratos)), 1);
  const contraste = (e: { etapa: string }) => /^(se habria marcado|de ellos|con el regimen correcto)/.test(e.etapa);
  const corrida = res.corrida as Fila | null;
  const nombres = Object.fromEntries((reglas as Fila[]).map((r) => [String(r.regla), String(r.nombre_regla ?? "")]));

  return (
    <>
      <section className="mb-8 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Embudo: de la ingesta al hallazgo</CardTitle>
            <CardDescription>
              {corrida
                ? <>Corrida <span className="font-mono">{String(corrida.corrida_id)}</span> del {new Date(String(corrida.ts).replace(" ", "T") + "Z").toLocaleString("es-CO", { timeZone: "America/Bogota" })} ·{" "}
                    {n(corrida.creditos_croma)} créditos de Croma gastados en verificar contratistas</>
                : "Sin corridas de db/auditoria/correr.sh"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {embudo.filter((e) => !contraste(e)).map((e) => (
              <div key={e.etapa}>
                <div className="flex justify-between text-sm"><span>{e.etapa}</span><span className="font-mono tabular-nums">{n(e.contratos)}</span></div>
                <div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-foreground" style={{ width: `${Math.max(0.5, (100 * Number(e.contratos)) / tope)}%` }} /></div>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Nivel MEDIO o más: análisis ingenuo vs régimen correcto</CardTitle>
            <CardDescription>
              Contratos de la crisis. Ingenuo = aplicar el procedimiento de la Ley 80 como en tiempos normales: lo que se habría
              marcado en régimen ordinario. Ningún nivel es prueba de un incumplimiento; es la prioridad de revisión.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableBody>
                {embudo.filter(contraste).map((e) => (
                  <TableRow key={e.etapa}>
                    <TableCell className="whitespace-normal">{e.etapa}</TableCell>
                    <TableCell className="text-right font-mono text-lg tabular-nums">{n(e.contratos)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </section>

      {gate && <Compuerta g={gate} />}
      <TarjetaA19 />
      <nav className="mb-4 flex flex-wrap gap-2 text-sm">
        {PERIODOS.map(([v, l]) => (
          <Link key={l} href={link({ periodo: v, nivel: f.nivel, regla: f.regla })}><Badge variant={f.periodo === v ? "default" : "outline"}>{l}</Badge></Link>
        ))}
        <span className="mx-2 text-muted-foreground">·</span>
        {NIVELES.map((v) => (
          <Link key={v} href={link({ periodo: f.periodo, nivel: f.nivel === v ? "" : v, regla: f.regla })}><Badge variant={f.nivel === v ? tono(v) : "outline"}>{v}</Badge></Link>
        ))}
        {f.regla && <Link href={link({ periodo: f.periodo, nivel: f.nivel })}><Badge variant="secondary">regla {f.regla} ✕</Badge></Link>}
      </nav>

      <section className="mb-8">
        <h2 className="mb-2 text-xl font-semibold">Reglas: quién no cumple y cuánto pesa</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Regla</TableHead><TableHead>Qué mide y base legal</TableHead><TableHead>Tipo</TableHead><TableHead>Aplicación</TableHead>
              <TableHead>Severidad</TableHead><TableHead className="text-right">Contratos</TableHead><TableHead className="text-right" title="Tasa de acierto: contratos con la regla sobre los evaluados. Una regla que marca a casi todos no discrimina (PARAMETROS §21, ADR 0025)">% de los evaluados</TableHead><TableHead className="text-right">Suman puntos</TableHead>
              <TableHead className="text-right">Exceptuados por régimen</TableHead><TableHead className="text-right">Puntos</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(reglas as Fila[]).map((r) => (
              <TableRow key={String(r.regla)} data-state={f.regla === r.regla ? "selected" : undefined}>
                <TableCell><Link className="font-mono underline-offset-4 hover:underline" href={link({ periodo: f.periodo, nivel: f.nivel, regla: String(r.regla) })}>{String(r.regla)}</Link></TableCell>
                <TableCell className="max-w-md whitespace-normal">
                  <div className="font-medium">{String(r.nombre_regla)}</div>
                  <div className="text-xs text-muted-foreground">{String(r.base_legal)}</div>
                  {r.tipo_regla === "CONTRATISTA" && <div className="text-xs text-muted-foreground">evaluados con Croma: {n(r.evaluados)} de {n(r.universo)}</div>}
                </TableCell>
                <TableCell>{TIPO[String(r.tipo_regla)] ?? String(r.tipo_regla)}</TableCell>
                <TableCell>{r.aplicacion === "CONDICIONADA" ? "Indicador" : "Aplica"}</TableCell>
                <TableCell><Badge variant={tono(String(r.severidad))}>{String(r.severidad)}</Badge></TableCell>
                <TableCell className="text-right font-mono tabular-nums">{n(r.contratos)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{pct(r.contratos, r.evaluados)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{n(r.con_puntos)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{Number(r.exceptuados) ? n(r.exceptuados) : "—"}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{n(r.puntos_max)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          Las reglas de contratista solo se evalúan para los contratistas verificados con Croma. Un contrato sin verificar
          (<span className="font-mono">NO_AUDITADO</span>) no es un contrato limpio: esas reglas no se corrieron.
        </p>
      </section>

      {detalle && <Detalle c={detalle} gate={gate} nombres={nombres} cerrar={link({ periodo: f.periodo, nivel: f.nivel, regla: f.regla, pagina: f.pagina })} />}

      <section>
        <h2 className="mb-2 text-xl font-semibold">Contratos por score</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-right">Score</TableHead><TableHead>Nivel</TableHead><TableHead>Contrato</TableHead>
              <TableHead>Entidad</TableHead><TableHead>Contratista</TableHead><TableHead className="text-right">Valor</TableHead>
              <TableHead>Régimen</TableHead><TableHead>Contratista</TableHead><TableHead>Reglas que suman</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(res.datos as Fila[]).map((c) => (
              <TableRow key={String(c.id_contrato)} data-state={f.id === c.id_contrato ? "selected" : undefined}>
                <TableCell className="text-right font-mono text-lg tabular-nums">{String(c.score)}</TableCell>
                <TableCell><Badge variant={tono(String(c.nivel))}>{String(c.nivel)}</Badge></TableCell>
                <TableCell><Link className="font-mono underline-offset-4 hover:underline" href={link({ periodo: f.periodo, nivel: f.nivel, regla: f.regla, pagina: f.pagina, id: String(c.id_contrato) })}>{String(c.id_contrato)}</Link></TableCell>
                <TableCell className="max-w-64 truncate" title={String(c.entidad)}>{String(c.entidad)}</TableCell>
                <TableCell className="max-w-56 truncate" title={String(c.proveedor)}>{String(c.proveedor)}{c.nit_proveedor ? ` · ${c.nit_proveedor}` : ""}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{cop(c.valor)}</TableCell>
                <TableCell className="text-xs">{String(c.regimen).replaceAll("_", " ").toLowerCase()}</TableCell>
                <TableCell><Cobertura v={c.cobertura_contratista} /></TableCell>
                <TableCell className="font-mono text-xs">{(c.reglas as string[]).map((r) => <span key={r} title={nombres[r]} className="mr-1">{r}</span>)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="mt-3 flex gap-4 text-sm">
          {res.pagina > 1 && <Link className="underline" href={link({ periodo: f.periodo, nivel: f.nivel, regla: f.regla, pagina: String(res.pagina - 1) })}>← anterior</Link>}
          <span className="text-muted-foreground">página {res.pagina}</span>
          {res.hay_mas && <Link className="underline" href={link({ periodo: f.periodo, nivel: f.nivel, regla: f.regla, pagina: String(res.pagina + 1) })}>siguiente →</Link>}
          <a className="ml-auto underline" href={`/api/v1/contratos/auditoria?${q}`}>esta vista en JSON</a>
        </div>
      </section>
    </>
  );
}

// S10 (ADR 0026): el histórico no es solo un tablero. El peor contrato de un contratista en este score decide, en la
// compuerta, si asignarle en la emergencia pide segunda firma. Cifras de db/queries/45, sin NIT ni nombre.
const RANGO = ["SIN_HALLAZGOS", "BAJO", "MEDIO", "ALTO", "CRITICO"];
const pideS10 = (nivel: unknown, g: Fila | null) => !!g && RANGO.indexOf(String(nivel)) >= Math.max(RANGO.indexOf(String(g.nivel_min)), 2);

function Compuerta({ g }: { g: Fila }) {
  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle>Del histórico a la compuerta (S10)</CardTitle>
        <CardDescription>
          Asignar en la emergencia a un contratista cuyo peor contrato en SECOP tenga nivel {String(g.nivel_min)} o más
          (score ≥ {n(g.corte)}, parámetro <span className="font-mono">gate_historial_nivel_min</span>) exige segunda firma de un
          APROBADOR. Sin ella la compuerta rechaza la asignación y el rechazo queda en el libro con el contrato, el nivel, el
          score y las reglas. Es una razón para revisar, no una prueba (PARAMETROS §5, ADR 0026).
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-[auto_1fr]">
        <div>
          <div className="font-mono text-5xl tabular-nums">{n(g.contratistas_s10)}</div>
          <div className="text-sm text-muted-foreground">de {n(g.contratistas_crisis)} contratistas de la crisis pedirían segunda firma hoy</div>
          <div className="text-sm text-muted-foreground">{n(g.contratos_s10)} contratos en {String(g.nivel_min)} o más</div>
        </div>
        <ul className="space-y-1 font-mono text-sm">
          {(g.ejemplos as string[]).map((x) => <li key={x}>{x}</li>)}
        </ul>
      </CardContent>
    </Card>
  );
}

function Cobertura({ v }: { v: unknown }) {
  return v === "AUDITADO"
    ? <Badge variant="secondary" title="Contratista verificado con Croma (RUES, SECOP, Supersociedades)">verificado en Croma</Badge>
    : <Badge variant="outline" title="Las reglas de contratista no se evaluaron: no significa que esté limpio">sin verificar</Badge>;
}

// Por qué un hallazgo quedó en 0 puntos: el régimen exceptúa el procedimiento, o la regla es informativa / repite otro hecho.
const motivoCero = (h: Hallazgo) => (h.aplicacion === "EVIDENCIA_VENCIDA" ? "evidencia vencida" : Number(h.puntos_ordinario) > 0 ? "exceptuada por el régimen" : h.condicion.includes("mismo hecho") ? "mismo hecho que A19" : "informativa");

function Detalle({ c, cerrar, nombres, gate }: { c: Fila; cerrar: string; nombres: Record<string, string>; gate: Fila | null }) {
  const des = c.desglose as Hallazgo[];
  const suma = des.reduce((s, h) => s + Number(h.puntos), 0);
  return (
    <Card className="mb-8 border-foreground">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-3">
          <span className="font-mono text-3xl tabular-nums">{String(c.score)}</span>
          <Badge variant={tono(String(c.nivel))}>{String(c.nivel)}</Badge>
          <span className="font-mono">{String(c.id_contrato)}</span>
          <Link href={cerrar} className="ml-auto text-sm font-normal underline">cerrar</Link>
        </CardTitle>
        <CardDescription>
          {String(c.entidad)} · {String(c.proveedor)}{c.nit_proveedor ? ` (NIT ${c.nit_proveedor})` : ""} · {cop(c.valor)} ·{" "}
          {String(c.regimen).replaceAll("_", " ").toLowerCase()} · <Cobertura v={c.cobertura_contratista} /> ·{" "}
          {c.url ? <a className="underline" href={String(c.url)} target="_blank" rel="noreferrer">ver en SECOP II</a> : "sin enlace"}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {c.cobertura_contratista !== "AUDITADO" && (
          <p className="mb-3 text-sm text-muted-foreground">
            Contratista sin verificar con Croma: las reglas de contratista (sanciones, matrícula, experiencia, patrimonio,
            insolvencia) no se evaluaron. Sin verificar no significa limpio.
          </p>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Regla</TableHead><TableHead>Severidad</TableHead><TableHead>Qué no se cumplió y por qué</TableHead>
              <TableHead className="text-right">Observado</TableHead><TableHead className="text-right">Umbral</TableHead>
              <TableHead>Fuente</TableHead><TableHead className="text-right">Puntos</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {des.map((h) => (
              <TableRow key={h.regla} className={Number(h.puntos) ? undefined : "text-muted-foreground"}>
                <TableCell className="max-w-48 whitespace-normal">
                  <span className="font-mono">{h.regla}</span> {nombres[h.regla]}
                  <div className="text-xs text-muted-foreground">{TIPO[h.tipo_regla] ?? h.tipo_regla}</div>
                </TableCell>
                <TableCell><Badge variant={tono(h.severidad)}>{h.severidad}</Badge></TableCell>
                <TableCell className="max-w-xl whitespace-normal">{h.condicion}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{h.unidad ? `${n(h.valor_observado)} ${h.unidad}` : "—"}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{h.unidad && Number(h.umbral) ? `${n(h.umbral)} ${h.unidad}` : "—"}</TableCell>
                <TableCell className="text-xs">{h.fuente}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {Number(h.puntos)}
                  {!Number(h.puntos) && <div className="text-xs">{motivoCero(h)}</div>}
                  {Number(h.puntos) !== Number(h.puntos_ordinario) && <div className="text-xs text-muted-foreground">ordinario: {Number(h.puntos_ordinario)}</div>}
                </TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell colSpan={6} className="text-right">Suma (score = mín(100, suma))</TableCell>
              <TableCell className="text-right font-mono text-lg tabular-nums">{suma}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        {pideS10(c.nivel, gate) && (
          <p className="mt-4 text-sm font-medium">
            En la compuerta, asignarle a este contratista en la emergencia exige segunda firma (S10, nivel ≥ {String(gate?.nivel_min)}):{" "}
            <span className="font-mono">historial: {String(c.id_contrato)} {String(c.nivel)} {String(c.score)}{(c.reglas as string[]).length ? ` (${(c.reglas as string[]).join(", ")})` : ""}</span>.
            Sin ella, la asignación se rechaza y queda en el libro (PARAMETROS §5, ADR 0026).
          </p>
        )}
        {des.some((h) => h.regla === "A17" || h.regla === "A27") && (
          <p className="mt-4 text-sm">En la compuerta esto exige segunda firma (S9): lo asignado al proveedor frente a su patrimonio en RUES, con los mismos umbrales, antes de firmar la asignación (PARAMETROS §5, ADR 0014).</p>
        )}
      </CardContent>
    </Card>
  );
}
