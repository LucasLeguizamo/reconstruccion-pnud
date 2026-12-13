import Link from "next/link";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

// Enlace desde /auditoria a la cola A19 priorizada (componente aparte para no tocar la página principal).
export function TarjetaA19() {
  return (
    <Link href="/auditoria/a19" className="mb-8 block">
      <Card className="transition-colors hover:bg-muted/50">
        <CardHeader>
          <CardTitle>A19 priorizada por System One →</CardTitle>
          <CardDescription>
            A19 marca toda urgencia del DL 1420 cuyo objeto no nombra el sismo. Un modelo lee cada objeto y ordena la cola:
            qué es gasto ordinario, qué es de otro evento y qué es atención concreta. Observación: no cambia el score.
          </CardDescription>
        </CardHeader>
      </Card>
    </Link>
  );
}
