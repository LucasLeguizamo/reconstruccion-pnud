"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

// Actualización en tiempo real del tablero: vuelve a leer el libro cada `segundos` (PARAMETROS §25, tablero_refresco_s).
export function Refresco({ segundos }: { segundos: number }) {
  const router = useRouter();
  const [hora, setHora] = useState<string>("");
  useEffect(() => {
    setHora(new Date().toLocaleTimeString("es-CO"));
    const t = setInterval(() => { router.refresh(); setHora(new Date().toLocaleTimeString("es-CO")); }, segundos * 1000);
    return () => clearInterval(t);
  }, [router, segundos]);
  return <span className="text-sm text-muted-foreground" aria-live="polite">Se actualiza solo cada {segundos} s · última lectura {hora || "…"}</span>;
}
