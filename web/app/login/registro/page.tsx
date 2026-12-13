// Registro de proveedores y contratistas (PARAMETROS §25): RUT y Cámara de Comercio obligatorios, datos autorrellenados,
// antigüedad mínima y antecedentes de la empresa y de cada tercero. El usuario queda creado con su PIN y entra a /empresa.
import Link from "next/link";
import { AsistenteRegistro } from "./asistente";

export default function Page() {
  return (
    <main className="w-full">
      <section className="relative overflow-hidden border-b bg-gradient-to-br from-card via-card to-secondary/70">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative mx-auto max-w-4xl px-4 py-8 sm:px-6">
          <p className="inline-flex items-center gap-2 rounded-full bg-civic/10 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-civic">
            <span className="h-1.5 w-1.5 rounded-full bg-civic" />Proveedores y contratistas
          </p>
          <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-[2.6rem] sm:leading-[1.1]">Registra tu empresa</h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-6 text-muted-foreground">
            Sube el RUT y el certificado de Cámara de Comercio: llenamos el formulario por ti y revisamos los antecedentes de la empresa y de sus vinculados.
            ¿Ya estás registrado? <Link href="/login?perfil=empresa" className="font-bold text-primary hover:underline">Ingresa aquí</Link>.
          </p>
        </div>
      </section>
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <AsistenteRegistro />
      </div>
    </main>
  );
}
