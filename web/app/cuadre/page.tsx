import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import { io } from "next/cache";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { q } from "@/lib/ch.ts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Asignar, Presupuesto } from "./formularios";
import { ColaSobregiro } from "./sobregiro";
import { usuarioActual, usuariosDemo } from "@/lib/sesion.ts";
import { ACCION_ROL, rolesEn, type Rol } from "@/lib/permisos.ts";
import { esEventoPildora } from "@/lib/pildoras/hechos.ts";
import { GenerarPildora } from "../pildoras/formularios";
import { PrepararPqr } from "../pqr/formularios";
import { estadoPorOrigen } from "@/lib/pqr/almacen.ts";

export const metadata = metadatosPagina("/cuadre");

// El cálculo del cuadre es el de db/queries/01_cuadre_actual.sql: una sola fuente, la misma que prueba verificar.sh.
const CUADRE = readFileSync(join(process.cwd(), "../db/queries/01_cuadre_actual.sql"), "utf8");
// Estado → color de la barra y del sello. El texto del estado siempre va escrito: el color nunca es la única señal.
const COLOR: Record<string, string> = {
  ABIERTO: "bg-emerald-600 text-white", ALERTA: "bg-yellow-400 text-yellow-950", CRITICO: "bg-orange-500 text-white",
  BLOQUEADO: "bg-red-600 text-white", SOBREGIRADO: "bg-red-900 text-white",
};
const cop = (n: number | string) => "$" + Math.round(Number(n)).toLocaleString("es-CO");
const mill = (n: number | string) => "$" + (Number(n) / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " M";

// Etiquetas en lenguaje de auditor de las reglas que rechazan (el número de cada una va en el motivo del evento).
const REGLA: Record<string, string> = {
  CUPO: "Cupo agotado o insuficiente", MONTO_MAX: "Excede el máximo por asignación", PROVEEDOR: "Proveedor no validado",
  FIRMAS: "Faltan firmas", R1: "Rol o separación de funciones", MONTO: "Monto inválido", TOTAL: "Reducción mayor al total", RUBRO: "Rubro inexistente",
  ACTOR: "Adición sin compromiso verificado", D5: "Fraccionamiento sin segunda firma", CATALOGO: "Ítem fuera del catálogo", FECHA: "Fecha de factura inválida",
  SOBREPRECIO: "Pago retenido por sobreprecio", SIN_REFERENCIA: "Pago retenido: ítem sin techo", D4: "Pago retenido: casi duplicado",
  D1: "CUFE repetido", D2: "Número + NIT repetido", D3: "Archivo repetido", I2: "Sobre lo asignado", I3: "Pago sin recibido", I4: "Factura sin asignación",
  JUSTIFICACION: "Falta justificación", ALERTA: "Alerta inexistente o ya resuelta",
};

type SP = Record<string, string | string[] | undefined>;

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-6 py-10 text-muted-foreground">Leyendo el libro…</p>}>
        <Cuadre searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Cuadre({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const e = (Array.isArray(sp.e) ? sp.e[0] : sp.e) || "sismo-demo";
  await io(); // sesión y libro se leen en cada petición (Cache Components)
  const [usuario, usuarios, rubros, proveedores, libro, detenido, ultimos, aceptados, liberables, actores, pqrs] = await Promise.all([
    usuarioActual(), usuariosDemo(),
    q<{ rubro: string; nombre: string; total_vigente: string; tope: string; comprometido: string; causado: string; pagado: string; disponible: string; sobregiro: string; uso_pct: number; estado: string }>(CUADRE, { emergencia_id: e }),
    q<{ nit: string; razon_social: string; estado: string }>(
      `SELECT nit, razon_social, toString(e) AS estado FROM (SELECT nit, razon_social, estado AS e FROM proveedores FINAL WHERE emergencia_id = {e:String}) ORDER BY e, nit`, { e }),
    q<{ id: string; ts: string; tipo: string; rubro: string; monto: string; regla: string; motivo: string; usuario: string }>(
      `SELECT id, toString(ts) AS ts, toString(tipo) AS tipo, rubro, monto, regla, motivo, usuario FROM eventos_libro
       WHERE emergencia_id = {e:String} ORDER BY ts DESC, id DESC LIMIT 12`, { e }),
    q<{ regla: string; n: string; bloqueado: string }>(
      `SELECT regla, count() AS n, sum(monto) AS bloqueado FROM eventos_libro
       WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' GROUP BY regla ORDER BY n DESC, regla`, { e }),
    q<{ id: string; ts: string; regla: string; rubro: string; monto: string; motivo: string; usuario: string; intentado: string }>(
      `SELECT id, toString(ts) AS ts, regla, rubro, monto, motivo, usuario, toString(tipo_intentado) AS intentado FROM eventos_libro
       WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' ORDER BY ts DESC, id DESC LIMIT 5`, { e }),
    // Sobregiro aceptado: la última marca SOBREGIRO del rubro es la aceptación (regla ACEPTADO). Igual que leerEstado.
    q<{ r: string; aceptado: string }>(
      `SELECT rubro AS r, argMax(monto, (ts, id)) AS aceptado FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'SOBREGIRO'
       GROUP BY rubro HAVING argMax(regla, (ts, id)) = 'ACEPTADO'`, { e }),
    // Saldo liberable por asignación = asignado − liberado − facturado (salida 2 del sobregiro).
    q<{ id: string; rubro: string; proveedor: string; liberable: string }>(
      `SELECT asignacion_id AS id, anyIf(eventos_libro.rubro, tipo = 'ASIGNACION') AS rubro, anyIf(proveedor_nit, tipo = 'ASIGNACION') AS proveedor,
              sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') - sumIf(monto, tipo = 'FACTURA') AS liberable
       FROM eventos_libro WHERE emergencia_id = {e:String} AND asignacion_id != '' AND tipo IN ('ASIGNACION', 'LIBERACION', 'FACTURA')
       GROUP BY asignacion_id HAVING countIf(tipo = 'ASIGNACION') > 0 AND liberable > 0 ORDER BY liberable DESC`, { e }),
    // Actores (PARAMETROS §8): solo uno VERIFICADO aporta, y nunca más que su compromiso (lo decide la compuerta).
    q<{ id: string; nombre: string; tipo: string; estado: string; compromiso: string; aportado: string }>(
      `SELECT a.id AS id, a.nombre AS nombre, toString(a.tipo) AS tipo, toString(a.estado) AS estado, a.compromiso_monto AS compromiso,
              ifNull(l.ap, 0) AS aportado
       FROM (SELECT * FROM actores FINAL WHERE emergencia_id = {e:String}) AS a
       LEFT JOIN (SELECT actor_id, sumIf(monto, tipo = 'ADICION') - sumIf(monto, tipo = 'REDUCCION') AS ap FROM eventos_libro
                  WHERE emergencia_id = {e:String} AND actor_id != '' AND tipo IN ('ADICION', 'REDUCCION') GROUP BY actor_id) AS l ON l.actor_id = a.id
       ORDER BY a.estado, a.id`, { e }),
    estadoPorOrigen(e), // anomalías que ya tienen PQR viva (ADR 0012)
  ]);
  const nDetenidos = detenido.reduce((a, r) => a + Number(r.n), 0);
  const montoDetenido = detenido.reduce((a, r) => a + Number(r.bloqueado), 0);
  if (!rubros.length) return <p className="mx-auto max-w-7xl px-6 py-10">No hay emergencia «{e}». Cargar la demo: <code>db/apply.sh pnud db/semilla_demo.sql</code></p>;
  // Solo para mostrar el botón deshabilitado con su motivo; la protección es exigir() en cada server action.
  const mis = usuario ? rolesEn(usuario.roles, e) : [];
  const falta = (rol: Rol) => (!usuario ? "Ingresá para operar" : mis.includes(rol) ? null : `requiere rol ${rol}`);
  const firmantes = usuarios.map((u) => ({ id: u.id, nombre: u.nombre, roles: rolesEn(u.roles, e) }));
  // Generar una píldora pide sesión con algún rol en la emergencia (lo exige el servidor).
  const faltaPildora = !usuario ? "Ingresá para generar píldora" : mis.length ? null : `sin rol en ${e}`;
  const aceptado = Object.fromEntries(aceptados.map((a) => [a.r, Number(a.aceptado)]));
  const sobregirados = rubros.filter((r) => Number(r.sobregiro) > 0).map((r) => ({
    rubro: r.rubro, nombre: r.nombre, tope: Number(r.tope), comprometido: Number(r.comprometido), sobregiro: Number(r.sobregiro), aceptado: aceptado[r.rubro] ?? 0,
  }));
  const bloqueados = rubros.filter((r) => r.estado === "BLOQUEADO" || r.estado === "SOBREGIRADO").length;

  return (
    <>
      {/* Franja de color: el vidrio de los controles necesita algo que refractar. Las cifras van en paneles planos. */}
      <section className="bg-gradient-to-br from-[#0468B1] via-[#0b4f8a] to-[#0f766e] text-white">
        <div className="mx-auto max-w-7xl px-6 pt-8 pb-6">
          <p className="text-sm font-medium tracking-wide text-white/75 uppercase">Control integrado · la regla impide gastar · {e}</p>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-6">
            <div>
              <h1 className="text-3xl font-semibold">Cuadre por rubro</h1>
              <p className="mt-1 max-w-xl text-white/80">Cada tope es el total vigente por el peso del rubro, calculado desde el libro en cada lectura.</p>
            </div>
            <dl className="flex gap-10 tabular-nums">
              <div><dt className="text-sm text-white/75">Total vigente</dt><dd className="text-4xl font-semibold">{cop(rubros[0].total_vigente)}</dd></div>
              <div><dt className="text-sm text-white/75">Rubros bloqueados</dt><dd className="text-4xl font-semibold">{bloqueados} / {rubros.length}</dd></div>
            </dl>
          </div>
          <div className="mt-6 grid grid-cols-1 gap-3 lg:grid-cols-2">
            <Asignar e={e} rubros={rubros.map((r) => ({ value: r.rubro, label: `${r.rubro} · ${r.nombre}${r.estado === "ABIERTO" ? "" : ` · ${r.estado}`}` }))} proveedores={proveedores}
              falta={falta(ACCION_ROL.asignar)} firmantes={firmantes} solicitante={usuario?.id ?? null} />
            <Presupuesto e={e} falta={{ ADICION: falta(ACCION_ROL.adicion), REDUCCION: falta(ACCION_ROL.reduccion) }} firmantes={firmantes} solicitante={usuario?.id ?? null}
              actores={actores.map((a) => ({ ...a, compromiso: Number(a.compromiso), aportado: Number(a.aportado) }))} />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-8 px-6 py-8">
        {sobregirados.length > 0 && (
          <ColaSobregiro e={e} filas={sobregirados} falta={falta(ACCION_ROL.resolver_sobregiro)} firmantes={firmantes} solicitante={usuario?.id ?? null}
            origenes={rubros.filter((r) => Number(r.disponible) > 0).map((r) => ({ rubro: r.rubro, nombre: r.nombre, disponible: Number(r.disponible) }))}
            liberables={liberables.map((l) => ({ ...l, liberable: Number(l.liberable) }))} />
        )}
        <section aria-label="Rubros" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rubros.map((r) => (
            <Card key={r.rubro}>
              <CardHeader>
                <CardTitle className="text-base">{r.rubro} · {r.nombre}</CardTitle>
                <CardAction><Badge className={COLOR[r.estado]}>{r.estado}</Badge></CardAction>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="h-3 w-full overflow-hidden rounded-full bg-muted" role="meter" aria-label={`Uso del tope de ${r.nombre}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, r.uso_pct)}>
                  <div className={`h-full rounded-full ${COLOR[r.estado]}`} style={{ width: `${Math.min(100, r.uso_pct)}%` }} />
                </div>
                <dl className="grid grid-cols-2 gap-y-1 text-sm tabular-nums">
                  <dt className="text-muted-foreground">Tope</dt><dd className="text-right">{mill(r.tope)}</dd>
                  <dt className="text-muted-foreground">Comprometido</dt><dd className="text-right">{mill(r.comprometido)} · {r.uso_pct} %</dd>
                  <dt className="text-muted-foreground">Disponible</dt><dd className="text-right font-medium">{mill(r.disponible)}</dd>
                  {Number(r.sobregiro) > 0 && (<><dt className="text-destructive">Sobregiro</dt><dd className="text-right font-medium text-destructive">{mill(r.sobregiro)}</dd></>)}
                </dl>
              </CardContent>
            </Card>
          ))}
        </section>

        <section aria-labelledby="detenido">
          <h2 id="detenido" className="mb-3 text-lg font-semibold">Lo que el sistema detuvo</h2>
          <Card className={nDetenidos ? "border-red-600" : ""}>
            <CardContent className="space-y-4">
              <p className="text-xl">
                {nDetenidos
                  ? <><strong className="text-3xl tabular-nums text-red-700">{nDetenidos}</strong> solicitudes rechazadas por <strong className="tabular-nums">{cop(montoDetenido)}</strong> que no salieron.</>
                  : "Ningún rechazo todavía: cada solicitud que no cumpla una regla quedará aquí con su motivo."}
              </p>
              {nDetenidos > 0 && (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow><TableHead className="text-base">Regla</TableHead><TableHead className="text-right text-base">Cantidad</TableHead><TableHead className="text-right text-base">Monto bloqueado</TableHead></TableRow>
                    </TableHeader>
                    <TableBody>
                      {detenido.map((r) => (
                        <TableRow key={r.regla}>
                          <TableCell className="text-base"><Badge variant="destructive">{r.regla || "—"}</Badge> <span className="ml-2">{REGLA[r.regla] ?? "Otra regla"}</span></TableCell>
                          <TableCell className="text-right text-base tabular-nums">{r.n}</TableCell>
                          <TableCell className="text-right text-base tabular-nums">{Number(r.bloqueado) ? cop(r.bloqueado) : "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <ul className="space-y-2 text-base">
                    {ultimos.map((u, i) => (
                      <li key={i} className="rounded-md border border-red-600/40 bg-red-600/5 p-3">
                        <span className="font-medium">{u.ts.slice(11, 19)} · {u.intentado || "solicitud"} {u.rubro !== "GLOBAL" ? `en ${u.rubro}` : ""} {Number(u.monto) ? `por ${cop(u.monto)}` : ""}</span>
                        <span className="text-muted-foreground"> · {u.usuario}</span>
                        <div>{u.motivo}</div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <GenerarPildora e={e} evento_id={u.id} falta={faltaPildora} />
                          <PrepararPqr e={e} origen="RECHAZO" origen_id={u.id} existente={pqrs.get(u.id)}
                            falta={!usuario ? "Ingresá para preparar PQR" : !mis.length ? `sin rol en ${e}` : null} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </CardContent>
          </Card>
        </section>

        <section aria-labelledby="libro">
          <h2 id="libro" className="mb-3 text-lg font-semibold">Libro · últimos movimientos, rechazos incluidos</h2>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Hora</TableHead><TableHead>Evento · regla</TableHead><TableHead>Rubro</TableHead>
                  <TableHead className="text-right">Monto</TableHead><TableHead>Motivo</TableHead><TableHead>Usuario</TableHead><TableHead><span className="sr-only">Píldora</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {libro.map((v, i) => {
                  const malo = v.tipo === "RECHAZO" || v.tipo === "SOBREGIRO";
                  return (
                    <TableRow key={i} className={malo ? "bg-destructive/5" : ""}>
                      <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{v.ts.slice(11, 19)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge variant={malo ? "destructive" : "secondary"}>{v.tipo}</Badge>
                        {v.regla && <span className="ml-2 font-mono text-xs">{v.regla}</span>}
                      </TableCell>
                      <TableCell>{v.rubro}</TableCell>
                      <TableCell className="text-right tabular-nums">{Number(v.monto) ? cop(v.monto) : ""}</TableCell>
                      <TableCell className="max-w-md whitespace-normal">{v.motivo}</TableCell>
                      <TableCell className="text-muted-foreground">{v.usuario}</TableCell>
                      <TableCell>{esEventoPildora(v.tipo) && <GenerarPildora e={e} evento_id={v.id} falta={faltaPildora} />}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </section>
      </div>
    </>
  );
}
