import type { Metadata } from "next";
import { Bricolage_Grotesque, IBM_Plex_Mono, Manrope } from "next/font/google";
import { Suspense } from "react";
import { Chrome } from "@/components/chrome";
import { Sesion } from "./sesion";
import { GlassToaster } from "@/components/liquid-glass/glass-toast";
import "./globals.css";
import { datosEstructurados, DESCRIPCION, indexable, NOMBRE, origenSitio } from "@/lib/seo";

const manrope = Manrope({
  variable: "--font-sans-app",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

const display = Bricolage_Grotesque({
  variable: "--font-display-family",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});

const mono = IBM_Plex_Mono({
  variable: "--font-mono-app",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: origenSitio(),
  title: { default: `${NOMBRE} — Cada peso de la emergencia, a la vista`, template: `%s | ${NOMBRE}` },
  description: DESCRIPCION,
  applicationName: NOMBRE,
  robots: { index: indexable(), follow: true },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const jsonLd = datosEstructurados();
  return (
    <html lang="es" className={`${manrope.variable} ${display.variable} ${mono.variable} h-full`}>
      <body className="flex min-h-full flex-col bg-background text-foreground">
        {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />}
        <Chrome sesion={<Suspense fallback={null}><Sesion /></Suspense>}>{children}</Chrome>
        <GlassToaster side="bottom" align="end" title="Veredictos" labels={{ less: "Mostrar menos", clear: "Borrar" }} />
      </body>
    </html>
  );
}
