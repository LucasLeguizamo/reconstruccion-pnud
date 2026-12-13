"use server";
import { refresh } from "next/cache";
import { cliente } from "@/lib/ch.ts";
import { enCola, registrarRechazoAccion } from "@/lib/libro.ts";
import { ACCION_ROL, conflictoFunciones, tieneRol } from "@/lib/permisos.ts";
import { aflojamientos, explicarP1, validarCambios, type Cambio, type ErrorP1, type Vigente } from "@/lib/parametros.ts";
import { OBSERVACION } from "@/lib/publico/datos.ts";
import { alertaR1, autenticar, exigir, Rechazo } from "@/lib/sesion.ts";

// Veredicto explicable: regla (P1 validación, R1 rol o firma) y el motivo con sus números.
// pideFirma: el cambio afloja un control (§16) y falta la segunda firma; la UI abre el panel de firma y reenvía.
export type Resultado = { aceptado: boolean; regla: string; motivo: string; errores?: ErrorP1[]; pideFirma?: boolean } | null;

const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const ACCION = "cambiar parámetro";
const FUERTE = { select_sequential_consistency: "1" } as const; // ver la versión que acaba de insertar otro cambio

// Vigentes de la emergencia (por la vista única) + mayor versión existente de cada clave en la emergencia o el global.
const VIGENTES = `
SELECT toString(now64(3)) AS ahora, v.clave AS clave, toFloat64(v.valor_num) AS valor_num, v.valor_txt AS valor_txt, v.unidad AS unidad, m.version_max AS version_max
FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = now64(3)) AS v
INNER JOIN (SELECT clave, max(version) AS version_max FROM parametros WHERE emergencia_id IN ({e:String}, '*') GROUP BY clave) AS m
  ON m.clave = v.clave`;

