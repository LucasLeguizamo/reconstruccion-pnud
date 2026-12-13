// Paso del código por SMS (compartido por registro e ingreso). SMS simulado en la demo: el código se muestra en pantalla.
import { boton, campo, etiqueta } from "@/components/panel";
import { confirmarOtp } from "./acciones";

export function PasoOtp({ ruta, c, d, sms, cel }: { ruta: string; c: string; d: string; sms?: string; cel?: string }) {
  return (
    <form action={confirmarOtp} className="flex flex-col gap-3">
      <input type="hidden" name="ruta" value={ruta} /><input type="hidden" name="c" value={c} /><input type="hidden" name="d" value={d} />
      <p className="text-sm">Te enviamos un código por SMS{cel ? ` al ${cel}` : ""}.</p>
      {sms && <p className="rounded-lg border bg-secondary p-3 text-sm">
        Tu código de verificación es <strong className="font-mono text-base">{sms}</strong></p>}
      <label className={etiqueta}>Código<input name="codigo" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={`${campo} font-mono tracking-widest`} /></label>
      <button className={boton}>Verificar</button>
    </form>
  );
}
