// Ingreso ciudadano: cédula + celular → código por SMS (simulado en la demo).
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { uno, type SP } from "@/lib/paneles.ts";
import { Encabezado, Tarjeta, Veredicto, boton, campo, etiqueta } from "@/components/panel";
import { ingresar } from "../acciones";
import { PasoOtp } from "../otp";

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Ciudadanía · veeduría" titulo="Ingresar" bajada="Con tu cédula y el código que llega a tu celular." />
      <Suspense fallback={null}><Ingreso searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Ingreso({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-6">
      <Veredicto err={uno(sp.err)} />
      <Tarjeta titulo={uno(sp.paso) === "otp" ? "Código del celular" : "Tus datos"}>
        {uno(sp.paso) === "otp" ? (
          <PasoOtp ruta="/ciudadano/login" c={uno(sp.c)} d={uno(sp.d)} sms={uno(sp.sms)} cel={uno(sp.cel)} />
        ) : (
          <form action={ingresar} className="flex flex-col gap-3">
            <label className={etiqueta}>Cédula<input name="cedula" required inputMode="numeric" className={campo} /></label>
            <label className={etiqueta}>Celular<input name="celular" required inputMode="tel" autoComplete="tel" className={campo} /></label>
            <button className={boton}>Recibir código</button>
            <p className="text-sm">¿Primera vez? <Link className="underline" href="/ciudadano/registro">Crear cuenta</Link></p>
          </form>
        )}
      </Tarjeta>
    </div>
  );
}
