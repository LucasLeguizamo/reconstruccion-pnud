// Ingreso de validadores (ADR 0029): es el mismo login de PIN con el perfil de entidad revisora.
import { redirect } from "next/navigation";

export default function Page() {
  redirect("/login?perfil=revisora&volver=%2Ftenant%2Fpanel");
}
