import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { Badge } from "@/components/ui/badge";
import { ACCION_ROL, conflictoFunciones, rolesEn } from "@/lib/permisos.ts";
import { listarPildoras } from "@/lib/pildoras/almacen.ts";
import { q } from "@/lib/ch.ts";
import { estadoProgramador } from "@/lib/programador.ts";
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
  const prensa = u ? await q<Prensa>(
    `SELECT origen_id, emergencia_id, toString(origen) AS origen, toString(relacion) AS relacion, noticias, conclusion, alerta_id, pqr_id, toString(ts) AS cuando
     FROM noticias_hallazgo WHERE ts >= now64(3) - INTERVAL 30 DAY ORDER BY ts DESC LIMIT 40`) : [];
  const deEvento = new Map(prensa.filter((x) => x.relacion === "RESPALDA" || x.relacion === "CONTEXTO").map((x) => [x.origen_id, x]));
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
              pie={<div className="space-y-2 pt-2">
                {p.evento_id && deEvento.has(p.evento_id) ? <NoticiasDe x={deEvento.get(p.evento_id)!} /> : null}
                <Decidir e={p.emergencia_id} id={p.id} falta={falta(p.emergencia_id, p.id, p.generada_por)} />
              </div>} />
          ))}
        </div>
      ) : <p className="mt-6 text-lg">No hay borradores. Se generan desde «Lo que el sistema detuvo» en el <Link href="/cuadre" className="underline">cuadre</Link> o con <code>pnpm pildoras:diario</code>.</p>}

      {u ? <Vigia prensa={prensa} /> : null}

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

type Prensa = { origen_id: string; emergencia_id: string; origen: string; relacion: string; noticias: string; conclusion: string; alerta_id: string; pqr_id: string; cuando: string };
type Nota = { titulo: string; url: string; medio: string; fecha: string; resumen: string; relacion: string };
const notas = (s: string): Nota[] => { try { return JSON.parse(s); } catch { return []; } };
const RELACION: Record<string, string> = { MISMO_HECHO: "mismo hecho", MISMO_CONTRATISTA: "mismo proveedor", CONTEXTO: "contexto" };

function NoticiasDe({ x }: { x: Prensa }) {
  const n = notas(x.noticias);
  return (
    <details className="rounded-md border p-2 text-sm">
      <summary className="cursor-pointer font-medium">Prensa: {n.length} noticia(s){x.relacion === "RESPALDA" ? " que respaldan el hecho" : " de contexto"}</summary>
      <ul className="mt-2 space-y-1">
        {n.map((m) => (
          <li key={m.url}><a href={m.url} target="_blank" rel="noopener noreferrer" className="underline">{m.titulo}</a>
            <span className="text-muted-foreground"> · {m.medio} · {m.fecha || "s. f."} · {RELACION[m.relacion] ?? m.relacion}</span></li>
        ))}
      </ul>
    </details>
  );
}

// Vigía de prensa (PARAMETROS §27): qué se buscó en los últimos 30 días y qué encontró. Solo con sesión: los títulos
// de prensa pueden nombrar personas.
async function Vigia({ prensa }: { prensa: Prensa[] }) {
  const corridas = await q<{ emergencia_id: string; fecha: string; hallazgos: number; con_noticias: number; denuncias: number; pildoras: number; resultado: string }>(
    `SELECT emergencia_id, toString(fecha) AS fecha, hallazgos, con_noticias, denuncias, pildoras, resultado FROM vigia_corridas
     ORDER BY ts DESC LIMIT 1 BY emergencia_id LIMIT 20`);
  const estado = estadoProgramador()?.vigia;
  return (
    <section className="mt-12">
      <h2 className="text-xl font-semibold">Vigía de prensa</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        Una vez al día busca noticias sobre los rechazos, las alertas que bloquean y los reportes ciudadanos confirmados. Solo se guardan
        noticias cuya dirección salió de la búsqueda. Si la prensa respalda un hallazgo, abre una alerta a la entidad y deja la PQR en
        borrador en <Link href="/pqr" className="underline">/pqr</Link>; no publica ni radica nada.
      </p>
      {estado ? <p className="mt-2 text-sm">Estado del programador: {estado}</p> : null}
      {corridas.length ? (
        <ul className="mt-3 space-y-1 text-sm">
          {corridas.map((c) => (
            <li key={c.emergencia_id}><span className="font-medium">{c.emergencia_id}</span> · {c.fecha} · {c.hallazgos} hallazgos · {c.con_noticias} con prensa ·
              {" "}{c.denuncias} PQR en borrador · {c.pildoras} píldoras{c.resultado !== "ok" ? <span className="text-muted-foreground"> · {c.resultado}</span> : null}</li>
          ))}
        </ul>
      ) : <p className="mt-3 text-sm text-muted-foreground">Todavía no corrió. Corre solo cada día o a mano con <code>pnpm vigia:prensa &lt;emergencia&gt;</code>.</p>}
      {prensa.length ? (
        <ul className="mt-4 space-y-3">
          {prensa.map((x) => (
            <li key={`${x.origen_id}-${x.cuando}`} className="rounded-md border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={x.relacion === "RESPALDA" ? "destructive" : "secondary"}>{x.relacion.replace("_", " ")}</Badge>
                <span className="font-medium">{x.origen} {x.origen_id}</span>
                <span className="text-muted-foreground">· {x.emergencia_id} · {x.cuando.slice(0, 16)} UTC</span>
                {x.pqr_id ? <Link href={`/pqr?e=${encodeURIComponent(x.emergencia_id)}#${x.pqr_id}`} className="underline">PQR {x.pqr_id}</Link> : null}
              </div>
              {x.conclusion ? <p className="mt-1">{x.conclusion}</p> : null}
              {notas(x.noticias).length ? <div className="mt-2"><NoticiasDe x={x} /></div> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
