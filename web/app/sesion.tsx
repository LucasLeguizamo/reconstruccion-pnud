import Link from "next/link";
import { Button } from "@/components/ui/button";
import { usuarioActual } from "@/lib/sesion.ts";
import { salir } from "./login/acciones";

// Indicador de sesión en la barra. Sin sesión se puede leer todo; el enlace lleva a /login para operar.
export async function Sesion() {
  const u = await usuarioActual();
  if (!u) return <Link href="/login" className="underline-offset-4 hover:underline">Ingresar para operar</Link>;
  const roles = [...new Set(u.roles.map((r) => r.rol))].join(", ");
  return (
    <form action={salir} className="flex items-center gap-3">
      <span><span className="font-medium">{u.nombre}</span> <span className="text-muted-foreground">· {roles}</span></span>
      <Button type="submit" variant="outline" size="sm">Salir</Button>
    </form>
  );
}
