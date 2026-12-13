import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usuarioActual, usuariosDemo } from "@/lib/sesion.ts";
import { ACCION_ROL, rolesEn, type Rol } from "@/lib/permisos.ts";
import { Ciclo, Retenciones, type FacturaOpcion } from "./formularios";
import { PrepararPqr } from "../pqr/formularios";
import { estadoPorOrigen } from "@/lib/pqr/almacen.ts";

export const metadata = metadatosPagina("/factura");

type SP = Record<string, string | string[] | undefined>;
const cop = (n: number | string) => "$" + Math.round(Number(n)).toLocaleString("es-CO");
// El texto del estado siempre va escrito: el color nunca es la única señal.
const ESTADO: Record<string, string> = {
  PAGADA: "bg-emerald-600 text-white", RECIBIDA: "bg-sky-600 text-white", PENDIENTE_SOPORTE: "bg-yellow-400 text-yellow-950",
  RECHAZADA: "bg-red-600 text-white", CARGADA: "bg-neutral-400 text-white",
};

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-6 py-10 text-muted-foreground">Leyendo el libro…</p>}>
        <Facturas searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Facturas({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const e = (Array.isArray(sp.e) ? sp.e[0] : sp.e) || "sismo-demo";
  await io(); // sesión y libro se leen en cada petición
  const [usuario, usuarios, asignaciones, items, facturas, lineas, retenciones, rechazos, pqrs] = await Promise.all([
    usuarioActual(), usuariosDemo(),
    // Saldo por facturar de cada asignación = asignado − liberado − facturado (invariante 2).
    q<{ id: string; rubro: string; nit: string; razon: string; saldo: string }>(
      `SELECT l.id AS id, l.r AS rubro, l.nit AS nit, coalesce(p.razon_social, l.nit) AS razon, l.saldo AS saldo FROM (
         SELECT asignacion_id AS id, anyIf(rubro, tipo = 'ASIGNACION') AS r, anyIf(proveedor_nit, tipo = 'ASIGNACION') AS nit,
                sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') - sumIf(monto, tipo = 'FACTURA') AS saldo
         FROM eventos_libro WHERE emergencia_id = {e:String} AND asignacion_id != '' AND tipo IN ('ASIGNACION', 'LIBERACION', 'FACTURA')
         GROUP BY asignacion_id HAVING countIf(tipo = 'ASIGNACION') > 0 AND saldo > 0) AS l
       LEFT JOIN (SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = {e:String}) AS p ON p.nit = l.nit
       ORDER BY l.r, l.id`, { e }),
    q<{ codigo: string; nombre: string; unidad: string; techo: string | null }>(
      `SELECT codigo, nombre, unidad, if((isNull(techo_vigente_desde) OR techo_vigente_desde <= today()) AND (isNull(techo_vigente_hasta) OR techo_vigente_hasta >= today()),
              precio_techo, NULL) AS techo
       FROM catalogo_items FINAL WHERE activo = 1 ORDER BY rubro, codigo`),
    q<{ id: string; numero: string; nit: string; total: string; causado: string | null; pagado: string | null; estado: string; asignacion_id: string }>(
      `SELECT id, numero_factura AS numero, nit, total, causado, pagado, estado, asignacion_id FROM v_facturas_estado
       WHERE emergencia_id = {e:String} ORDER BY id DESC LIMIT 1 BY id`, { e }),
    q<{ factura_id: string; linea: number; item: string; cantidad: number; precio: string }>(
      `SELECT factura_id, linea, item_catalogo AS item, toFloat64(cantidad) AS cantidad, precio_unitario AS precio FROM factura_items
       WHERE emergencia_id = {e:String} ORDER BY factura_id, linea LIMIT 1 BY factura_id, linea`, { e }),
    q<{ id: string; entidad_id: string; regla: string; nivel: string; detalle: string }>(
      `SELECT id, entidad_id, regla, toString(nivel) AS nivel, detalle FROM alertas FINAL
       WHERE emergencia_id = {e:String} AND entidad_tipo = 'FACTURA' AND estado = 'ABIERTA' ORDER BY ts`, { e }),
    q<{ ts: string; regla: string; intentado: string; factura_id: string; monto: string; motivo: string; usuario: string }>(
      `SELECT toString(ts) AS ts, regla, toString(tipo_intentado) AS intentado, factura_id, monto, motivo, usuario FROM eventos_libro
       WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' AND tipo_intentado IN ('FACTURA', 'RECIBIDO', 'PAGO', 'RESOLVER_ALERTA')
       ORDER BY ts DESC, id DESC LIMIT 12`, { e }),
    estadoPorOrigen(e), // alertas que ya tienen PQR viva (ADR 0012)
  ]);
  // Solo para mostrar el botón deshabilitado con su motivo; la protección es exigir() en cada server action.
  const mis = usuario ? rolesEn(usuario.roles, e) : [];
  const falta = (rol: Rol) => (!usuario ? "Ingresá para operar" : mis.includes(rol) ? null : `requiere rol ${rol}`);
  const porFactura = Object.groupBy(lineas, (l) => l.factura_id);
  const alertasDe = Object.groupBy(retenciones, (a) => a.entidad_id);
  const firmantes = usuarios.map((u) => ({ id: u.id, nombre: u.nombre, roles: rolesEn(u.roles, e) }));
  // Alertas BLOQUEA abiertas de facturas aceptadas: las que retienen un pago y se resuelven con dos firmas.
  const aceptadas = new Map(facturas.filter((f) => f.estado !== "RECHAZADA" && f.estado !== "CARGADA").map((f) => [f.id, f.numero]));
  const retenidas = retenciones.filter((a) => a.nivel === "BLOQUEA" && aceptadas.has(a.entidad_id))
    .map((a) => ({ id: a.id, factura: aceptadas.get(a.entidad_id)!, regla: a.regla, detalle: a.detalle }));
  const opciones: FacturaOpcion[] = facturas.map((f) => ({
    id: f.id, numero: f.numero, nit: f.nit, total: Number(f.total), causado: Number(f.causado ?? 0), pagado: Number(f.pagado ?? 0), estado: f.estado,
    lineas: (porFactura[f.id] ?? []).map((l) => ({ linea: Number(l.linea), item: l.item, cantidad: Number(l.cantidad), precio: Number(l.precio) })),
  }));

  return (
    <>
      <section className="bg-gradient-to-br from-[#0468B1] via-[#0b4f8a] to-[#0f766e] text-white">
        <div className="mx-auto max-w-7xl px-6 pt-8 pb-6">
          <p className="text-sm font-medium tracking-wide text-white/75 uppercase">Control integrado · ningún peso sale sin pasar la compuerta · {e}</p>
          <h1 className="mt-2 text-3xl font-semibold">Factura → recibido → pago</h1>
          <p className="mt-1 max-w-3xl text-white/80">
            Una factura cuelga de una asignación del mismo proveedor y no puede superarla; sin constancia de recibido no hay causado ni pago;
            quien recibe no paga; un precio sobre el techo del catálogo retiene el giro. <Link href={`/cuadre?e=${e}`} className="underline">Ver el cuadre</Link>
          </p>
          <div className="mt-6">
            <Ciclo e={e} items={items.map((i) => ({ ...i, techo: i.techo == null ? null : Number(i.techo) }))} facturas={opciones}
              asignaciones={asignaciones.map((a) => ({ ...a, saldo: Number(a.saldo) }))}
              falta={{ FACTURA: falta(ACCION_ROL.cargar_factura), RECIBIDO: falta(ACCION_ROL.recibido), PAGO: falta(ACCION_ROL.pago) }} />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-8 px-6 py-8">
        {retenidas.length > 0 && (
          <section aria-labelledby="retenidas" className="space-y-3">
            <h2 id="retenidas" className="text-lg font-semibold">Pagos retenidos · la única salida es una resolución con dos firmas</h2>
            <p className="text-sm text-muted-foreground">Nadie libera un pago solo: REVISOR_COMPRAS propone y un APROBADOR que no cargó la factura firma con su PIN. RESUELTA libera el giro; DESCARTADA lo cierra sin pagar. Ambas quedan en el libro.</p>
            <Retenciones e={e} filas={retenidas} falta={falta(ACCION_ROL.resolver_alerta)} firmantes={firmantes} solicitante={usuario?.id ?? null} />
          </section>
        )}
        <section aria-labelledby="facturas">
          <h2 id="facturas" className="mb-3 text-lg font-semibold">Facturas de la emergencia</h2>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Factura</TableHead><TableHead>Estado</TableHead><TableHead>Asignación</TableHead>
                  <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Causado</TableHead>
                  <TableHead className="text-right">Pagado</TableHead><TableHead>Alertas abiertas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {facturas.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="whitespace-nowrap"><span className="font-medium">{f.numero}</span> <span className="text-muted-foreground">· NIT {f.nit}</span></TableCell>
                    <TableCell><Badge className={ESTADO[f.estado]}>{f.estado}</Badge></TableCell>
                    <TableCell className="font-mono text-xs">{f.asignacion_id}</TableCell>
                    <TableCell className="text-right tabular-nums">{cop(f.total)}</TableCell>
                    <TableCell className="text-right tabular-nums">{cop(f.causado ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums">{cop(f.pagado ?? 0)}</TableCell>
                    <TableCell className="max-w-md whitespace-normal">
                      {(alertasDe[f.id] ?? []).map((a, i) => (
                        <p key={i} className={a.nivel === "BLOQUEA" ? "text-destructive" : ""}>
                          <span className="font-mono text-xs">{a.regla} · {a.nivel}</span> {a.detalle}
                          {a.nivel === "BLOQUEA" && (
                            <span className="mt-1 block"><PrepararPqr e={e} origen="ALERTA" origen_id={a.id} existente={pqrs.get(a.id)}
                              falta={!usuario ? "Ingresá para preparar PQR" : !mis.length ? `sin rol en ${e}` : null} /></span>
                          )}
                        </p>
                      ))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </section>

        <section aria-labelledby="rechazos">
          <h2 id="rechazos" className="mb-3 text-lg font-semibold">Lo que la compuerta detuvo en el ciclo de pago</h2>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Hora</TableHead><TableHead>Intento · regla</TableHead><TableHead className="text-right">Monto</TableHead>
                  <TableHead>Motivo</TableHead><TableHead>Usuario</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rechazos.map((r, i) => (
                  <TableRow key={i} className="bg-destructive/5">
                    <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{r.ts.slice(11, 19)}</TableCell>
                    <TableCell className="whitespace-nowrap"><Badge variant="destructive">{r.intentado}</Badge> <span className="ml-1 font-mono text-xs">{r.regla}</span></TableCell>
                    <TableCell className="text-right tabular-nums">{Number(r.monto) ? cop(r.monto) : ""}</TableCell>
                    <TableCell className="max-w-xl whitespace-normal">{r.motivo}</TableCell>
                    <TableCell className="text-muted-foreground">{r.usuario}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </section>
      </div>
    </>
  );
}
