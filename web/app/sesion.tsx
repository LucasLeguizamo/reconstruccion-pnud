import Link from "next/link";
import { LogIn, LogOut } from "lucide-react";
import { usuarioActual } from "@/lib/sesion.ts";
import { iniciales, nombrePersona, nombreRol } from "@/lib/roles-texto";
import { salir } from "./login/acciones";

// Indicador de sesión en la barra. Sin sesión se puede leer todo; el enlace lleva a /login para operar.
export async function Sesion() {
  const u = await usuarioActual();
  if (!u) {
    return (
      <Link href="/login" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground shadow-sm transition hover:brightness-110">
        <LogIn className="h-3.5 w-3.5" /> Ingresar
      </Link>
    );
  }
  const roles = [...new Set(u.roles.map((r) => nombreRol(r.rol)))];
  return (
    <form action={salir} className="flex items-center gap-1 rounded-full border bg-card py-1 pl-1 pr-1 text-foreground shadow-xs">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-primary to-civic text-[11px] font-bold text-white">{iniciales(u.nombre)}</span>
      <span className="hidden max-w-44 px-1.5 leading-tight sm:block">
        <span className="block truncate text-xs font-bold">{nombrePersona(u.nombre)}</span>
        <span className="block truncate text-[10.5px] text-muted-foreground">{roles[0]}{roles.length > 1 ? ` +${roles.length - 1}` : ""}</span>
      </span>
      <button type="submit" aria-label="Cerrar sesión" title="Cerrar sesión" className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive">
        <LogOut className="h-3.5 w-3.5" />
      </button>
    </form>
  );
}
