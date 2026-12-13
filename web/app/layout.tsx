import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import { Sesion } from "./sesion";
import { GlassToaster } from "@/components/liquid-glass/glass-toast";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Control previo · urgencia manifiesta",
  description: "Índice de contratos de urgencia manifiesta y alertas de los agentes de control",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <nav className="mx-auto flex w-full max-w-7xl items-center gap-4 px-6 pt-4 text-sm">
          <Link href="/cuadre" className="underline-offset-4 hover:underline">Cuadre y compuerta</Link>
          <Link href="/factura" className="underline-offset-4 hover:underline">Factura y pago</Link>
          <Link href="/proveedores" className="underline-offset-4 hover:underline">Proveedores</Link>
          <Link href="/parametros" className="underline-offset-4 hover:underline">Parámetros</Link>
          <Link href="/observacion" className="underline-offset-4 hover:underline">Observación SECOP</Link>
          <Link href="/auditoria" className="underline-offset-4 hover:underline">Auditoría</Link>
          <Link href="/pildoras" className="underline-offset-4 hover:underline">Píldoras</Link>
          <Link href="/pqr" className="underline-offset-4 hover:underline">PQR Contraloría</Link>
          <span className="ml-auto flex gap-4 text-zinc-500">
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
