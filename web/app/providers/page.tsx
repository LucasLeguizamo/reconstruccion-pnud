// Panel de proveedores (ADR 0029): convocatorias abiertas por rubro, postularse con objeto y cotización, y ver el estado
// de validación, las asignaciones y las alertas del propio NIT.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { q } from "@/lib/ch.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { rolesEn } from "@/lib/permisos.ts";
import { cop, emergencia, entidadDe, uno, type SP } from "@/lib/paneles.ts";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Encabezado, Kpi, Marco, SinSesion, Seccion, Sello, Veredicto, boton, campo, etiqueta } from "@/components/panel";
import { postular } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-7xl px-4 py-10 text-muted-foreground">Leyendo convocatorias…</p>}><Proveedores searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Proveedores({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  const u = await usuarioActual();
  const puede = !!u && rolesEn(u.roles, e).includes("PROVEEDOR");
  const nit = puede ? (await entidadDe(u.id)).nit : "";
  const [convs, rubros, yo, mias, asign, alertas] = await Promise.all([
    q<{ id: string; rubro: string; objeto: string; presupuesto_ref: string; cierra: string; municipio_dane: string; n: string }>(
      `SELECT c.id AS id, c.rubro AS rubro, c.objeto AS objeto, c.presupuesto_ref AS presupuesto_ref, toString(c.cierra) AS cierra, c.municipio_dane AS municipio_dane,
              ifNull(p.n, 0) AS n
       FROM (SELECT * FROM convocatorias_vigentes WHERE emergencia_id = {e:String} AND estado = 'ABIERTA') AS c
       LEFT JOIN (SELECT convocatoria_id, uniqExact(proveedor_nit) AS n FROM postulaciones WHERE emergencia_id = {e:String} GROUP BY convocatoria_id) AS p ON p.convocatoria_id = c.id
       ORDER BY c.rubro, c.cierra`, { e }),
    q<{ codigo: string; nombre: string }>(`SELECT codigo, nombre FROM rubros FINAL WHERE emergencia_id = {e:String}`, { e }),
    nit ? q<{ razon_social: string; estado: string; score: number }>(`SELECT razon_social, toString(estado) AS estado, score FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e, n: nit }) : Promise.resolve([]),
    nit ? q<{ convocatoria_id: string; monto: string; objeto: string; ts: string }>(`SELECT convocatoria_id, monto, objeto, toString(ts) AS ts FROM postulaciones WHERE emergencia_id = {e:String} AND proveedor_nit = {n:String} ORDER BY ts DESC`, { e, n: nit }) : Promise.resolve([]),
    nit ? q<{ rubro: string; monto: string; ts: string; motivo: string }>(`SELECT rubro, monto, toString(ts) AS ts, motivo FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION' AND proveedor_nit = {n:String} ORDER BY ts DESC`, { e, n: nit }) : Promise.resolve([]),
    nit ? q<{ regla: string; nivel: string; detalle: string }>(`SELECT regla, toString(nivel) AS nivel, detalle FROM alertas FINAL WHERE emergencia_id = {e:String} AND estado = 'ABIERTA' AND (entidad_id = {n:String} OR position(detalle, {n:String}) > 0) LIMIT 20`, { e, n: nit }) : Promise.resolve([]),
  ]);
  const nombre = new Map(rubros.map((r) => [r.codigo, r.nombre]));
  return (
    <Marco titulo="Proveedores" items={[
      { href: "#conv", etiqueta: "Convocatorias" },
      { href: "#mias", etiqueta: "Mis postulaciones" },
      { href: `/login/registro?e=${encodeURIComponent(e)}`, etiqueta: "Registrar empresa" },
      { href: `/transparencia?e=${encodeURIComponent(e)}`, etiqueta: "Tablero público" },
    ]}>
      <Encabezado embebido antetitulo={`Panel proveedores · Control previo · ${e}`} titulo="Convocatorias abiertas por rubro"
        bajada="Postúlate con el objeto del contrato y tu cotización. Solo se asigna a proveedores validados (RUES, SECOP, antecedentes).">
        {!u && <Link href={`/login?volver=${encodeURIComponent(`/providers?e=${e}`)}`} className={boton}>Ingresar como proveedor</Link>}
      </Encabezado>
      <div className="space-y-6 px-4 py-6 sm:px-6">
        <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
        {!puede && <SinSesion rol="PROVEEDOR" volver={`/providers?e=${e}`} />}
        {!puede && <p className="text-sm">¿Empresa nueva? <Link className="underline" href={`/login/registro?e=${encodeURIComponent(e)}`}>Registrarse con RUT y Cámara de Comercio</Link>.</p>}
        {yo[0] && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi etiqueta={yo[0].razon_social} valor={yo[0].estado} tono={yo[0].estado === "VALIDADO" ? "bien" : yo[0].estado === "NO_VALIDADO" ? "mal" : "neutro"} nota={`NIT ${nit} · score ${yo[0].score}`} />
            <Kpi etiqueta="Mis postulaciones" valor={String(mias.length)} />
            <Kpi etiqueta="Asignaciones" valor={String(asign.length)} nota={cop(asign.reduce((a, x) => a + Number(x.monto), 0))} />
            <Kpi etiqueta="Alertas" valor={String(alertas.length)} tono={alertas.length ? "mal" : "neutro"} />
          </div>
        )}
        {alertas.map((a, i) => <p key={i} className="rounded-md border-l-4 border-yellow-500 bg-yellow-50 p-2 text-sm text-yellow-950"><Sello estado={a.nivel} /> <strong>{a.regla}</strong> · {a.detalle}</p>)}

        <Seccion id="conv" titulo={`Convocatorias abiertas (${convs.length})`}>
          {!convs.length && <p className="text-muted-foreground">No hay convocatorias abiertas.</p>}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {convs.map((c) => (
              <Card key={c.id} className="space-y-3 px-4">
                <div><p className="text-sm text-muted-foreground">{c.rubro} · {nombre.get(c.rubro)} · municipio {c.municipio_dane} · cierra {c.cierra}</p>
                  <p className="font-medium">{c.objeto}</p>
                  <p className="text-sm tabular-nums">Referencia {cop(c.presupuesto_ref)} · {c.n} postulante(s)</p></div>
                {puede && (
                  <form action={postular} className="grid grid-cols-1 gap-2 border-t pt-3 sm:grid-cols-2">
                    <input type="hidden" name="e" value={e} /><input type="hidden" name="convocatoria" value={c.id} />
                    <label className={`${etiqueta} sm:col-span-2`}>Objeto del contrato<input name="objeto" required className={campo} /></label>
                    <label className={etiqueta}>Cotización (COP)<input name="monto" required inputMode="numeric" className={campo} /></label>
                    <label className={etiqueta}>Documento de la cotización<input type="file" name="cotizacion" className={campo} /></label>
                    <div><button className={boton}>Postularme</button></div>
                  </form>
                )}
              </Card>
            ))}
          </div>
        </Seccion>

        {puede && (mias.length > 0 || asign.length > 0) && (
          <Seccion id="mias" titulo="Mis postulaciones y asignaciones">
            <Card className="overflow-x-auto py-0"><Table>
              <TableHeader><TableRow><TableHead>Qué</TableHead><TableHead>Detalle</TableHead><TableHead className="text-right">Monto</TableHead><TableHead>Fecha</TableHead></TableRow></TableHeader>
              <TableBody>
                {mias.map((m, i) => <TableRow key={`p${i}`}><TableCell>Postulación</TableCell><TableCell className="whitespace-normal">{m.objeto}</TableCell><TableCell className="text-right tabular-nums">{cop(m.monto)}</TableCell><TableCell>{m.ts.slice(0, 10)}</TableCell></TableRow>)}
                {asign.map((a, i) => <TableRow key={`a${i}`}><TableCell>Asignación {a.rubro}</TableCell><TableCell className="whitespace-normal">{a.motivo}</TableCell><TableCell className="text-right tabular-nums">{cop(a.monto)}</TableCell><TableCell>{a.ts.slice(0, 10)}</TableCell></TableRow>)}
              </TableBody></Table></Card>
          </Seccion>
        )}
      </div>
    </Marco>
  );
}
