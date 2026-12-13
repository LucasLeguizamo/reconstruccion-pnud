import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ACCION_ROL, rolesEn } from "@/lib/permisos.ts";
import { grupo, noEditable, rango, unidadVisible } from "@/lib/parametros.ts";
import { alertas, emergencias, parametros, parametrosHistorial } from "@/lib/publico/datos.ts";
import { usuarioActual, usuariosDemo } from "@/lib/sesion.ts";
import { Selector, TablaParametros, type FilaParametro } from "./formularios";

export const metadata = metadatosPagina("/parametros");

type SP = Record<string, string | string[] | undefined>;
const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const fecha = (t: unknown) => String(t ?? "").replace("T", " ").slice(0, 19);

// Lectura pública (sin login), con las mismas consultas que /api/v1/emergencias/{id}/parametros e /historial.
export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-6 py-10 text-muted-foreground">Leyendo parámetros vigentes…</p>}>
        <Parametros searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function historialCompleto(e: string) {
  const filas: Record<string, unknown>[] = [];
  for (let p = 1; ; p++) {
    const r = await parametrosHistorial(e, new URLSearchParams({ pagina: String(p), limite: "500" }));
    filas.push(...r.datos);
    if (!r.hay_mas) return filas;
  }
}

async function Parametros({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  await io(); // sesión y parámetros se leen en cada petición (Cache Components)
  const lista = await emergencias();
  const e = uno(sp.e) || String(lista.find((x) => x.id !== "observacion")?.id ?? "sismo-demo");
  const clave = uno(sp.clave);
  if (!lista.some((x) => x.id === e)) return <p className="mx-auto max-w-7xl px-6 py-10">No hay emergencia «{e}».</p>;

  const [usuario, usuarios, vig, hist, p1, r1] = await Promise.all([
    usuarioActual(), usuariosDemo(), parametros(e), historialCompleto(e),
    alertas(e, new URLSearchParams({ regla: "P1", calculadas: "0", limite: "10" })),
    alertas(e, new URLSearchParams({ regla: "R1", calculadas: "0", limite: "50" })),
  ]);
  // Sección de PARAMETROS.md: la `fuente` de la semilla global v1 de cada clave.
  const seccion = new Map<string, string>();
  for (const h of hist) if (h.emergencia_id === "*" && Number(h.version) === 1) seccion.set(String(h.clave), String(h.fuente ?? "").replace(/^PARAMETROS\.md\s*/, ""));

  const mis = usuario ? rolesEn(usuario.roles, e) : [];
  const falta = !usuario ? "Ingresá para operar" : mis.includes(ACCION_ROL.cambiar_parametros) ? null : `requiere rol ${ACCION_ROL.cambiar_parametros}`;
  const filas: FilaParametro[] = vig.parametros.map((p) => {
    const k = String(p.clave), u = String(p.unidad ?? "");
    return {
      clave: k, valor: p.valor_txt ? String(p.valor_txt) : String(Number(p.valor_num)), unidad: unidadVisible(k, u),
      origen: String(p.origen), version: Number(p.version), vigente_desde: fecha(p.vigente_desde), seccion: seccion.get(k) ?? "",
      noEditable: noEditable(k, u, String(p.valor_txt ?? "")), rango: rango(k, u)?.texto ?? "", grupo: grupo(k),
    };
  });
  const firmantes = usuarios.map((u) => ({ id: u.id, nombre: u.nombre, roles: rolesEn(u.roles, e) }));
  const historial = clave ? hist.filter((h) => h.clave === clave) : [];
  const rechazos = [...p1.registradas, ...r1.registradas.filter((a) => String(a.detalle).includes("cambiar parámetro") || String(a.detalle).includes("cambio de parámetros"))]
    .sort((a, b) => String(b.ts).localeCompare(String(a.ts))).slice(0, 10);
  const overrides = filas.filter((f) => f.origen === "emergencia").length;

  return (
    <>
      <section className="bg-gradient-to-br from-[#0468B1] via-[#0b4f8a] to-[#0f766e] text-white">
        <div className="mx-auto max-w-7xl px-6 pt-8 pb-6">
          <p className="text-sm font-medium tracking-wide text-white/75 uppercase">Parámetros vigentes · lectura pública · {e}</p>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-6">
            <div>
              <h1 className="text-3xl font-semibold">Umbrales y topes de la emergencia</h1>
              <p className="mt-1 max-w-2xl text-white/80">
                Cada cambio es una versión nueva, con quién, cuándo y por qué. Rige desde que se registra: las alertas ya
                emitidas conservan su umbral y el semáforo del cuadre se recalcula al leer.
              </p>
            </div>
            <dl className="flex gap-10 tabular-nums">
              <div><dt className="text-sm text-white/75">Claves</dt><dd className="text-4xl font-semibold">{filas.length}</dd></div>
              <div><dt className="text-sm text-white/75">Propias de {e}</dt><dd className="text-4xl font-semibold">{overrides}</dd></div>
            </dl>
          </div>
          <div className="mt-6">
            <Selector e={e} opciones={lista.map((x) => ({ value: String(x.id), label: String(x.id) }))} />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-8 px-6 py-8">
        {clave && (
          <section aria-labelledby="historial">
            <div className="mb-3 flex items-baseline justify-between gap-4">
              <h2 id="historial" className="text-lg font-semibold">Historial de <span className="font-mono">{clave}</span> · todas las versiones</h2>
              <Link href={`/parametros?e=${encodeURIComponent(e)}`} className="text-sm underline-offset-4 hover:underline">Cerrar historial</Link>
            </div>
            <Card className="py-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vigente desde</TableHead><TableHead>Alcance</TableHead><TableHead className="text-right">Versión</TableHead>
                    <TableHead className="text-right">Valor</TableHead><TableHead>Quién</TableHead><TableHead>Motivo</TableHead><TableHead>Fuente</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historial.map((h, i) => (
                    <TableRow key={i}>
                      <TableCell className="whitespace-nowrap tabular-nums">{fecha(h.vigente_desde)}</TableCell>
                      <TableCell>{h.emergencia_id === "*" ? <Badge variant="secondary">global</Badge> : <Badge>{String(h.emergencia_id)}</Badge>}</TableCell>
                      <TableCell className="text-right tabular-nums">v{String(h.version)}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{h.valor_txt ? String(h.valor_txt) : String(Number(h.valor_num))}</TableCell>
                      <TableCell className="whitespace-nowrap">{String(h.usuario)}</TableCell>
                      <TableCell className="max-w-md whitespace-normal">{String(h.motivo)}</TableCell>
                      <TableCell className="text-muted-foreground">{String(h.fuente)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </section>
        )}

        <TablaParametros e={e} filas={filas} falta={falta} clave={clave} firmantes={firmantes} solicitante={usuario?.id ?? null} />

        <section aria-labelledby="rechazos">
          <h2 id="rechazos" className="mb-3 text-lg font-semibold">Cambios rechazados · P1 validación, R1 rol</h2>
          {rechazos.length ? (
            <Card className="py-0">
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Hora</TableHead><TableHead>Regla</TableHead><TableHead>Clave / usuario</TableHead><TableHead>Por qué</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {rechazos.map((a) => (
                    <TableRow key={String(a.id)} className="bg-destructive/5">
                      <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{fecha(a.ts)}</TableCell>
                      <TableCell><Badge variant="destructive">{String(a.regla)}</Badge></TableCell>
                      <TableCell className="font-mono text-xs">{String(a.entidad_id)}</TableCell>
                      <TableCell className="max-w-2xl whitespace-normal">{String(a.detalle)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          ) : <p className="text-muted-foreground">Sin cambios rechazados en {e}.</p>}
        </section>
      </div>
    </>
  );
}
