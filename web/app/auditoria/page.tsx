import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as d from "@/lib/publico/datos.ts";

// Auditoría del histórico SECOP (ADR 0010, ADR 0011, PARAMETROS §21). Lee la misma capa pública que /api/v1/contratos/auditoria:
// sin PII, y el desglose de cada contrato suma exactamente su score. Los números de cada regla vienen en el hallazgo, no aquí.
type SP = Record<string, string | string[] | undefined>;
type Fila = Record<string, unknown>;
type Hallazgo = { regla: string; tipo_regla: string; aplicacion: string; severidad: string; puntos: number; puntos_ordinario: number; condicion: string; valor_observado: number | string; umbral: number | string; unidad: string; fuente: string };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const n = (v: unknown) => Number(v).toLocaleString("es-CO");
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
  const [res, reglas, detalle] = await Promise.all([
    d.auditoriaContratos(q),
    d.auditoriaReglas(new URLSearchParams(f.periodo ? { periodo: f.periodo } : {})),
    f.id ? d.auditoriaContrato(f.id).catch(() => null) : Promise.resolve(null),
  ]);
  const link = (c: Partial<typeof f>) => "?" + new URLSearchParams(Object.entries({ ...f, pagina: "", id: "", ...c }).filter(([k, v]) => v || k === "periodo")).toString();
  const embudo = res.embudo as { etapa: string; contratos: string }[];
  const tope = Math.max(...embudo.map((e) => Number(e.contratos)), 1);

  return (
    <>
      <section className="mb-8 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Embudo: de la ingesta al hallazgo</CardTitle>
            <CardDescription>Última corrida de db/auditoria/correr.sh</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {embudo.filter((e) => !e.etapa.startsWith("analisis") && !e.etapa.startsWith("de ellos") && !e.etapa.startsWith("regla correcta")).map((e) => (
              <div key={e.etapa}>
                <div className="flex justify-between text-sm"><span>{e.etapa}</span><span className="font-mono tabular-nums">{n(e.contratos)}</span></div>
                <div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-foreground" style={{ width: `${Math.max(0.5, (100 * Number(e.contratos)) / tope)}%` }} /></div>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>La trampa: análisis ingenuo vs régimen correcto</CardTitle>
            <CardDescription>Contratos de la crisis. Ingenuo = aplicar el procedimiento de la Ley 80 como en tiempos normales.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableBody>
                {embudo.filter((e) => e.etapa.startsWith("analisis") || e.etapa.startsWith("de ellos") || e.etapa.startsWith("regla correcta")).map((e) => (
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
              <TableHead>Regla</TableHead><TableHead>Tipo</TableHead><TableHead>Aplicación</TableHead><TableHead>Severidad</TableHead>
              <TableHead className="text-right">Contratos</TableHead><TableHead className="text-right">Suman puntos</TableHead>
              <TableHead className="text-right">Exceptuados por régimen</TableHead><TableHead className="text-right">Puntos</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(reglas as Fila[]).map((r) => (
              <TableRow key={String(r.regla)} data-state={f.regla === r.regla ? "selected" : undefined}>
                <TableCell><Link className="font-mono underline-offset-4 hover:underline" href={link({ periodo: f.periodo, nivel: f.nivel, regla: String(r.regla) })}>{String(r.regla)}</Link></TableCell>
                <TableCell>{TIPO[String(r.tipo_regla)] ?? String(r.tipo_regla)}</TableCell>
                <TableCell>{r.aplicacion === "CONDICIONADA" ? "Indicador" : "Aplica"}</TableCell>
                <TableCell><Badge variant={tono(String(r.severidad))}>{String(r.severidad)}</Badge></TableCell>
                <TableCell className="text-right font-mono tabular-nums">{n(r.contratos)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{n(r.con_puntos)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{Number(r.exceptuados) ? n(r.exceptuados) : "—"}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{n(r.puntos_max)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      {detalle && <Detalle c={detalle} cerrar={link({ periodo: f.periodo, nivel: f.nivel, regla: f.regla, pagina: f.pagina })} />}

      <section>
        <h2 className="mb-2 text-xl font-semibold">Contratos por score</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-right">Score</TableHead><TableHead>Nivel</TableHead><TableHead>Contrato</TableHead>
              <TableHead>Entidad</TableHead><TableHead>Contratista</TableHead><TableHead className="text-right">Valor</TableHead>
              <TableHead>Régimen</TableHead><TableHead>Reglas</TableHead>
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
                <TableCell className="font-mono text-xs">{(c.reglas as string[]).join(" ")}</TableCell>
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

function Detalle({ c, cerrar }: { c: Fila; cerrar: string }) {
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
          {String(c.regimen).replaceAll("_", " ").toLowerCase()} ·{" "}
          {c.url ? <a className="underline" href={String(c.url)} target="_blank" rel="noreferrer">ver en SECOP II</a> : "sin enlace"}
        </CardDescription>
      </CardHeader>
      <CardContent>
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
              <TableRow key={h.regla}>
                <TableCell className="font-mono">{h.regla}<div className="text-xs text-muted-foreground">{TIPO[h.tipo_regla] ?? h.tipo_regla}</div></TableCell>
                <TableCell><Badge variant={tono(h.severidad)}>{h.severidad}</Badge></TableCell>
                <TableCell className="max-w-xl whitespace-normal">{h.condicion}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{Number(h.valor_observado) ? `${n(h.valor_observado)} ${h.unidad}` : "—"}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{Number(h.umbral) ? `${n(h.umbral)} ${h.unidad}` : "—"}</TableCell>
                <TableCell className="text-xs">{h.fuente}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {Number(h.puntos)}{Number(h.puntos) !== Number(h.puntos_ordinario) && <div className="text-xs text-muted-foreground">ordinario: {Number(h.puntos_ordinario)}</div>}
                </TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell colSpan={6} className="text-right">Suma (score = mín(100, suma))</TableCell>
              <TableCell className="text-right font-mono text-lg tabular-nums">{suma}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
