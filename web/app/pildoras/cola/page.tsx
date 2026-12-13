import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { Badge } from "@/components/ui/badge";
import { ACCION_ROL, conflictoFunciones, rolesEn } from "@/lib/permisos.ts";
import { listarPildoras } from "@/lib/pildoras/almacen.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { Decidir } from "../formularios";
import { Tarjeta, leerDatos } from "../tarjeta";

export const metadata = { title: "Cola de aprobación de píldoras", robots: { index: false, follow: true } };

// Cola de aprobación. Leer es público (transparencia: se ve qué está por publicarse y qué se rechazó y por qué);
// aprobar o rechazar exige rol COMUNICACIONES y no haber generado la píldora (lo vuelve a exigir el servidor).
export default function Page() {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 py-8">
      <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">Píldoras · cola de aprobación</p>
      <h1 className="mt-1 text-3xl font-semibold">Borradores por revisar</h1>
      <p className="mt-1 max-w-3xl text-muted-foreground">
        Revisá que el texto sea claro y justo con el hecho. Las cifras no se editan: salen del libro. Aprobar publica en{" "}
        <Link href="/pildoras" className="underline">/pildoras</Link>; rechazar pide un motivo y queda registrado.
      </p>
      <Suspense fallback={<p className="py-10 text-muted-foreground">Leyendo la cola…</p>}>
        <Cola />
      </Suspense>
    </main>
  );
}

async function Cola() {
  await io();
  const [u, borradores, rechazadas] = await Promise.all([
    usuarioActual(), listarPildoras({ estados: ["BORRADOR"] }), listarPildoras({ estados: ["RECHAZADA"] }),
  ]);
  const falta = (e: string, id: string, generada_por: string) => {
    if (!u) return "Ingresá con rol COMUNICACIONES";
    if (!rolesEn(u.roles, e).includes(ACCION_ROL.aprobar_pildora)) return `requiere rol ${ACCION_ROL.aprobar_pildora}`;
    return conflictoFunciones({ tipo: "PILDORA", pildora_id: id, generador: generada_por, aprobador: u.id }) ? "La generaste vos: aprueba otra persona" : null;
  };
  return (
    <>
      {borradores.length ? (
        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {borradores.map((p) => (
            <Tarjeta key={p.id} p={{ ...p, datos: leerDatos(p.datos) }}
              estado={<><Badge>BORRADOR</Badge><span>generada por {p.generada_por} · {p.modelo}</span></>}
              pie={<div className="pt-2"><Decidir e={p.emergencia_id} id={p.id} falta={falta(p.emergencia_id, p.id, p.generada_por)} /></div>} />
          ))}
        </div>
      ) : <p className="mt-6 text-lg">No hay borradores. Se generan desde «Lo que el sistema detuvo» en el <Link href="/cuadre" className="underline">cuadre</Link> o con <code>pnpm pildoras:diario</code>.</p>}

      <h2 className="mt-12 mb-3 text-xl font-semibold">Rechazadas, con su motivo</h2>
      {rechazadas.length ? (
        <ul className="space-y-2">
          {rechazadas.map((p) => (
            <li key={p.id} className="rounded-md border border-red-600/40 bg-red-600/5 p-3">
              {/* Lo que detuvo el verificador puede traer justo lo prohibido (un nombre, una cifra inventada): no se repite aquí. */}
              <span className="font-medium">{p.usuario === "verificador" ? "Texto retenido por la verificación automática" : p.titular || "(sin titular)"}</span>
              <span className="text-muted-foreground"> · {p.emergencia_id} · rechazada por {p.usuario}</span>
              <div>{p.motivo}</div>
            </li>
          ))}
        </ul>
      ) : <p className="text-muted-foreground">Ninguna rechazada.</p>}
    </>
  );
}
