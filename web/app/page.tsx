import { redirect } from "next/navigation";

// La portada es la compuerta (el cuadre), no el tablero de observación externa, que vive en /observacion.
export default function Home() {
  redirect("/cuadre");
}
