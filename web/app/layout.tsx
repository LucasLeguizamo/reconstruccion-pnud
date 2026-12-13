import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { Sesion } from "./sesion";
import { GlassToaster } from "@/components/liquid-glass/glass-toast";
import "./globals.css";
import { datosEstructurados, DESCRIPCION, indexable, NOMBRE, origenSitio } from "@/lib/seo";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: origenSitio(),
  title: { default: `${NOMBRE} | Control previo del gasto de emergencias`, template: `%s | ${NOMBRE}` },
  description: DESCRIPCION,
  applicationName: NOMBRE,
  robots: { index: indexable(), follow: true },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const jsonLd = datosEstructurados();
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />}
        <nav className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-4 text-sm sm:px-6">
          <Link href="/" className="font-semibold underline-offset-4 hover:underline">Inicio</Link>
          <Link href="/transparencia" className="underline-offset-4 hover:underline">Transparencia</Link>
          <Link href="/tenant/panel" className="underline-offset-4 hover:underline">Validadores</Link>
          <Link href="/contractors" className="underline-offset-4 hover:underline">Contratistas</Link>
          <Link href="/providers" className="underline-offset-4 hover:underline">Proveedores</Link>
          <Link href="/ciudadano/reportes" className="underline-offset-4 hover:underline">Ciudadanía</Link>
          <Link href="/cuadre" className="underline-offset-4 hover:underline">Cuadre y compuerta</Link>
          <Link href="/factura" className="underline-offset-4 hover:underline">Factura y pago</Link>
          <Link href="/proveedores" className="underline-offset-4 hover:underline">Proveedores</Link>
          <Link href="/parametros" className="underline-offset-4 hover:underline">Parámetros</Link>
          <Link href="/observacion" className="underline-offset-4 hover:underline">Observación SECOP</Link>
          <Link href="/auditoria" className="underline-offset-4 hover:underline">Auditoría</Link>
          <Link href="/pildoras" className="underline-offset-4 hover:underline">Píldoras</Link>
          <Link href="/pqr" className="underline-offset-4 hover:underline">PQR Contraloría</Link>
          <span className="ml-auto hidden gap-4 text-zinc-500 lg:flex">
            <a href="/api/v1/openapi.json" className="underline-offset-4 hover:underline">API pública (OpenAPI)</a>
            <a href="/llms.txt" className="underline-offset-4 hover:underline">llms.txt</a>
          </span>
          <Suspense fallback={null}><Sesion /></Suspense>
        </nav>
        {children}
        <GlassToaster side="bottom" align="end" title="Veredictos" labels={{ less: "Mostrar menos", clear: "Borrar" }} />
      </body>
    </html>
  );
}
