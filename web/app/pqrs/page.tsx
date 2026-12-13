// PQRS ciudadanas (Ley 1755 de 2015, PARAMETROS §25): radicar sin cuenta (puede ser anónima) y seguir la respuesta con
// el radicado y el código de consulta. Las entidades las responden en /tenant/pqrs.
import { metadatosPagina } from "@/lib/seo";
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { CheckCircle2 } from "lucide-react";
import { q } from "@/lib/ch.ts";
import { codigoPqrsValido, emitirCaptcha, TIPOS_PQRS } from "@/lib/ciudadano.ts";
import { objetivos } from "@/lib/ciudadano-objetivos.ts";
import { secreto } from "@/lib/ciudadano-sesion.ts";
import { COLUMNAS_PQRS, entidadesPqrs, type FilaPqrs } from "@/lib/pqrs.ts";
import { uno, type SP } from "@/lib/paneles.ts";
import { Encabezado, Sello, Tarjeta, Veredicto, boton, botonSecundario, campo, etiqueta } from "@/components/panel";
import { Enviar } from "@/components/enviar";
import { radicarPqrs } from "./acciones";

export const metadata = metadatosPagina("/pqrs");

const CAPTCHA_TTL_MIN = 10; // PARAMETROS §25 «Configuración de la app»: captcha_ttl_minutos

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Ciudadanía · sin cuenta" titulo="Peticiones, quejas, reclamos y denuncias"
        bajada="Escribile directamente a la entidad responsable del gasto. Te responde dentro del plazo legal y podés seguir tu solicitud con el radicado." />
      <Suspense fallback={null}><Contenido searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Contenido({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const v = uno(sp.v);
  const pestanas = (
    <nav className="grid grid-cols-2 gap-2">
      <Link className={v === "seguir" ? botonSecundario : boton} href="/pqrs">Radicar</Link>
      <Link className={v === "seguir" ? boton : botonSecundario} href="/pqrs?v=seguir">Seguir mi PQRS</Link>
    </nav>
  );
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-6">
      {pestanas}
      {v === "listo" ? <Listo sp={sp} /> : v === "seguir" ? <Seguir radicado={uno(sp.radicado)} codigo={uno(sp.codigo)} /> : <Radicar sp={sp} />}
    </div>
  );
}

