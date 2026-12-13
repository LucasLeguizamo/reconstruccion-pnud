import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export type VistaPildora = {
  id: string; emergencia_id: string; titular: string; frase: string; regla_en_claro: string; mp4: string;
  datos: { cifra?: string; etiqueta_cifra?: string; nombre_regla?: string; fecha?: string; fuente?: string; hook?: string };
};

export const leerDatos = (s: string): VistaPildora["datos"] => { try { return JSON.parse(s); } catch { return {}; } };

// Video vertical + su texto completo debajo (transcripción para quien no oye el video y para lectores de pantalla).
// Con hook (ADR 0009) el video abre con él: va primero, y el titular queda como bajada.
export function Tarjeta({ p, estado, pie }: { p: VistaPildora; estado?: ReactNode; pie?: ReactNode }) {
  const desc = `t-${p.id}`;
  return (
    <Card className="overflow-hidden pt-0">
      {p.mp4 ? (
        <video src={p.mp4} controls playsInline preload="metadata" aria-describedby={desc} className="aspect-[9/16] w-full bg-[#0a1c33]" />
      ) : (
        <div className="flex aspect-[9/16] w-full items-center justify-center bg-muted p-6 text-center text-muted-foreground">Sin video: la verificación lo detuvo antes del render.</div>
      )}
      <CardContent className="space-y-2" id={desc}>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {estado}<span>{p.emergencia_id}</span>{p.datos.fecha && <span>· {p.datos.fecha}</span>}
        </div>
        {p.datos.hook && <p className="text-xl leading-snug font-bold">{p.datos.hook}</p>}
        <h3 className={p.datos.hook ? "leading-snug font-medium italic" : "text-lg leading-snug font-semibold"}>{p.titular}</h3>
        {p.datos.cifra && <p className="text-2xl font-bold tabular-nums">{p.datos.cifra} <span className="text-base font-medium">{p.datos.etiqueta_cifra}</span></p>}
        <p>{p.frase}</p>
        <p className="text-sm"><Badge variant="secondary">{p.datos.nombre_regla || "Regla"}</Badge> {p.regla_en_claro}</p>
        {p.datos.fuente && <p className="text-xs text-muted-foreground">Datos del libro · <a className="underline" href={p.datos.fuente}>{p.datos.fuente}</a></p>}
        {pie}
      </CardContent>
    </Card>
  );
}
