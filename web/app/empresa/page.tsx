// Mi empresa: lo que ve un proveedor o contratista de su registro (estado, datos leídos de los anexos, terceros y
// antecedentes) y a dónde sigue según su tipo.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { ArrowRight, Building2, CalendarClock, FileText, HardHat, MapPin, Truck } from "lucide-react";
import { usuarioActual } from "@/lib/sesion.ts";
import { entidadDe } from "@/lib/paneles.ts";
import { empresaPorNit } from "@/lib/empresas/lectura.ts";
import { ChipEstado, ESTADOS, ListaTerceros, antiguedadTexto, fechaLarga } from "@/components/empresa";
import { SinSesion } from "@/components/panel";

export default function Page() {
  return (
    <main className="w-full">
      <Suspense fallback={<p className="mx-auto max-w-6xl px-4 py-10 text-muted-foreground">Leyendo tu empresa…</p>}><MiEmpresa /></Suspense>
    </main>
  );
}

const PASOS = ["Registro con anexos", "Análisis automático", "Revisión de un validador", "Habilitada para contratar"];

async function MiEmpresa() {
  await io();
  const u = await usuarioActual();
  const tipo = u?.roles.find((r) => r.rol === "PROVEEDOR" || r.rol === "CONTRATISTA")?.rol;
  if (!u || !tipo) return <div className="mx-auto max-w-3xl px-4 py-10"><SinSesion rol="PROVEEDOR o CONTRATISTA" volver="/empresa" /></div>;
  const { nit } = await entidadDe(u.id);
  const e = nit ? await empresaPorNit(nit) : null;

  if (!e) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary text-primary"><Building2 className="h-7 w-7" /></span>
        <h1 className="mt-4 font-display text-3xl font-extrabold tracking-tight">Completa el registro de tu empresa</h1>
        <p className="mt-2 text-muted-foreground">Tu usuario existe, pero la empresa no tiene el RUT y la Cámara de Comercio cargados.</p>
        <Link href="/login/registro" className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 font-bold text-primary-foreground shadow-sm">Subir anexos <ArrowRight className="h-4 w-4" /></Link>
      </div>
    );
  }

  const v = ESTADOS[e.estado];
  const paso = e.estado === "HABILITADA" ? 4 : e.estado === "EN_REVISION" || e.estado === "CON_ALERTA" ? 3 : 2;
  const fallo = e.estado === "INVALIDA" || e.estado === "RECHAZADA";
  const Icono = e.tipo === "CONTRATISTA" ? HardHat : Truck;

  return (
    <div>
      <section className="relative overflow-hidden border-b bg-gradient-to-br from-card via-card to-secondary/70">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/25"><Icono className="h-7 w-7" /></span>
              <div>
                <p className="text-sm font-semibold text-muted-foreground">{e.tipo === "CONTRATISTA" ? "Contratista" : "Proveedor"} · NIT {e.nit}{e.dv ? `-${e.dv}` : ""}</p>
                <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{e.razon_social}</h1>
                <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5"><CalendarClock className="h-4 w-4" />{antiguedadTexto(e.antiguedad_dias)} de constituida</span>
                  {e.municipio && <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" />{e.municipio}</span>}
                </p>
              </div>
            </div>
            <ChipEstado estado={e.estado} grande />
          </div>

          <ol className="mt-8 grid gap-3 sm:grid-cols-4">
            {PASOS.map((t, i) => {
              const hecho = i + 1 < paso || (i + 1 === paso && e.estado === "HABILITADA");
              const actual = i + 1 === paso && !hecho;
              return (
                <li key={t} className={`rounded-2xl border p-3.5 ${hecho ? "border-success/30 bg-success/5" : actual ? (fallo ? "border-destructive/30 bg-destructive/5" : "border-primary/30 bg-primary/5") : "bg-card/60"}`}>
                  <p className={`text-[11px] font-bold uppercase tracking-[0.1em] ${hecho ? "text-success" : actual ? (fallo ? "text-destructive" : "text-primary") : "text-muted-foreground"}`}>
                    {hecho ? "Listo" : actual ? (fallo ? "Detenido" : "En curso") : "Pendiente"}
                  </p>
                  <p className="mt-0.5 text-sm font-bold">{t}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <div className={`rounded-3xl border p-5 ${v.tono}`}>
            <p className="flex items-center gap-2 font-display text-lg font-extrabold"><v.icono className="h-5 w-5" /> {v.titulo}</p>
            <p className="mt-1 text-sm">{v.texto}</p>
            {e.motivos.length > 0 && <ul className="mt-3 space-y-1 text-sm text-foreground">{e.motivos.map((m) => <li key={m}>• {m}</li>)}</ul>}
            {e.justificacion && <p className="mt-3 rounded-xl bg-card/70 p-3 text-sm text-foreground"><strong>Decisión del validador:</strong> {e.justificacion}</p>}
          </div>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-extrabold tracking-tight">Terceros relacionados</h2>
            <ListaTerceros terceros={e.terceros} empresa={e.empresa && { nombre: e.razon_social, nit: e.nit, ...e.empresa }} />
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-3xl border bg-card p-5">
            <h2 className="font-display text-lg font-extrabold tracking-tight">Datos leídos de los anexos</h2>
            <dl className="mt-3 space-y-3 text-sm">
              {[
                ["Constitución", `${fechaLarga(e.fecha_constitucion)}${e.fuente_fecha ? ` · ${e.fuente_fecha}` : ""}`],
                ["Matrícula", e.estado_matricula || "—"],
                ["Actividad", [e.ciiu, e.actividad].filter(Boolean).join(" · ") || "—"],
                ["Domicilio", [e.direccion, e.municipio].filter(Boolean).join(", ") || "—"],
                ["Registrada", fechaLarga(e.registrado)],
              ].map(([t, x]) => (
                <div key={t}><dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">{t}</dt><dd className="font-semibold">{x}</dd></div>
              ))}
            </dl>
            <div className="mt-4 grid gap-2">
              {[["RUT", e.rut_sha256], ["Cámara de Comercio", e.camara_sha256]].map(([t, sha]) => (
                <a key={t} href={`/anexos/${sha}`} target="_blank" className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold hover:bg-secondary">
                  <FileText className="h-4 w-4 text-primary" /> {t}<span className="ml-auto font-mono text-[10px] text-muted-foreground">{sha.slice(0, 10)}…</span>
                </a>
              ))}
            </div>
          </section>

          <section className="rounded-3xl bg-gradient-to-br from-primary to-ink p-5 text-primary-foreground">
            <h2 className="font-display text-lg font-extrabold">Siguiente paso</h2>
            <p className="mt-1 text-sm text-primary-foreground/80">
              {e.estado === "HABILITADA"
                ? e.tipo === "CONTRATISTA" ? "Registra tus proyectos con su presupuesto y documentos." : "Postúlate a las convocatorias abiertas con tu cotización."
                : fallo ? "Con este resultado no puedes contratar. Si hay un error en los anexos, comunícate con la entidad revisora."
                : "Mientras un validador revisa, puedes conocer las convocatorias y proyectos."}
            </p>
            <Link href={e.tipo === "CONTRATISTA" ? "/contractors" : "/providers"}
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-primary transition hover:brightness-95">
              {e.tipo === "CONTRATISTA" ? "Ir a mis proyectos" : "Ver convocatorias"} <ArrowRight className="h-4 w-4" />
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}
