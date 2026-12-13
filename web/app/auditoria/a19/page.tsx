import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as d from "@/lib/publico/datos.ts";

export const metadata = { title: "A19 priorizada · Auditoría" };

// Cola de revisión de A19 (urgencia DL 1420 cuyo objeto no menciona el sismo), ordenada por un modelo System One
// (docs/JEV.md, ADR 0020). Modo OBSERVACION: no cambia el score ni los hallazgos. Lee la misma capa que
// /api/v1/contratos/auditoria/a19; cada fila muestra el objeto literal, la elección, sus probabilidades y la regla de código.
type SP = Record<string, string | string[] | undefined>;
type Fila = Record<string, unknown>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const n = (v: unknown) => Number(v).toLocaleString("es-CO");
const millones = (v: unknown) => "$" + Math.round(Number(v) / 1e6).toLocaleString("es-CO") + " M";
const pct = (v: unknown) => Math.round(100 * Number(v)) + " %";
const ETIQUETA: Record<string, string> = {
  PRIORIDAD_ALTA: "Revisar primero",
  REVISAR_REGIMEN: "Otro evento",
  REVISAR_ESTUDIOS_PREVIOS: "Ver estudios previos",
  CONEXIDAD_PLAUSIBLE: "Conexidad plausible",
  REQUIERE_REVISION: "Incierto",
};
const tono = (p: string) => (p === "PRIORIDAD_ALTA" ? "destructive" : p === "REVISAR_REGIMEN" ? "default" : p === "CONEXIDAD_PLAUSIBLE" ? "outline" : "secondary");

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 py-8">
      <header className="mb-6">
        <p className="text-sm uppercase tracking-wide text-muted-foreground">
          <Link href="/auditoria" className="underline-offset-4 hover:underline">Auditoría</Link> · regla A19 · System One
        </p>
        <h1 className="text-3xl font-semibold">A19 priorizada: qué urgencias del sismo mirar primero</h1>
        <p className="mt-1 max-w-3xl text-muted-foreground">
          A19 marca todo contrato por urgencia manifiesta del DL 1420 cuyo objeto no menciona el sismo: no distingue. Un modelo
          System One lee el objeto de cada uno y responde qué necesidad describe; el código convierte esa respuesta en una
          prioridad con una regla fija. Es un orden de revisión, no un hallazgo nuevo.
        </p>
        <Badge variant="outline" className="mt-3">OBSERVACIÓN · no cambia el score ni bloquea nada</Badge>
      </header>
      <Suspense fallback={<p className="text-muted-foreground">Consultando ClickHouse…</p>}>
        <Contenido searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Contenido({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const f = { prioridad: one(sp.prioridad), pagina: one(sp.pagina) };
  const q = new URLSearchParams(Object.entries({ ...f, limite: "50" }).filter(([, v]) => v));
  const res = await d.auditoriaA19(q);
  const link = (c: Partial<typeof f>) => "?" + new URLSearchParams(Object.entries({ ...f, pagina: "", ...c }).filter(([, v]) => v)).toString();
  const corrida = res.corrida as Fila | null;
  if (!corrida) return <p className="text-muted-foreground">Sin corridas: <span className="font-mono">node scripts/jev-vinculacion.ts --guardar</span>.</p>;
  const resumen = res.resumen as Fila[];
  const total = resumen.reduce((s, r) => s + Number(r.contratos), 0);

  return (
    <>
      <section className="mb-8 grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>{n(total)} alertas A19 → {n(resumen.find((r) => r.prioridad === "PRIORIDAD_ALTA")?.contratos ?? 0)} para mirar primero</CardTitle>
            <CardDescription>Cada prioridad sale de una regla de código sobre la respuesta del modelo. Clic para filtrar.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Prioridad</TableHead><TableHead>Regla</TableHead>
                  <TableHead className="text-right">Contratos</TableHead><TableHead className="text-right">Objetos distintos</TableHead><TableHead className="text-right">Valor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {resumen.map((r) => (
                  <TableRow key={String(r.prioridad)} data-state={f.prioridad === r.prioridad ? "selected" : undefined}>
                    <TableCell>
                      <Link href={link({ prioridad: f.prioridad === r.prioridad ? "" : String(r.prioridad) })}>
                        <Badge variant={tono(String(r.prioridad))}>{ETIQUETA[String(r.prioridad)] ?? String(r.prioridad)}</Badge>
                      </Link>
                    </TableCell>
                    <TableCell className="max-w-md whitespace-normal text-sm">{String(r.regla)}</TableCell>
                    <TableCell className="text-right font-mono text-lg tabular-nums">{n(r.contratos)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{n(r.objetos)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{millones(r.valor)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Cómo se obtuvo</CardTitle>
            <CardDescription>Reproducible sin volver a llamar al modelo.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div>Modelo: <span className="font-mono">{String(corrida.modelo)}</span> ({String(corrida.proveedor)})</div>
            <div>Preguntas: <span className="font-mono">{String(corrida.version_preguntas)}</span> (lib/jev/vinculacion.ts)</div>
            <div>Corrida: {new Date(String(corrida.ts).replace(" ", "T") + "Z").toLocaleString("es-CO", { timeZone: "America/Bogota" })}</div>
            <div>Contratos evaluados: <span className="font-mono">{n(corrida.contratos)}</span></div>
            <p className="pt-2 text-muted-foreground">
              La probabilidad ordena la cola; no prueba nada. La precisión del modelo contra objetos etiquetados (aún sin
              confirmar por un auditor) está en <span className="font-mono">docs/evaluaciones/</span>.
            </p>
          </CardContent>
        </Card>
      </section>

      <section>
        <h2 className="mb-2 text-xl font-semibold">Contratos{f.prioridad ? ` · ${ETIQUETA[f.prioridad] ?? f.prioridad}` : ""}, por prioridad y valor</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Prioridad</TableHead><TableHead>Contrato</TableHead><TableHead>Entidad</TableHead>
              <TableHead>Objeto (literal de SECOP)</TableHead><TableHead>Respuesta del modelo</TableHead><TableHead className="text-right">Valor</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(res.datos as Fila[]).map((c) => {
              const ps = Object.entries(c.probabilidades as Record<string, number>).sort((a, b) => b[1] - a[1]);
              return (
                <TableRow key={String(c.id_contrato)}>
                  <TableCell><Badge variant={tono(String(c.prioridad))}>{ETIQUETA[String(c.prioridad)] ?? String(c.prioridad)}</Badge></TableCell>
                  <TableCell className="font-mono text-xs">
                    <a className="underline-offset-4 hover:underline" href={String(c.url)} target="_blank" rel="noreferrer">{String(c.id_contrato)}</a>
                    <div className="text-muted-foreground">{String(c.fecha_firma).slice(0, 10)}</div>
                  </TableCell>
                  <TableCell className="max-w-56 whitespace-normal text-xs">{String(c.entidad)}<div className="text-muted-foreground">{String(c.departamento)}</div></TableCell>
                  <TableCell className="max-w-md whitespace-normal text-sm">{String(c.objeto)}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs" title={String(c.regla)}>
                    {ps.map(([k, v]) => (
                      <div key={k} className={k === c.eleccion ? "font-semibold" : "text-muted-foreground"}>
                        <span className="font-mono">{k}</span> {pct(v)}
                      </div>
                    ))}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{millones(c.valor)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <div className="mt-3 flex gap-4 text-sm">
          {res.pagina > 1 && <Link className="underline" href={link({ pagina: String(res.pagina - 1) })}>← anterior</Link>}
          <span className="text-muted-foreground">página {res.pagina}</span>
          {res.hay_mas && <Link className="underline" href={link({ pagina: String(res.pagina + 1) })}>siguiente →</Link>}
          <a className="ml-auto underline" href={`/api/v1/contratos/auditoria/a19?${q}`}>esta vista en JSON</a>
        </div>
      </section>
    </>
  );
}
