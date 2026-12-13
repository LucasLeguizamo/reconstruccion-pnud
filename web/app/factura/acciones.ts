"use server";
// Ciclo factura → recibido → pago. Cada acción exige su rol (PARAMETROS §17) y la decisión es de la compuerta
// (registrar → evaluar dentro de la cola por emergencia). El usuario del evento sale de la sesión, nunca del formulario.
import { createHash } from "node:crypto";
import { refresh } from "next/cache";
import { registrar, type Pedido } from "@/lib/libro.ts";
import { exigir, Rechazo, type Rol, type Usuario } from "@/lib/sesion.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { reenvioDe, segundaFirma } from "@/lib/firma.ts";
import type { Linea } from "@/lib/compuerta.ts";

export type Resultado = { aceptado: boolean; regla: string; motivo: string; pideFirma?: boolean; rechazo_id?: string } | null;

const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const entero = (v: FormDataEntryValue | null) => Number(texto(v).replace(/\D/g, ""));
const cantidad = (v: FormDataEntryValue | null) => Number(texto(v).replace(",", "."));

async function sha256(v: FormDataEntryValue | null): Promise<string> {
  if (!(v instanceof File) || v.size === 0) return "";
  return createHash("sha256").update(Buffer.from(await v.arrayBuffer())).digest("hex");
}

// Si falta el rol, exigir() deja alerta R1 + RECHAZO R1 en el libro; acá solo se devuelve el motivo.
async function operador(rol: Rol, e: string, accion: string, pedido: (usuario: string) => Pedido): Promise<Usuario | Resultado> {
  try {
    return await exigir(rol, e, accion, pedido);
  } catch (err) {
    if (!(err instanceof Rechazo)) throw err;
    refresh();
    return { aceptado: false, regla: err.regla, motivo: err.motivo };
  }
}
const esUsuario = (x: Usuario | Resultado): x is Usuario => !!x && "roles" in x;

async function correr(rol: Rol, e: string, accion: string, pedido: (usuario: string) => Pedido): Promise<Resultado> {
  const u = await operador(rol, e, accion, pedido);
  if (!esUsuario(u)) return u;
  const d = await registrar(pedido(u.id));
  refresh();
  return { aceptado: d.aceptado, regla: d.regla, motivo: d.aceptado ? d.eventos[0]?.motivo ?? d.motivo : d.motivo };
}

// FACTURA (REVISOR_COMPRAS): cabecera, líneas item_i/cantidad_i/precio_i y, si se adjunta, el archivo (SHA-256 para D3;
// el archivo no se guarda). El techo de cada ítem lo pone el servidor desde el catálogo.
export async function cargarFactura(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const lineas: Linea[] = [];
  for (let i = 0; f.has(`item_${i}`); i++)
    lineas.push({ linea: i + 1, item: texto(f.get(`item_${i}`)), cantidad: cantidad(f.get(`cantidad_${i}`)), precio_unitario: entero(f.get(`precio_${i}`)) });
  const hash = await sha256(f.get("archivo"));
  const id = crypto.randomUUID();
  const numero = texto(f.get("numero"));
  const pedido = (usuario: string): Pedido => ({
    emergencia_id: e, tipo: "FACTURA", id, factura_id: `fac-${id.slice(0, 8)}`, asignacion_id: texto(f.get("asignacion")),
    nit: texto(f.get("nit")), numero, cufe: texto(f.get("cufe")), sha256: hash, fecha_emision: texto(f.get("fecha")) || new Date().toISOString().slice(0, 10),
    lineas, usuario, motivo: `Factura ${numero}`,
  });
  return correr(ACCION_ROL.cargar_factura, e, "cargar factura", pedido);
}

// RECIBIDO (RECEPTOR): constancia mínima de §6. Quién = la sesión; cuándo = la compuerta; dónde, cantidades por línea
// y foto o firma, del formulario. Si se adjunta foto, se guarda su nombre y hash como evidencia.
export async function registrarRecibido(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const cantidades: Record<number, number> = {};
  for (const [k, v] of f) if (k.startsWith("recibida_")) cantidades[Number(k.slice(9))] = texto(v) === "" ? NaN : cantidad(v);
  const foto = f.get("foto");
  const hash = await sha256(foto);
  const evidencia = [texto(f.get("evidencia")), hash && foto instanceof File ? `${foto.name} sha256:${hash}` : ""].filter(Boolean).join(" · ");
  const id = crypto.randomUUID();
  const pedido = (usuario: string): Pedido => ({
    emergencia_id: e, tipo: "RECIBIDO", id, factura_id: texto(f.get("factura")), lugar: texto(f.get("lugar")),
    municipio_dane: texto(f.get("municipio")), evidencia, cantidades, usuario, motivo: "Constancia de recibido",
  });
  return correr(ACCION_ROL.recibido, e, "registrar recibido", pedido);
}

// PAGO (PAGADOR): giro de una factura causada.
export async function pagar(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const id = crypto.randomUUID();
  const pedido = (usuario: string): Pedido => ({
    emergencia_id: e, tipo: "PAGO", id, factura_id: texto(f.get("factura")), monto: entero(f.get("monto")), usuario, motivo: "Giro",
  });
  return correr(ACCION_ROL.pago, e, "registrar pago", pedido);
}

// RESOLVER_ALERTA (REVISOR_COMPRAS + segunda firma de un APROBADOR que no cargó la factura; ADR 0007): nueva versión de
// una alerta que retiene un pago, RESUELTA (libera el giro) o DESCARTADA (la factura no se paga), con justificación.
export async function resolverAlerta(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const id = crypto.randomUUID();
  const aprobador = texto(f.get("aprobador"));
  const pedido = (usuario: string): Pedido => ({
    emergencia_id: e, tipo: "RESOLVER_ALERTA", id, alerta_id: texto(f.get("alerta")), resolucion: f.get("resolucion") === "DESCARTADA" ? "DESCARTADA" : "RESUELTA",
    aprobaciones: aprobador ? [aprobador] : [], usuario, motivo: texto(f.get("motivo")), reenvio_de: reenvioDe(f),
  });
  const u = await operador(ACCION_ROL.resolver_alerta, e, "resolver alerta", pedido);
  if (!esUsuario(u)) return u;
  const firma = await segundaFirma(f, e, u, pedido(u.id), "la resolución de la alerta");
  if (firma) return firma;
  const d = await registrar(pedido(u.id));
  refresh();
  return { aceptado: d.aceptado, regla: d.regla, motivo: d.aceptado ? d.eventos[0]?.motivo ?? d.motivo : d.motivo };
}
