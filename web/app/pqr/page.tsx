import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ACCION_ROL, conflictoFunciones, rolesEn } from "@/lib/permisos.ts";
import { listarPqr } from "@/lib/pqr/almacen.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { Copiar, Decidir } from "./formularios";

export const metadata = metadatosPagina("/pqr");

// PQR a la Contraloría (ADR 0012). Leer es público, como todo; firmar, radicar y descartar exigen SUPERVISOR y no
// haber originado la anomalía (lo vuelve a exigir el servidor). El sistema nunca radica: arma el borrador.
type SP = Record<string, string | string[] | undefined>;
// El texto del estado siempre va escrito: el color nunca es la única señal.
const ESTADO: Record<string, string> = {
  BORRADOR: "bg-neutral-500 text-white", FIRMADA: "bg-sky-700 text-white", RADICADA: "bg-emerald-700 text-white", DESCARTADA: "bg-red-700 text-white",
};
const PQRD = "https://www.contraloria.gov.co/web/guest/denuncias-y-otras-solicitudes-pqrd";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="mx-auto w-full max-w-7xl px-6 py-8">
      <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">Anomalía → PQR a la Contraloría</p>
      <h1 className="mt-1 text-3xl font-semibold">Peticiones, quejas y denuncias preparadas por el sistema</h1>
      <p className="mt-2 max-w-3xl text-base text-muted-foreground">
        El sistema arma el borrador con los datos del libro: la regla, su número y su umbral, los eventos como evidencia y el fundamento legal.
        <strong className="text-foreground"> No envía nada.</strong> Un SUPERVISOR que no originó la anomalía lo revisa y firma; una persona lo radica
        en el canal oficial y registra aquí el número de radicado. La ciudadanía ve las firmadas y radicadas en <a href="/api/v1/pqr" className="underline">/api/v1/pqr</a>.
      </p>
      <Suspense fallback={<p className="py-10 text-muted-foreground">Leyendo las PQR…</p>}>
        <Lista searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Lista({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const e = (Array.isArray(sp.e) ? sp.e[0] : sp.e) || "";
  await io();
  const [u, pqrs] = await Promise.all([usuarioActual(), listarPqr({ emergencia_id: e })]);
  const falta = (em: string, id: string, causantes: string[]) => {
    if (!u) return "Ingresá con rol SUPERVISOR";
    if (!rolesEn(u.roles, em).includes(ACCION_ROL.firmar_pqr)) return `requiere rol ${ACCION_ROL.firmar_pqr}`;
    return conflictoFunciones({ tipo: "PQR", pqr_id: id, causantes, firmante: u.id }) ? "Originaste la anomalía: decide otra persona" : null;
  };
  if (!pqrs.length)
    return <p className="mt-8 text-lg">Ninguna PQR todavía. Se preparan desde «Lo que el sistema detuvo» en el <Link href="/cuadre" className="underline">cuadre</Link> o desde un pago retenido en <Link href="/factura" className="underline">factura</Link>.</p>;
  return (
    <div className="mt-8 space-y-6">
      {pqrs.map((p) => (
        <Card key={p.id} id={p.id} className={p.estado === "BORRADOR" ? "border-amber-600" : ""}>
          <CardHeader>
            <CardTitle className="text-lg">{p.asunto}</CardTitle>
            <CardAction><Badge className={`text-sm ${ESTADO[p.estado]}`}>{p.estado}</Badge></CardAction>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-base sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="text-sm text-muted-foreground">PQR · emergencia</dt><dd className="font-mono text-sm">{p.id} · {p.emergencia_id}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Origen</dt><dd><span className="font-mono text-sm">{p.origen} {p.origen_id}</span></dd></div>
              <div><dt className="text-sm text-muted-foreground">Regla · nivel</dt><dd><Badge variant="destructive">{p.regla}</Badge> {p.nivel}</dd></div>
              <div><dt className="text-sm text-muted-foreground">Preparada</dt><dd className="tabular-nums">{p.preparada_ts.slice(0, 16)} · {p.preparada_por}</dd></div>
              {p.firmada_por && <div><dt className="text-sm text-muted-foreground">Firmada</dt><dd className="tabular-nums">{p.firmada_ts?.slice(0, 16)} · SUPERVISOR {p.firmada_por}</dd></div>}
              {p.radicado && <div><dt className="text-sm text-muted-foreground">Radicado</dt><dd className="font-semibold tabular-nums">{p.radicado} · {p.radicado_fecha}</dd></div>}
              {p.estado === "DESCARTADA" && <div className="sm:col-span-2"><dt className="text-sm text-muted-foreground">Descartada por {p.usuario}</dt><dd>{p.motivo}</dd></div>}
              <div className="sm:col-span-2"><dt className="text-sm text-muted-foreground">No pueden decidirla (originaron la anomalía)</dt><dd className="font-mono text-sm">{p.causantes.join(", ") || "—"}</dd></div>
            </dl>
            <details open={p.estado === "BORRADOR" || p.estado === "FIRMADA"}>
              <summary className="cursor-pointer text-base font-medium">Texto del borrador</summary>
              <pre className="mt-2 max-h-[28rem] overflow-auto rounded-md border bg-muted/40 p-4 font-mono text-sm leading-relaxed whitespace-pre-wrap">{p.texto}</pre>
            </details>
            <div className="flex flex-wrap items-center gap-4">
              <Copiar texto={p.texto} />
              <a href={p.canal} target="_blank" rel="noopener noreferrer" className="text-base font-medium underline underline-offset-4">Radicar en el canal oficial: {p.destinatario}</a>
              <a href={PQRD} target="_blank" rel="noopener noreferrer" className="text-sm text-muted-foreground underline underline-offset-4">Cómo denunciar (contraloria.gov.co)</a>
            </div>
            <Decidir e={p.emergencia_id} id={p.id} estado={p.estado} falta={falta(p.emergencia_id, p.id, p.causantes)} />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