// Formulario: e, motivo y un campo `v:<clave>` por clave editada (más `o:<clave>` con el valor vigente: solo se
// envían las claves que cambiaron).
export async function cambiarParametros(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const motivo = texto(f.get("motivo"));
  const aprobador = texto(f.get("aprobador"));
  const cambios: Cambio[] = [];
  for (const [k, val] of f) {
    if (!k.startsWith("v:")) continue;
    const clave = k.slice(2);
    if (texto(val) !== texto(f.get(`o:${clave}`))) cambios.push({ clave, valor: texto(val) });
  }

  if (!e) return { aceptado: false, regla: "P1", motivo: "falta la emergencia" };
  let usuario: string;
  try {
    // R1: exigir() registra la alerta y el RECHAZO en el libro; aquí solo se muestra el motivo.
    usuario = (await exigir(ACCION_ROL.cambiar_parametros, e, ACCION)).id;
  } catch (err) {
    if (!(err instanceof Rechazo)) throw err;
    refresh();
    return { aceptado: false, regla: err.regla, motivo: err.motivo };
  }

  const c = cliente();
  const existe = await c.query({ query: "SELECT 1 FROM emergencias FINAL WHERE id = {e:String}", query_params: { e }, format: "JSONEachRow" });
  if (!(await existe.json()).length && e !== OBSERVACION) return { aceptado: false, regla: "P1", motivo: `la emergencia ${e} no existe` };
  type Veredicto = { ok: true; filas: { clave: string; valor_num: number; version: number }[]; firma: string } | { ok: false; r: NonNullable<Resultado> };
  const r: Veredicto = await enCola(`parametros:${e}`, async (turno): Promise<Veredicto> => {
    const rs = await c.query({ query: VIGENTES, query_params: { e }, format: "JSONEachRow", clickhouse_settings: FUERTE });
    const vigentes = await rs.json<Vigente & { ahora: string }>();
    const res = validarCambios(vigentes, cambios, motivo);
    // vigente_desde = reloj de ClickHouse (now64(3)), el mismo con que /cuadre lee parametros_vigentes: nunca en el futuro.
    const ts = vigentes[0]?.ahora ?? new Date().toISOString().replace("T", " ").replace("Z", "");
    const alertaP1 = (filas: { clave: string; valor: number | null; umbral: number | null; pedido: string; regla: string; mensaje: string }[]) =>
      c.insert({
        table: "alertas",
        format: "JSONEachRow",
        values: filas.map((x) => ({
          id: crypto.randomUUID(), emergencia_id: e, regla: "P1", nivel: "BLOQUEA", entidad_tipo: "PARAMETRO",
          entidad_id: x.clave, valor: x.valor ?? 0, umbral: x.umbral ?? 0, unidad: "",
          detalle: `${usuario} pidió ${x.clave} = «${x.pedido || "(vacío)"}» en ${e}: rechazado por «${x.regla}». ${x.mensaje}`,
          evidencia: JSON.stringify({ usuario, regla: x.regla, pedido: cambios, motivo }),
          version: Date.now(), ts,
        })),
      });
    if (!res.ok) {
      await alertaP1(res.errores);
      // Los rechazos también quedan en el libro (RECHAZO P1, sin monto), además de la alerta.
      await registrarRechazoAccion({ emergencia_id: e, usuario, accion: ACCION, regla: "P1", motivo: explicarP1(res.errores) }, c);
      return { ok: false, r: { aceptado: false, regla: "P1", motivo: explicarP1(res.errores), errores: res.errores } };
    }

    // §16 «Qué afloja un control»: segunda firma APROBADOR, distinta del solicitante. Se decide aquí, dentro de la
    // cola y con los vigentes recién leídos; lo que calcula el formulario solo sirve para abrir el panel de firma.
    const afloja = aflojamientos(new Map(vigentes.map((v) => [v.clave, Number(v.valor_num)])), new Map(res.filas.map((x) => [x.clave, x.valor_num])));
    let firma = "";
    if (afloja.length) {
      if (!aprobador) {
        const mensaje = `afloja un control y exige segunda firma APROBADOR (§16): ${afloja.join("; ")}`;
        await alertaP1(res.filas.map((x) => ({ clave: x.clave, valor: x.valor_num, umbral: Number(vigentes.find((v) => v.clave === x.clave)?.valor_num ?? 0),
          pedido: String(x.valor_num), regla: "segunda firma", mensaje })));
        await registrarRechazoAccion({ emergencia_id: e, usuario, accion: ACCION, regla: "P1", motivo: `sin segunda firma: ${mensaje}` }, c);
        return { ok: false, r: { aceptado: false, regla: "P1", motivo: `Sin segunda firma: ${mensaje}`, pideFirma: true } };
      }
      // ponytail: firma en el mismo equipo con PIN de demo, igual que /cuadre. Producción: cola de pendientes firmada
      // desde la sesión propia del aprobador (OIDC + MFA).
      const r1 = async (m: string, extra: Record<string, unknown> = {}): Promise<Veredicto> => {
        await alertaR1({ emergencia_id: e, usuario: aprobador, rol: ACCION_ROL.segunda_firma, accion: "segunda firma",
          detalle: `Segunda firma de ${aprobador} para el cambio de parámetros de ${usuario} en ${e}: ${m}`, extra: { solicitante: usuario, pedido: cambios, ...extra } });
        await registrarRechazoAccion({ emergencia_id: e, usuario, accion: ACCION, regla: "R1", motivo: m }, c);
        return { ok: false, r: { aceptado: false, regla: "R1", motivo: m } };
      };
      const propia = conflictoFunciones({ tipo: "FIRMA", solicitante: usuario, aprobadores: [aprobador] });
      if (propia) return r1(propia);
      const a = await autenticar(aprobador, texto(f.get("pin_aprobador")));
      if (!a) return r1(`PIN incorrecto para ${aprobador}`);
      if (!tieneRol(a.roles, ACCION_ROL.segunda_firma, e)) return r1(`${a.id} no tiene rol ${ACCION_ROL.segunda_firma} en ${e}`, { roles: a.roles });
      firma = a.id;
    }
    turno.exigir(); // con el turno vencido otra instancia puede estar versionando las mismas claves (ADR 0031)
    await c.insert({
      table: "parametros",
      format: "JSONEachRow",
      values: res.filas.map((x) => ({
        emergencia_id: e, clave: x.clave, valor_num: x.valor_num, valor_txt: "", unidad: x.unidad, version: x.version,
        vigente_desde: ts, ts, usuario, motivo, fuente: firma ? `UI /parametros · segunda firma ${firma} (afloja un control, §16)` : "UI /parametros",
      })),
    });
    return { ok: true, filas: res.filas, firma };
  }, c);

  refresh();
  if (!r.ok) return r.r;
  return {
    aceptado: true, regla: "",
    motivo: r.filas.map((x) => `${x.clave} = ${x.valor_num} (v${x.version})`).join(", ") + ` en ${e}, vigente desde ahora` +
      (r.firma ? ` · segunda firma de ${r.firma}` : ""),
  };
}
