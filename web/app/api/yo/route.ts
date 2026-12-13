// Roles de la sesión actual, para que el menú muestre solo los módulos de cada perfil. No expone nada más.
import { usuarioActual } from "@/lib/sesion.ts";

export async function GET() {
  const u = await usuarioActual();
  return Response.json({ roles: u ? [...new Set(u.roles.map((r) => r.rol))] : [] }, { headers: { "Cache-Control": "private, no-store" } });
}
