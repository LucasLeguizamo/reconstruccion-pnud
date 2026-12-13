// Registro de proveedores (ADR 0009): formulario + RUT + Cámara de Comercio. Queda PENDIENTE y con sus antecedentes
// consultados (Croma; mock rotulado con CROMA_MOCK=1). Un validador lo valida con el score S1–S8 y habilita su usuario.
import { Suspense } from "react";
import { io } from "next/cache";
import { emergencia, uno, type SP } from "@/lib/paneles.ts";
import { Encabezado, Tarjeta, Veredicto, boton, campo, etiqueta } from "@/components/panel";
import { registrarProveedor } from "./acciones";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Proveedores · registro" titulo="Registrar mi empresa"
        bajada="Con tu NIT, el RUT y el certificado de Cámara de Comercio consultamos RUES y antecedentes antes de que puedas recibir asignaciones." />
      <Suspense fallback={null}><Formulario searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Formulario({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const e = await emergencia(sp);
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <Veredicto ok={uno(sp.ok)} err={uno(sp.err)} />
      <Tarjeta titulo={`Inscripción en ${e}`}>
        <form action={registrarProveedor} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input type="hidden" name="e" value={e} />
          <label className={`${etiqueta} sm:col-span-2`}>Razón social<input name="razon" required className={campo} /></label>
          <label className={etiqueta}>NIT<input name="nit" required inputMode="numeric" placeholder="900.123.456-7" className={campo} /></label>
          <label className={etiqueta}>Actividad económica (CIIU)<input name="ciiu" inputMode="numeric" className={campo} /></label>
          <label className={etiqueta}>RUT (PDF)<input type="file" name="rut" accept=".pdf,application/pdf" required className={campo} /></label>
          <label className={etiqueta}>Cámara de Comercio (PDF)<input type="file" name="camara" accept=".pdf,application/pdf" required className={campo} /></label>
          <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" name="ley1581" required className="mt-1" />
            Autorizo el tratamiento de mis datos según la Ley 1581 de 2012. Los datos del representante legal no se publican.</label>
          <div><button className={boton}>Registrar y consultar antecedentes</button></div>
        </form>
      </Tarjeta>
    </div>
  );
}
