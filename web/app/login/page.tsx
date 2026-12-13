import { Suspense } from "react";
import { usuariosDemo, usuarioActual } from "@/lib/sesion.ts";
import { Entrar } from "./formulario";

export const metadata = { title: "Ingresar para operar", robots: { index: false, follow: true } };

type SP = Record<string, string | string[] | undefined>;

// Leer no pide login; esta página solo sirve para operar (asignar, cambiar el total, firmar).
export default function Page({ searchParams }: { searchParams: Promise<SP> }) {
  return (
    <main className="w-full">
      <section className="bg-gradient-to-br from-[#0468B1] via-[#0b4f8a] to-[#0f766e] text-white">
        <div className="mx-auto max-w-7xl px-6 pt-8 pb-10">
          <p className="text-sm font-medium tracking-wide text-white/75 uppercase">Ingresar para operar · leer es público</p>
          <h1 className="mt-2 text-3xl font-semibold">¿Quién opera?</h1>
          {/* ponytail: PIN de demo visible para el jurado. Producción: OIDC con Entra ID + MFA, sin PIN. */}
          <p className="mt-1 max-w-2xl text-white/80">
            Usuarios de la demo con su rol vigente. Elegí uno y escribí el PIN de demo <strong className="font-mono">1234</strong>.
            Cada acción revisa el rol en el servidor y queda en el libro con este usuario.
          </p>
          <p className="mt-2 text-white/80">
            ¿Proveedor nuevo? <a href="/login/registro" className="underline">Registrá tu empresa con RUT y Cámara de Comercio</a>.
            ¿Validador? <a href="/tenant" className="underline">Ingreso de validadores</a>.
          </p>
          <Suspense fallback={<p className="mt-6 text-white/80">Leyendo roles vigentes…</p>}>
            <Lista searchParams={searchParams} />
          </Suspense>
        </div>
      </section>
    </main>
  );
}

async function Lista({ searchParams }: { searchParams: Promise<SP> }) {
  const [sp, usuarios, actual] = await Promise.all([searchParams, usuariosDemo(), usuarioActual()]);
  const volver = (Array.isArray(sp.volver) ? sp.volver[0] : sp.volver) || "/cuadre";
  return (
    <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {usuarios.map((u) => (
        <Entrar key={u.id} id={u.id} nombre={u.nombre} actual={actual?.id === u.id} volver={volver}
          roles={u.roles.map((r) => `${r.rol}${r.emergencia_id === "*" ? "" : ` · ${r.emergencia_id}`}`)} />
      ))}
    </div>
  );
}
