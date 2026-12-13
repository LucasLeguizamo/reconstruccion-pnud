import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import * as d from "@/lib/publico/datos.ts";

// Destilado y cobertura (AUDITORIA_CRISIS §9). Misma capa pública que /api/v1/contratos/auditoria/destilado y /cobertura:
// solo conteos y sumas, sin contratistas. Cifras planas en tablas: se leen en un proyector. Ningún número vive aquí.
type Fila = Record<string, unknown>;
const n = (v: unknown) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("es-CO"));
const pct = (v: unknown) => (v === null || v === undefined ? "—" : Number(v).toLocaleString("es-CO", { maximumFractionDigits: 2 }) + " %");
// Millones de pesos: las cifras van de $100 M a $13 billones y en pesos exactos no caben en una pantalla.
const mm = (v: unknown) => (v === null || v === undefined ? "—" : "$" + Math.round(Number(v) / 1e6).toLocaleString("es-CO") + " M");

export async function Destilado({ corrida }: { corrida: Fila | null }) {
  const etapas = (await d.auditoriaDestilado()) as Fila[];
  const embudo = etapas.filter((e) => e.grupo === "EMBUDO");
  const sinRevisar = etapas.filter((e) => e.grupo === "SIN_REVISAR");
  const base = Math.max(Number(embudo[0]?.contratos ?? 0), 1);
  const filas = (xs: Fila[], barra: boolean) => xs.map((e) => (
    <TableRow key={String(e.clave)}>
      <TableCell className="max-w-md whitespace-normal">
        <div>{String(e.etapa)}</div>
        {barra && <div className="mt-1 h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-foreground" style={{ width: `${Math.max(0.5, (100 * Number(e.contratos)) / base)}%` }} /></div>}
      </TableCell>
      <TableCell className="text-right font-mono text-lg tabular-nums">{n(e.contratos)}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{mm(e.valor_cop)}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{n(e.contratos_crisis)}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{mm(e.valor_crisis_cop)}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{n(e.contratos_pre)}</TableCell>
      <TableCell className="text-right font-mono tabular-nums">{mm(e.valor_pre_cop)}</TableCell>
    </TableRow>
  ));
  const cabecera = (titulo: string) => (
    <TableHeader>
      <TableRow>
        <TableHead>{titulo}</TableHead><TableHead className="text-right">Contratos</TableHead><TableHead className="text-right">Valor</TableHead>
        <TableHead className="text-right">Crisis</TableHead><TableHead className="text-right">Valor crisis</TableHead>
        <TableHead className="text-right">Antes del sismo</TableHead><TableHead className="text-right">Valor antes</TableHead>
      </TableRow>
    </TableHeader>
  );
  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle>Destilado: de todo SECOP a lo que hay que revisar primero</CardTitle>
        <CardDescription>
          {corrida
            ? <>Corrida <span className="font-mono">{String(corrida.corrida_id)}</span> del{" "}
                {new Date(String(corrida.ts).replace(" ", "T") + "Z").toLocaleString("es-CO", { timeZone: "America/Bogota" })} ·{" "}
                {n(corrida.creditos_croma)} créditos de Croma gastados en verificar contratistas. </>
            : "Sin corridas de db/auditoria/correr.sh. "}
          Cada etapa filtra la anterior, salvo la última: la compuerta frena por nivel, no solo los CRÍTICO. Valores en millones de
          pesos. Un nivel es una razón para revisar, no una prueba.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <Table>
          {cabecera("Etapa")}
          <TableBody>{filas(embudo, true)}</TableBody>
        </Table>
        <div>
          <h3 className="mb-1 font-medium">No está limpio: no se revisó</h3>
          <p className="mb-2 max-w-3xl text-sm text-muted-foreground">
            Un contrato sin hallazgos de contratista porque su contratista no se verificó no «cumple» esas reglas: no se corrieron.
            Un hallazgo con evidencia vencida sigue a la vista y no suma hasta tener un dato actual.
          </p>
          <Table>
            {cabecera("Sin revisar")}
            <TableBody>{filas(sinRevisar, false)}</TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

const ESTADO: Record<string, { texto: string; variante: "secondary" | "outline" | "destructive" }> = {
  COBERTURA: { texto: "Cobertura", variante: "secondary" },
  PARCIAL: { texto: "Parcial", variante: "outline" },
  SIN_COBERTURA: { texto: "Sin cobertura", variante: "destructive" },
};
const GRANO: Record<string, string> = {
  CONTRATO: "contratos", LINEA_DE_COMPRA: "líneas de compra", PROCESO: "procesos", ENTIDAD: "entidades", CONTRATISTA: "contratistas",
  ASIGNACION: "asignaciones", FACTURA: "facturas", EVENTO_LIBRO: "eventos",
};
const enCompuerta = (r: Fila) => /compuerta|eventos_libro/.test(String(r.fuente_conteo ?? ""));

function Regla({ r }: { r: Fila }) {
  const grano = GRANO[String(r.grano)] ?? "";
  if (r.aplicacion === "PENDIENTE")
    return <li><span className="font-mono">{String(r.regla)}</span> <span className="text-muted-foreground">reservada: sin fuente, no se evalúa</span></li>;
  return (
    <li title={String(r.fuente_conteo ?? "")}>
      <span className="font-mono">{String(r.regla)}</span>{" "}
      <span className="font-mono tabular-nums">{n(r.hallazgos)}</span>
      {r.universo !== null && r.universo !== undefined
        ? <span className="text-muted-foreground"> de {n(r.universo)} {grano} ({pct(r.tasa_pct)})</span>
        : <span className="text-muted-foreground"> {grano}</span>}
      {Number(r.evidencia_vencida) > 0 && <span className="text-muted-foreground"> · {n(r.evidencia_vencida)} vencida</span>}
      {enCompuerta(r) && <span className="text-muted-foreground"> · compuerta</span>}
    </li>
  );
}

export async function Cobertura() {
  const tipos = (await d.auditoriaCobertura()) as (Fila & { detalle: Fila[] })[];
  const cuenta = (e: string) => tipos.filter((t) => t.estado === e).length;
  return (
    <Card className="mb-8">
      <CardHeader>
        <CardTitle>Qué irregularidades busca la auditoría y cuáles no puede ver</CardTitle>
        <CardDescription>
          {tipos.length} tipos de irregularidad: {cuenta("COBERTURA")} con cobertura, {cuenta("PARCIAL")} parciales y{" "}
          {cuenta("SIN_COBERTURA")} sin cobertura. Por regla: cuántos marca hoy y sobre qué universo. «Contratos marcados» cuenta
          los contratos SECOP distintos que marca al menos una regla del tipo. Las reglas de la compuerta (D, SOBREPRECIO, R1,
          S9, recibido) cuentan lo que pasó por ella en las emergencias reales: hoy, los contratos del sismo publicados en SECOP II;
          las de facturas siguen en cero hasta que se cargue la primera factura. Un hallazgo es una razón
          para revisar, no una prueba (NORMATIVA §7.8).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tipo</TableHead><TableHead>Reglas: hallazgos de hoy</TableHead><TableHead>Fuente</TableHead>
              <TableHead className="text-right">Contratos marcados</TableHead><TableHead>Estado y por qué</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tipos.map((t) => {
              const e = ESTADO[String(t.estado)] ?? { texto: String(t.estado), variante: "outline" as const };
              return (
                <TableRow key={String(t.codigo)}>
                  <TableCell className="max-w-48 whitespace-normal font-medium">{String(t.nombre)}</TableCell>
                  <TableCell className="min-w-56 whitespace-normal text-sm">
                    {t.detalle.length ? <ul className="space-y-0.5">{t.detalle.map((r) => <Regla key={String(r.regla)} r={r} />)}</ul>
                      : <span className="text-muted-foreground">ninguna regla</span>}
                  </TableCell>
                  <TableCell className="max-w-56 whitespace-normal text-xs">{String(t.fuente)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {t.contratos === null || t.contratos === undefined ? "—" : <>
                      <div className="text-lg">{n(t.contratos)}</div>
                      <div className="text-xs text-muted-foreground">{pct(t.tasa_pct)} · {mm(t.valor_cop)}</div>
                    </>}
                  </TableCell>
                  <TableCell className="max-w-md whitespace-normal">
                    <Badge variant={e.variante}>{e.texto}</Badge>
                    <div className="mt-1 text-xs text-muted-foreground">{String(t.motivo)}</div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <p className="mt-2 text-sm text-muted-foreground">
          En JSON: <Link prefetch={false} className="underline" href="/api/v1/contratos/auditoria/destilado">destilado</Link> ·{" "}
          <Link prefetch={false} className="underline" href="/api/v1/contratos/auditoria/cobertura">cobertura</Link>.
        </p>
      </CardContent>
    </Card>
  );
}