async function Radicar({ sp }: { sp: SP }) {
  const e = uno(sp.e), o = uno(sp.o);
  const [entidades, proyecto] = await Promise.all([entidadesPqrs(), e && o ? objetivos(e).then((xs) => xs.find((x) => x.id === o)) : undefined]);
  // eslint-disable-next-line react-hooks/purity -- página dinámica: se renderiza en cada pedido, la hora es la del pedido
  const captcha = emitirCaptcha(secreto(), Date.now(), CAPTCHA_TTL_MIN);
  return (
    <>
      <Veredicto err={uno(sp.err)} />
      <Tarjeta titulo="Nueva solicitud">
        <form action={radicarPqrs} className="flex flex-col gap-3">
          <input type="hidden" name="e" value={proyecto ? e : ""} /><input type="hidden" name="o" value={proyecto ? o : ""} />
          {proyecto && <p className="rounded-lg bg-muted p-2 text-sm">Sobre: <strong>{proyecto.nombre}</strong>{proyecto.municipio ? ` · ${proyecto.municipio}` : ""}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={etiqueta}>Tipo<select name="tipo" required className={campo}>
              {Object.entries(TIPOS_PQRS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
            <label className={etiqueta}>Entidad<select name="entidad" required className={campo}>
              {entidades.map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
          </div>
          <label className={etiqueta}>Asunto<input name="asunto" required minLength={5} maxLength={140} className={campo} /></label>
          <label className={etiqueta}>Tu solicitud<textarea name="descripcion" required minLength={20} rows={5} className={campo}
            placeholder="Qué pasó o qué pedís, dónde y cuándo. No incluyas datos personales de otras personas." /></label>
          <details className="rounded-lg border p-3" open>
            <summary className="cursor-pointer text-sm font-semibold">Cómo te respondemos</summary>
            <div className="mt-3 flex flex-col gap-3">
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="anonima" className="mt-1 size-5 shrink-0" />
                Quiero que sea anónima. Solo podré ver la respuesta con el radicado y el código.</label>
              <label className={etiqueta}>Nombre (opcional)<input name="nombre" autoComplete="name" className={campo} /></label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={etiqueta}>Correo<input name="correo" type="email" autoComplete="email" className={campo} /></label>
                <label className={etiqueta}>Celular<input name="celular" inputMode="tel" autoComplete="tel" placeholder="310 555 1234" className={campo} /></label>
              </div>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="ley1581" className="mt-1 size-5 shrink-0" />
                Autorizo el uso de mis datos de contacto solo para responder esta solicitud (Ley 1581 de 2012). No se publican.</label>
            </div>
          </details>
          <input type="hidden" name="captcha_token" value={captcha.token} />
          <label className={etiqueta}>{captcha.pregunta} (anti-bots)<input name="captcha" required inputMode="numeric" className={campo} /></label>
          <Enviar className={`${boton} w-full sm:w-auto`} pendiente="Radicando…">Radicar</Enviar>
        </form>
      </Tarjeta>
      <p className="text-xs text-muted-foreground">¿Viste algo en una obra y tenés foto? <Link className="underline" href="/ciudadano/registro">Creá tu cuenta de veeduría</Link> para aportar evidencia.</p>
    </>
  );
}

function Listo({ sp }: { sp: SP }) {
  return (
    <Tarjeta titulo="Solicitud radicada">
      <div className="space-y-3 text-sm">
        <p className="flex items-center gap-2 text-base font-semibold"><CheckCircle2 className="size-5 text-emerald-700" aria-hidden />{uno(sp.tipo)} para {uno(sp.entidad)}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted-foreground">Radicado</dt><dd className="font-mono font-semibold">{uno(sp.radicado)}</dd>
          <dt className="text-muted-foreground">Código de consulta</dt><dd className="font-mono font-semibold">{uno(sp.codigo)}</dd>
          <dt className="text-muted-foreground">Respuesta a más tardar</dt><dd>{uno(sp.vence)}</dd>
        </dl>
        <p className="rounded-lg border-l-4 border-amber-600 bg-amber-50 p-2 text-amber-950">Guardá el radicado y el código: sin el código nadie, ni vos, puede ver la respuesta. No lo volvemos a mostrar.</p>
        <Link className={`${botonSecundario} w-full`} href={`/pqrs?${new URLSearchParams({ v: "seguir", radicado: uno(sp.radicado) })}`}>Seguir esta solicitud</Link>
      </div>
    </Tarjeta>
  );
}

async function Seguir({ radicado, codigo }: { radicado: string; codigo: string }) {
  const [p] = radicado && codigo ? await q<FilaPqrs>(`SELECT ${COLUMNAS_PQRS} FROM pqrs_vigentes WHERE radicado = {r:String}`, { r: radicado.trim().toUpperCase() }) : [];
  const valido = !!p && codigoPqrsValido(p.id, codigo, secreto());
  const hoy = new Date().toISOString().slice(0, 10);
  return (
    <Tarjeta titulo="Seguir mi PQRS">
      <form className="flex flex-col gap-3"><input type="hidden" name="v" value="seguir" />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={etiqueta}>Radicado<input name="radicado" defaultValue={radicado} required placeholder="PQRS-20261213-ABC123" className={campo} /></label>
          <label className={etiqueta}>Código de consulta<input name="codigo" defaultValue={codigo} required autoComplete="off" className={campo} /></label>
        </div>
        <button className={`${boton} w-full sm:w-auto`}>Consultar</button>
      </form>
      {radicado && codigo && !valido && <p className="mt-3 text-sm text-red-700">No hay una solicitud con ese radicado y ese código.</p>}
      {p && valido && (
        <div className="mt-4 space-y-2 text-sm">
          <p className="flex flex-wrap items-center gap-2"><Sello estado={p.estado} /> <strong>{p.radicado}</strong> · {TIPOS_PQRS[p.tipo as keyof typeof TIPOS_PQRS]} para {p.entidad}</p>
          <p className="text-muted-foreground">Radicada {p.radicada_ts.slice(0, 16)} (UTC) · vence {p.vence}{p.estado !== "RESPONDIDA" && p.vence < hoy ? " · vencida sin respuesta" : ""}</p>
          <p><strong>{p.asunto}</strong></p>
          {p.estado === "RESPONDIDA" && <div className="rounded-lg border-l-4 border-emerald-700 bg-emerald-50 p-3 text-emerald-950"><p className="font-semibold">Respuesta</p><p className="whitespace-pre-wrap">{p.respuesta}</p></div>}
          {p.estado === "TRASLADADA" && <p className="rounded-lg border-l-4 border-sky-700 bg-sky-50 p-3 text-sky-950">Trasladada por competencia a {p.traslado_a}. {p.respuesta}</p>}
          <p className="font-mono text-xs break-all text-muted-foreground">hash {p.hash}</p>
        </div>
      )}
    </Tarjeta>
  );
}
