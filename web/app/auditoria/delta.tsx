import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as d from "@/lib/publico/datos.ts";

// «Desde la corrida anterior» (ADR 0022): lo que cambió entre la última corrida del ciclo de auditoría y la anterior.
// Misma capa pública que /api/v1/contratos/auditoria/delta (sin PII). Cifras grandes y planas: se leen en un proyector.
type Fila = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0).toLocaleString("es-CO");
const cop = (v: unknown) => "$" + Math.round(Number(v ?? 0)).toLocaleString("es-CO");
const hora = (v: unknown) => new Date(String(v).replace(" ", "T") + "Z").toLocaleString("es-CO", { timeZone: "America/Bogota" });
const tono = (nivel: string) => (nivel === "CRITICO" ? "destructive" : nivel === "ALTO" ? "default" : nivel === "MEDIO" ? "secondary" : "outline");

// Recibe searchParams solo para leer en cada request (como Contenido): el delta cambia con cada corrida, no se prerenderiza.
export async function Delta({ searchParams }: { searchParams: Promise<unknown> }) {
  await searchParams;
  const [todo, cambios] = await Promise.all([
    d.auditoriaDelta(new URLSearchParams({ limite: "1" })),
    d.auditoriaDelta(new URLSearchParams({ tipo: "ENTRA_MEDIO_O_MAS", limite: "10" })),
  ]);
  const r = todo.resumen as Fila | null;
  if (!r) return null;
  const cifras: [string, unknown, string?][] = [
    ["CRÍTICO nuevos", r.criticos_nuevos, "?critico_nuevo=1"],
    ["Entran a MEDIO o más", r.entran_medio_o_mas, "?tipo=ENTRA_MEDIO_O_MAS"],
    ["Salen de MEDIO o más", r.salen_medio_o_mas, "?tipo=SALE_MEDIO_O_MAS"],
    ["Cambios de nivel", r.cambios_nivel],
    ["Hallazgos nuevos", r.hallazgos_nuevos, "?tipo=HALLAZGO_NUEVO"],
    ["Hallazgos desaparecidos", r.hallazgos_desaparecidos, "?tipo=HALLAZGO_DESAPARECIDO"],
    ["Contratistas nuevos verificados con Croma", r.contratistas_auditados, "?tipo=CONTRATISTA_AUDITADO"],
  ];
  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle>Desde la corrida anterior</CardTitle>
        <CardDescription>
          {Number(r.hay_anterior)
            ? <>Corrida <span className="font-mono">{String(r.corrida_actual)}</span> ({hora(r.ts_actual)}) frente a{" "}
                <span className="font-mono">{String(r.corrida_anterior)}</span> ({hora(r.ts_anterior)}). Los agentes reingestan SECOP y la TVEC,
                recalculan y puntúan solos una vez al día; los niveles se comparan con los cortes vigentes.</>
            : "Primera corrida: todavía no hay con qué comparar."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {Number(r.hay_anterior) > 0 && (
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {cifras.map(([etiqueta, valor, q]) => (
              <div key={etiqueta} className="rounded-md border p-3">
                <div className="font-mono text-2xl tabular-nums">
                  {q && Number(valor) ? <a className="underline-offset-4 hover:underline" href={`/api/v1/contratos/auditoria/delta${q}`}>{n(valor)}</a> : n(valor)}
                </div>
                <div className="text-xs text-muted-foreground">{etiqueta}</div>
              </div>
            ))}
          </div>
        )}
        <p className="mb-4 text-sm text-muted-foreground">
          Contratistas de la crisis sin verificar con Croma: <span className="font-mono tabular-nums text-foreground">{n(r.contratistas_sin_auditar)}</span>{" "}
          por {cop(r.valor_sin_auditar)}. Cada ciclo verifica los nuevos de mayor valor hasta su presupuesto de créditos; el resto sigue{" "}
          <span className="font-mono">NO_AUDITADO</span>, que no significa limpio.
        </p>
        {(cambios.datos as Fila[]).length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Contrato</TableHead><TableHead>Entidad</TableHead><TableHead className="text-right">Valor</TableHead>
                <TableHead>Antes</TableHead><TableHead>Ahora</TableHead><TableHead className="text-right">Score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(cambios.datos as Fila[]).map((c) => (
                <TableRow key={String(c.id_contrato)}>
                  <TableCell><Link className="font-mono underline-offset-4 hover:underline" href={`?id=${encodeURIComponent(String(c.id_contrato))}`}>{String(c.id_contrato)}</Link></TableCell>
                  <TableCell className="max-w-64 truncate" title={String(c.entidad)}>{String(c.entidad)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{cop(c.valor)}</TableCell>
                  <TableCell><Badge variant="outline">{String(c.nivel_anterior)}</Badge></TableCell>
                  <TableCell><Badge variant={tono(String(c.nivel_actual))}>{String(c.nivel_actual)}</Badge></TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{String(c.score_anterior)} → {String(c.score_actual)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
