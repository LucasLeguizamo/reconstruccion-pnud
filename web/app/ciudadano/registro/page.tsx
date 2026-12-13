// Registro ciudadano (ADR 0037, PARAMETROS §25): la cédula debe estar vigente en la Registraduría y el nombre debe
// coincidir con el oficial; OTP por SMS; una cuenta por cédula, por celular y por dispositivo; tope de cuentas por red;
// CAPTCHA y aceptación de la Ley 1581.
import { Suspense } from "react";
import Link from "next/link";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { BadgeCheck, Fingerprint, Smartphone, ShieldCheck } from "lucide-react";
import { emitirCaptcha } from "@/lib/ciudadano.ts";
import { secreto } from "@/lib/ciudadano-sesion.ts";
import { uno, type SP } from "@/lib/paneles.ts";
import { Encabezado, Tarjeta, Veredicto, boton, campo, etiqueta } from "@/components/panel";
import { Enviar } from "@/components/enviar";
import { registrar } from "../acciones";
import { PasoOtp } from "../otp";

const CAPTCHA_TTL_MIN = 10; // PARAMETROS §25 «Configuración de la app»: captcha_ttl_minutos

const CONTROLES = [
  { icono: Fingerprint, texto: "Tu cédula debe estar vigente en la Registraduría y tu nombre debe coincidir con el registrado para ella." },
  { icono: Smartphone, texto: "Confirmás tu celular con un código por SMS. Una cuenta por cédula, por celular y por dispositivo." },
  { icono: ShieldCheck, texto: "Cada reporte queda firmado con hora del servidor y encadenado: no se puede borrar ni editar." },
  { icono: BadgeCheck, texto: "Tus datos personales no se publican nunca (Ley 1581 de 2012). El público ve el hallazgo, no quién lo reportó." },
];

export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <Encabezado antetitulo="Ciudadanía · veeduría" titulo="Crear mi cuenta de veeduría"
        bajada="Para ver los proyectos no necesitás cuenta. Para aportar evidencia sí: así sabemos que detrás de cada reporte hay un ciudadano real." />
      <Suspense fallback={null}><Registro searchParams={searchParams} /></Suspense>
    </main>
  );
}

async function Registro({ searchParams }: { searchParams: Promise<SP> }) {
  await io();
  const sp = await searchParams;
  // eslint-disable-next-line react-hooks/purity -- página dinámica: se renderiza en cada pedido, la hora es la del pedido
  const captcha = emitirCaptcha(secreto(), Date.now(), CAPTCHA_TTL_MIN);
  const otp = uno(sp.paso) === "otp";
  let b: Record<string, string> = {};
  try { b = sp.err ? JSON.parse((await cookies()).get("registro_borrador")?.value ?? "{}") : {}; } catch { b = {}; }
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-6">
      <Veredicto err={uno(sp.err)} />
      <Tarjeta titulo={otp ? "2 · Verificar el celular" : "1 · Tus datos, como aparecen en la cédula"}>
        {otp ? (
          <PasoOtp ruta="/ciudadano/registro" c={uno(sp.c)} d={uno(sp.d)} sms={uno(sp.sms)} cel={uno(sp.cel)} />
        ) : (
          <form action={registrar} className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={etiqueta}>Nombres<input name="nombres" required autoComplete="given-name" defaultValue={b.nombres ?? ""} className={campo} /></label>
              <label className={etiqueta}>Apellidos<input name="apellidos" required autoComplete="family-name" defaultValue={b.apellidos ?? ""} className={campo} /></label>
            </div>
            <label className={etiqueta}>Cédula de ciudadanía
              <input name="cedula" required inputMode="numeric" pattern="[0-9. ]{5,15}" defaultValue={b.cedula ?? ""} className={campo} /></label>
            <label className={etiqueta}>Celular
              <input name="celular" required inputMode="tel" autoComplete="tel" placeholder="310 555 1234" defaultValue={b.celular ?? ""} className={campo} /></label>
            <input type="hidden" name="captcha_token" value={captcha.token} />
            <label className={etiqueta}>{captcha.pregunta} (anti-bots)<input name="captcha" required inputMode="numeric" className={campo} /></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="ley1581" required className="mt-1 size-5 shrink-0" />
              Autorizo el tratamiento de mis datos personales para la veeduría ciudadana según la Ley 1581 de 2012. No se publican.</label>
            <Enviar className={`${boton} w-full sm:w-auto`} pendiente="Verificando con la Registraduría…">Verificar identidad y recibir código</Enviar>
            <p className="text-sm">¿Ya tenés cuenta? <Link className="underline" href="/ciudadano/login">Ingresar</Link></p>
          </form>
        )}
      </Tarjeta>
      {!otp && (
        <Tarjeta titulo="Por qué pedimos esto">
          <ul className="space-y-3 text-sm">
            {CONTROLES.map(({ icono: I, texto }) => (
              <li key={texto} className="flex gap-3"><I className="mt-0.5 size-5 shrink-0" aria-hidden />{texto}</li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </div>
  );
}
