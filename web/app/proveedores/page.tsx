import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import { io } from "next/cache";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cost } from "@/lib/croma/cliente.ts";
import { cuentaCroma } from "@/lib/croma/proveedor.ts";
import { PERFIL, RUES, ruta } from "@/lib/croma/senales.ts";
import { ACCION_ROL, rolesEn } from "@/lib/permisos.ts";
import { leer, sql } from "@/lib/publico/ch.ts";
import { directorioProveedores, emergencias, parametros, proveedores } from "@/lib/publico/datos.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { Directorio } from "./directorio";
import { Selector, Validar } from "./formularios";

export const metadata = metadatosPagina("/proveedores");

type SP = Record<string, string | string[] | undefined>;
const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const ESTADO: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  VALIDADO: "default", VALIDADO_CON_ALERTA: "secondary", NO_VALIDADO: "destructive", PENDIENTE: "outline",
};

// Lectura pública (las mismas consultas que /api/v1/emergencias/{id}/proveedores, sin PII). Validar exige REVISOR_COMPRAS.
export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-6 py-10 text-muted-foreground">Leyendo proveedores…</p>}>
        <Proveedores searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Proveedores({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  await io();
  const lista = (await emergencias()).filter((x) => x.id !== "observacion");
  const e = uno(sp.e) || String(lista[0]?.id ?? "sismo-demo");
  if (!lista.some((x) => x.id === e)) return <p className="mx-auto max-w-7xl px-6 py-10">No hay emergencia «{e}».</p>;

  const [usuario, prov, prm, creditos, todos] = await Promise.all([
    usuarioActual(), proveedores(e), parametros(e),
    leer<{ endpoint: string; llamadas: number; aciertos_cache: number; creditos_gastados: number; creditos_ahorrados: number }>(sql("15_croma_creditos.sql"), { emergencia_id: "", cuenta: cuentaCroma() }),
    directorioProveedores(),
  ]);
  const p = new Map(prm.parametros.map((x) => [String(x.clave), Number(x.valor_num)]));
  const total = creditos.find((x) => x.endpoint === "(total)");
  const gastados = Number(total?.creditos_gastados ?? 0), tope = p.get("croma_creditos_tope_demo") ?? 0;
  const mis = usuario ? rolesEn(usuario.roles, e) : [];
  const falta = !usuario ? "Ingresá para validar" : mis.includes(ACCION_ROL.validar_proveedor) ? null : `requiere rol ${ACCION_ROL.validar_proveedor}`;
  const [cp, cr] = [cost(ruta(PERFIL)), cost(ruta(RUES))];
  const costo = `Cuesta ${cp + cr} créditos (${PERFIL} ${cp} + ${RUES} ${cr}) o 0 si el NIT está en caché (≤ ${p.get("croma_cache_ttl_horas")} h). ` +
    `Gastados ${gastados} de ${tope}: por encima de ese tope no se consulta la fuente externa.`;

  return (
    <>
      <section className="border-t-4 border-accent bg-ink text-ink-foreground">
        <div className="mx-auto max-w-7xl px-6 pt-8 pb-6">
          <p className="text-sm font-medium tracking-wide text-white/75 uppercase">Proveedores · score S1–S8 · {e}</p>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-6">
            <div>
              <h1 className="text-3xl font-semibold">Validación de proveedores</h1>
              <p className="mt-1 max-w-2xl text-white/80">
                Antes de asignar: RUES y SECOP vía Croma, cada señal con su número, su umbral, su fuente y la fecha del dato.
                Score {"<"} {p.get("score_alerta_min")} valida; desde {p.get("score_alerta_min")} pide segunda firma; desde {p.get("score_no_validado_min")} no se le asigna.
              </p>
            </div>
            <dl className="flex gap-10 tabular-nums">
              <div><dt className="text-sm text-white/75">En esta emergencia</dt><dd className="text-4xl font-semibold">{prov.proveedores.length}</dd></div>
              <div><dt className="text-sm text-white/75">En total</dt><dd className="text-4xl font-semibold">{todos.length}</dd></div>
              <div><dt className="text-sm text-white/75">Créditos Croma</dt><dd className="text-4xl font-semibold">{gastados}<span className="text-lg text-white/70"> / {tope}</span></dd></div>
            </dl>
          </div>
          <div className="mt-6 grid gap-4 lg:grid-cols-[auto_1fr]">
            <Selector e={e} opciones={lista.map((x) => ({ value: String(x.id), label: String(x.id) }))} />
            <Validar e={e} falta={falta} costo={costo} />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-6 px-6 py-8">
        <Directorio filas={todos} alerta={p.get("score_alerta_min") ?? 0} rechazo={p.get("score_no_validado_min") ?? 0} />
        <h2 className="pt-4 text-2xl font-extrabold tracking-tight">Detalle por señal en {e}</h2>
        {prov.proveedores.map((x, i) => {
          const senales = (x.senales as Record<string, unknown>[] | undefined) ?? [];
          // Persona natural efectiva (Ley 1581, ADR 0024): la API ya trae nit vacío y «Persona natural».
          return (
            <Card key={x.nit ? String(x.nit) : `pn-${i}`} className="py-0">
              <div className="flex flex-wrap items-baseline justify-between gap-3 px-4 pt-4">
                <h2 className="text-lg font-semibold">{String(x.razon_social)}{x.nit ? <span className="font-mono text-sm text-muted-foreground"> NIT {String(x.nit)}</span> : <span className="text-sm text-muted-foreground"> · documento reservado (Ley 1581)</span>}</h2>
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="text-sm text-muted-foreground">score</span>
                  <span className="text-2xl font-semibold">{String(x.score_total ?? x.score)}</span>
                  <Badge variant={ESTADO[String(x.estado)] ?? "outline"}>{String(x.estado)}</Badge>
                </div>
              </div>
              <p className="px-4 text-sm text-muted-foreground">
                Matrícula {String(x.fecha_matricula ?? "—")} · RUES {String(x.estado_rues || "—")} · renovada {String(x.ultimo_anio_renovado || "—")} · CIIU {String(x.ciiu || "—")}
              </p>
              {senales.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Señal</TableHead><TableHead className="text-right">Puntos</TableHead><TableHead>Observado</TableHead>
                      <TableHead>Umbral</TableHead><TableHead>Fuente</TableHead><TableHead>Al</TableHead><TableHead>Por qué</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {senales.map((s) => (
                      <TableRow key={String(s.senal)} className={Number(s.disparada) ? "bg-destructive/5" : ""}>
                        <TableCell className="font-mono">{String(s.senal)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{Number(s.disparada) ? `+${String(s.puntos)}` : "0"}</TableCell>
                        <TableCell className="whitespace-nowrap">{String(s.valor ?? "")}</TableCell>
                        <TableCell className="max-w-48 whitespace-normal text-muted-foreground">{String(s.umbral ?? "")}</TableCell>
                        <TableCell>{s.fuente === "NO_EVALUADA" ? <Badge variant="outline">no evaluada</Badge> : <span>{String(s.fuente)}{s.croma_endpoint ? <span className="block font-mono text-xs text-muted-foreground">{String(s.croma_endpoint)}</span> : null}</span>}</TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{s.as_of ? String(s.as_of).slice(0, 10) : "—"}</TableCell>
                        <TableCell className="max-w-xl whitespace-normal">{String(s.detalle ?? "")}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : <p className="px-4 pb-4 text-sm text-muted-foreground">Sin evaluación registrada.</p>}
            </Card>
          );
        })}
        {!prov.proveedores.length && <p className="text-muted-foreground">Sin proveedores en {e}. Validá un NIT para inscribirlo.</p>}
      </div>
    </>
  );
}
