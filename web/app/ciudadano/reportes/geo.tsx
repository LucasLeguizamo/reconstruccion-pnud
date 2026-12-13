"use client";
import { useEffect, useState } from "react";

// Geolocalización automática del dispositivo al reportar (si la persona la permite). Va en campos ocultos; la fecha y la
// hora las pone el servidor.
export function Geo() {
  const [p, setP] = useState<{ lat: string; lon: string; estado: string }>({ lat: "", lon: "", estado: "pidiendo ubicación…" });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- navigator solo existe en el navegador
    if (!("geolocation" in navigator)) { setP((x) => ({ ...x, estado: "este dispositivo no da ubicación" })); return; }
    navigator.geolocation.getCurrentPosition(
      (g) => setP({ lat: String(g.coords.latitude), lon: String(g.coords.longitude), estado: `ubicación ±${Math.round(g.coords.accuracy)} m` }),
      () => setP((x) => ({ ...x, estado: "sin ubicación (no se permitió)" })), { enableHighAccuracy: true, timeout: 10_000 });
  }, []);
  return (
    <>
      <input type="hidden" name="lat" value={p.lat} /><input type="hidden" name="lon" value={p.lon} />
      <p className="text-xs text-muted-foreground" aria-live="polite">Geolocalización: {p.estado}</p>
    </>
  );
}
