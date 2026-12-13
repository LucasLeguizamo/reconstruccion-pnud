"use client";
// Botón de envío que se deshabilita y cambia el texto mientras la server action corre (consultas externas lentas).
import { useFormStatus } from "react-dom";

export function Enviar({ className, children, pendiente }: { className: string; children: React.ReactNode; pendiente: string }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending} aria-busy={pending}>{pending ? pendiente : children}</button>;
}
