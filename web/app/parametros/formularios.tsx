"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GlassButton } from "@/components/liquid-glass";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassDialog, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogClose, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { toast } from "@/components/liquid-glass/glass-toast";
import { cambiarParametros, type Resultado } from "./acciones";

export type FilaParametro = {
  clave: string; valor: string; unidad: string; origen: string; version: number; vigente_desde: string; seccion: string;
  noEditable: string | null; rango: string; grupo: string[];
};

export function Selector({ e, opciones }: { e: string; opciones: { value: string; label: string }[] }) {
  const router = useRouter();
  return (
    <GlassSelect label={<span className="text-sm font-medium text-white/90">Emergencia</span>} value={e} options={opciones}
      onValueChange={(v) => v && v !== e && router.push(`/parametros?e=${encodeURIComponent(v)}`)} />
  );
}

// Tabla de vigentes + un solo diálogo de edición. El diálogo abre el grupo de claves con orden entre sí
// (umbral_alerta abre las tres del semáforo) para poder moverlas juntas: se validan todas o ninguna.
export function TablaParametros({ e, filas, falta, clave }: { e: string; filas: FilaParametro[]; falta: string | null; clave: string }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const [error, setError] = useState<Resultado>(null); // un rechazo se queda a la vista dentro del diálogo
  const [pendiente, empezar] = useTransition();
  const por = new Map(filas.map((f) => [f.clave, f]));
  const editando = abierta ? (por.get(abierta)?.grupo ?? [abierta]).map((k) => por.get(k)!).filter(Boolean) : [];
  const abrir = (k: string | null) => { setAbierta(k); setError(null); };

  function guardar(fd: FormData) {
    setError(null);
    empezar(async () => {
      const r = await cambiarParametros(null, fd);
      if (!r) return;
      if (r.aceptado) {
        toast.success("Parámetro cambiado", { description: r.motivo });
        abrir(null);
      } else {
        toast.error(`Rechazado por ${r.regla}`, { description: r.motivo, duration: Infinity });
        setError(r);
      }
    });
  }

  return (
    <section aria-labelledby="vigentes">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-4">
        <h2 id="vigentes" className="text-lg font-semibold">Vigentes ahora en {e}</h2>
        <p className="text-sm text-muted-foreground">Cambiar: rol SUPERVISOR, solo para esta emergencia (el global cambia por revisión de código).</p>
      </div>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Clave</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Unidad</TableHead>
              <TableHead>Origen</TableHead><TableHead className="text-right">Versión</TableHead><TableHead>Vigente desde</TableHead>
              <TableHead>PARAMETROS.md</TableHead><TableHead className="text-right">Cambiar</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filas.map((f) => (
              <TableRow key={f.clave} className={f.clave === clave ? "bg-muted" : ""}>
                <TableCell className="font-mono text-xs">
                  <Link href={`/parametros?e=${encodeURIComponent(e)}&clave=${encodeURIComponent(f.clave)}#historial`} className="underline-offset-4 hover:underline" title="Ver historial">{f.clave}</Link>
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">{f.valor}</TableCell>
                <TableCell className="text-muted-foreground">{f.unidad}</TableCell>
                <TableCell>{f.origen === "emergencia" ? <Badge>emergencia</Badge> : <Badge variant="secondary">global</Badge>}</TableCell>
                <TableCell className="text-right tabular-nums">v{f.version}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{f.vigente_desde}</TableCell>
                <TableCell className="text-muted-foreground">{f.seccion}</TableCell>
                <TableCell className="text-right">
                  {f.noEditable ? (
                    <span className="text-xs text-muted-foreground" title={f.noEditable}>no editable aquí</span>
                  ) : (
                    <GlassButton type="button" size="sm" disabled={!!falta} title={falta ?? undefined} onClick={() => abrir(f.clave)}>
                      {falta ?? "Cambiar"}
                    </GlassButton>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <GlassDialog open={!!abierta} onOpenChange={(o) => { if (!o) abrir(null); }}>
        <GlassDialogContent>
          <GlassDialogTitle>Cambiar {editando.length > 1 ? "parámetros relacionados" : editando[0]?.clave}</GlassDialogTitle>
          <GlassDialogDescription>
            Crea una versión nueva solo para {e}, vigente desde ahora (no retroactiva).
            {editando.length > 1 && " Estas claves tienen orden entre sí: se validan juntas, todas o ninguna."}
          </GlassDialogDescription>
          <form key={abierta ?? ""} className="flex flex-col gap-3" onSubmit={(ev) => {
            ev.preventDefault();
            guardar(new FormData(ev.currentTarget));
          }}>
            <input type="hidden" name="e" value={e} />
            {editando.map((f) => (
              <Field key={f.clave} name={`v:${f.clave}`} className="flex flex-col gap-1.5">
                <FieldLabel className="text-sm font-medium"><span className="font-mono">{f.clave}</span> · {f.unidad} · {f.rango}</FieldLabel>
                <input type="hidden" name={`o:${f.clave}`} value={f.valor} />
                <GlassInput inputMode="decimal" defaultValue={f.valor} clearable={false} className="w-full tabular-nums" />
              </Field>
            ))}
            <Field name="motivo" className="flex flex-col gap-1.5">
              <FieldLabel className="text-sm font-medium">Motivo (obligatorio)</FieldLabel>
              <GlassInput placeholder="Por qué cambia, para la auditoría" clearLabel="Borrar motivo" className="w-full" />
            </Field>
            {error && (
              <p role="alert" className="rounded-xl bg-red-600/10 p-3 text-sm font-medium text-red-700 dark:text-red-300">
                Rechazado por {error.regla}: {error.motivo}
              </p>
            )}
            <GlassDialogFooter>
              <GlassDialogClose type="button">Cancelar</GlassDialogClose>
              <GlassButton type="submit" material="tinted" className="bg-[#0468B1] text-white" disabled={pendiente}>
                {pendiente ? "Validando…" : "Guardar versión nueva"}
              </GlassButton>
            </GlassDialogFooter>
          </form>
        </GlassDialogContent>
      </GlassDialog>
    </section>
  );
}
