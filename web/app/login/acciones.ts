"use server";
import { redirect } from "next/navigation";
import { autenticar, cerrarSesion, iniciarSesion } from "@/lib/sesion.ts";

export type Ingreso = { error: string } | null;

// Solo rutas internas: evita usar el login como redirector abierto.
const destino = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "");
  return s.startsWith("/") && !s.startsWith("//") ? s : "/cuadre";
};

export async function entrar(_: Ingreso, f: FormData): Promise<Ingreso> {
  const u = await autenticar(String(f.get("usuario") ?? ""), String(f.get("pin") ?? ""));
  if (!u) return { error: "Usuario o PIN incorrecto." };
  await iniciarSesion(u.id);
  redirect(destino(f.get("volver")));
}

export async function salir() {
  await cerrarSesion();
  redirect("/cuadre");
}
