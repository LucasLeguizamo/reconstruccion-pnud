// Registro ciudadano (ADR 0009): identidad verificada (simulada en la demo), OTP por SMS, una cuenta por cédula y por
// celular, CAPTCHA y aceptación de la Ley 1581.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { emitirCaptcha } from "@/lib/ciudadano.ts";
import { secreto } from "@/lib/ciudadano-sesion.ts";
import { uno, type SP } from "@/lib/paneles.ts";
import { Encabezado, Tarjeta, Veredicto, boton, campo, etiqueta } from "@/components/panel";
import { registrar } from "../acciones";
import { PasoOtp } from "../otp";

const CAPTCHA_TTL_MIN = 10; // PARAMETROS §20 «Configuración de la app»: captcha_ttl_minutos

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Ciudadanía · veeduría" titulo="Crear mi cuenta de veeduría"
        bajada="Una cuenta por cédula y por celular. Tus datos personales no se publican nunca (Ley 1581 de 2012)." />
      <Suspense fallback={null}><Registro searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Registro({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  const captcha = emitirCaptcha(secreto(), Date.now(), CAPTCHA_TTL_MIN);
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-6">
      <Veredicto err={uno(sp.err)} />
      <Tarjeta titulo={uno(sp.paso) === "otp" ? "2 · Verificar el celular" : "1 · Tus datos"}>
        {uno(sp.paso) === "otp" ? (
          <PasoOtp ruta="/ciudadano/registro" c={uno(sp.c)} d={uno(sp.d)} sms={uno(sp.sms)} cel={uno(sp.cel)} />
        ) : (
          <form action={registrar} className="flex flex-col gap-3">
            <label className={etiqueta}>Nombre completo<input name="nombre" required autoComplete="name" className={campo} /></label>
            <label className={etiqueta}>Cédula<input name="cedula" required inputMode="numeric" className={campo} /></label>
            <label className={etiqueta}>Celular<input name="celular" required inputMode="tel" autoComplete="tel" placeholder="310 555 1234" className={campo} /></label>
            <p className="text-xs text-muted-foreground">Verificación de identidad con la Registraduría: simulada en la demo.</p>
            <input type="hidden" name="captcha_token" value={captcha.token} />
            <label className={etiqueta}>{captcha.pregunta} (anti-bots)<input name="captcha" required inputMode="numeric" className={campo} /></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="ley1581" required className="mt-1" />
              Autorizo el tratamiento de mis datos personales para la veeduría ciudadana según la Ley 1581 de 2012. No se publican.</label>
            <button className={boton}>Crear cuenta y recibir código</button>
            <p className="text-sm">¿Ya tenés cuenta? <Link className="underline" href="/ciudadano/login">Ingresar</Link></p>
          </form>
        )}
      </Tarjeta>
    </div>
  );
}
