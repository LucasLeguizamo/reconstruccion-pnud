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
import { aflojamientos } from "@/lib/parametros.ts";
import { cambiarParametros, type Resultado } from "./acciones";

export type Firmante = { id: string; nombre: string; roles: string[] };
const numero = (v: FormDataEntryValue | null) => Number(String(v ?? "").trim().replace(",", "."));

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
export function TablaParametros({ e, filas, falta, clave, firmantes, solicitante }: {
  e: string; filas: FilaParametro[]; falta: string | null; clave: string; firmantes: Firmante[]; solicitante: string | null;
}) {
  const [abierta, setAbierta] = useState<string | null>(null);
  const [error, setError] = useState<Resultado>(null); // un rechazo se queda a la vista dentro del diálogo
  // §16: el cambio afloja un control → el mismo diálogo pide la segunda firma y reenvía exactamente lo pedido.
  const [firma, setFirma] = useState<{ fd: FormData; razones: string[] } | null>(null);
  const [pendiente, empezar] = useTransition();
  const por = new Map(filas.map((f) => [f.clave, f]));
  const editando = abierta ? (por.get(abierta)?.grupo ?? [abierta]).map((k) => por.get(k)!).filter(Boolean) : [];
  const abrir = (k: string | null) => { setAbierta(k); setError(null); setFirma(null); };

  // Lo que calcula el navegador solo abre el panel de firma antes de enviar; el servidor vuelve a decidir.
  function razonesAfloja(fd: FormData): string[] {
    const actuales = new Map(filas.map((f) => [f.clave, Number(f.valor)]));
    const nuevos = new Map<string, number>();
    for (const [k, v] of fd) {
      if (!k.startsWith("v:") || String(v).trim() === String(fd.get(`o:${k.slice(2)}`) ?? "").trim()) continue;
      const n = numero(v);
      if (Number.isFinite(n)) nuevos.set(k.slice(2), n);
    }
    return aflojamientos(actuales, nuevos);
  }

  function enviar(fd: FormData) {
    setError(null);
    empezar(async () => {
      const r = await cambiarParametros(null, fd);
      if (!r) return;
      if (r.aceptado) {
        toast.success("Parámetro cambiado", { description: r.motivo });
        abrir(null);
      } else if (r.pideFirma) {
        setFirma({ fd, razones: [r.motivo] });
      } else {
        toast.error(`Rechazado por ${r.regla}`, { description: r.motivo, duration: Infinity });
        setError(r);
        // R1 = la firma no vale (propia, PIN, rol): se queda en el panel de firma para reintentar; otro rechazo vuelve a los valores.
        if (r.regla !== "R1") setFirma(null);
      }
    });
  }

  function guardar(fd: FormData) {
    const razones = razonesAfloja(fd);
    if (razones.length) { setError(null); setFirma({ fd, razones }); return; }
    enviar(fd);
  }

  function firmar(datos: FormData) {
    if (!firma) return;
    const f = new FormData();
    for (const [k, v] of firma.fd) f.set(k, v);
    f.set("aprobador", String(datos.get("aprobador") ?? ""));
    f.set("pin_aprobador", String(datos.get("pin_aprobador") ?? ""));
    enviar(f);
  }
  const otros = firmantes.filter((u) => u.id !== solicitante);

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
          {firma && (
            // ponytail: segunda firma en el mismo equipo (usuario + PIN de demo), igual que /cuadre. Producción: el
            // aprobador firma desde su sesión OIDC (Entra ID + MFA). El servidor revalida PIN, rol y que no sea el solicitante.
            <form key="firma" className="flex flex-col gap-3" onSubmit={(ev) => { ev.preventDefault(); firmar(new FormData(ev.currentTarget)); }}>
              <div role="status" className="rounded-xl bg-amber-500/15 p-3 text-sm">
                <p className="font-semibold">Este cambio afloja un control: exige segunda firma (PARAMETROS §16)</p>
                <ul className="mt-1 list-disc pl-5">{firma.razones.map((x) => <li key={x}>{x}</li>)}</ul>
                <p className="mt-1">Firma un usuario con rol APROBADOR en {e}, distinto de quien solicita, con su PIN.</p>
              </div>
              <GlassSelect name="aprobador" label={<span className="text-sm font-medium">Aprobador</span>}
                defaultValue={otros.find((u) => u.roles.includes("APROBADOR"))?.id ?? firmantes[0]?.id ?? null}
                options={firmantes.map((u) => ({ value: u.id, label: `${u.nombre} · ${u.roles.join(", ") || "sin rol aquí"}` }))} className="w-full" />
              <Field name="pin_aprobador" className="flex flex-col gap-1.5">
                <FieldLabel className="text-sm font-medium">PIN del aprobador</FieldLabel>
                <GlassInput type="password" inputMode="numeric" autoComplete="off" required clearable={false} className="w-full" />
              </Field>
              {error && (
                <p role="alert" className="rounded-xl bg-red-600/10 p-3 text-sm font-medium text-red-700 dark:text-red-300">
                  Rechazado por {error.regla}: {error.motivo}
                </p>
              )}
              <GlassDialogFooter>
                <GlassButton type="button" onClick={() => setFirma(null)}>Volver</GlassButton>
                <GlassButton type="submit" material="tinted" className="bg-primary text-primary-foreground" disabled={pendiente}>
                  {pendiente ? "Validando…" : "Firmar y guardar"}
                </GlassButton>
              </GlassDialogFooter>
            </form>
          )}
          {/* El formulario de valores queda montado (oculto) durante la firma: «Volver» no pierde lo escrito. */}
            <form key={abierta ?? ""} className={`${firma ? "hidden" : "flex"} flex-col gap-3`} onSubmit={(ev) => {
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
                <GlassButton type="submit" material="tinted" className="bg-primary text-primary-foreground" disabled={pendiente}>
                  {pendiente ? "Validando…" : "Guardar versión nueva"}
                </GlassButton>
              </GlassDialogFooter>
            </form>
        </GlassDialogContent>
      </GlassDialog>
    </section>
  );
}
