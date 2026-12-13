"use server";
// Registro de proveedores y contratistas con RUT y Cámara de Comercio obligatorios (PARAMETROS §25). analizar() lee los
// anexos para autorrellenar el formulario; registrar() los vuelve a leer en el servidor (NIT y fechas nunca vienen del
// navegador), consulta antecedentes de la empresa y de cada tercero, crea el usuario con su PIN y abre la sesión.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { q } from "@/lib/ch.ts";
import { hashPin } from "@/lib/permisos.ts";
import { iniciarSesion } from "@/lib/sesion.ts";
import { permitirEscrituraPublica } from "@/lib/publico/limites.ts";
import { aCH, alerta, emergencia, insertar, sha256Archivo, texto } from "@/lib/paneles.ts";
import type { Ficha } from "@/lib/empresas/extraccion.ts";
import { analizarAnexos, consultarAntecedentes, enmascarar, evaluarEmpresa, type Evaluacion, type TerceroEvaluado } from "@/lib/empresas/registro.ts";

export type TerceroVista = Omit<TerceroEvaluado, "documento"> & { documento: string };
export type Analisis =
  | { ok: true; ficha: Omit<Ficha, "terceros">; terceros: TerceroVista[]; evaluacion: Evaluacion;
      empresa: { estado: string; hallazgos: string[]; simulada: boolean } | null }
  | { ok: false; error: string }
  | null;
export type Resultado = { error: string } | null;

async function ip() {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}

async function leerAnexos(f: FormData) {
  const [rut, camara] = await Promise.all([sha256Archivo(f.get("rut")), sha256Archivo(f.get("camara"))]);
  if (!rut.bytes || !camara.bytes) return { ok: false as const, error: "Adjunta el RUT y el certificado de Cámara de Comercio: los dos son obligatorios." };
  const pdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF
  if (!pdf(rut.bytes) || !pdf(camara.bytes)) return { ok: false as const, error: "Los anexos deben ser archivos PDF." };
  return { ok: true as const, rut, camara };
}

async function analizarTodo(f: FormData) {
  const a = await leerAnexos(f);
  if (!a.ok) return a;
  const ficha = await analizarAnexos(a.rut.bytes!, a.camara.bytes!);
  if (!ficha.nit) return { ok: false as const, error: "No pudimos leer el NIT en los anexos. Verifica que sean el RUT y el certificado de Cámara de Comercio en PDF digital (no escaneado)." };
  const e = await emergencia({});
  const { empresa, terceros } = await consultarAntecedentes(e, ficha);
  const evaluacion = evaluarEmpresa(ficha, aCH().slice(0, 10), empresa, terceros);
  return { ...a, ficha, empresa, terceros, evaluacion, e };
}

export async function analizar(_: Analisis, f: FormData): Promise<Analisis> {
  if (!permitirEscrituraPublica(await ip()).ok) return { ok: false, error: "Demasiados intentos desde esta conexión. Intenta en un minuto." };
  try {
    const r = await analizarTodo(f);
    if (!r.ok) return { ok: false, error: r.error };
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- terceros se descarta: no sale al navegador
    const { terceros: _t, ...ficha } = r.ficha;
    return {
      ok: true, ficha, evaluacion: r.evaluacion,
      terceros: r.terceros.map((t) => ({ ...t, documento: enmascarar(t.documento) })),
      empresa: r.empresa && { estado: r.empresa.estado, hallazgos: [...r.empresa.bloquea, ...r.empresa.alertas].map((h) => h.texto),
        simulada: [...r.empresa.bloquea, ...r.empresa.alertas].some((h) => h.simulada) },
    };
  } catch (err) {
    return { ok: false, error: `No se pudieron analizar los anexos: ${err instanceof Error ? err.message : "error desconocido"}` };
  }
}

export async function registrar(_: Resultado, f: FormData): Promise<Resultado> {
  if (!permitirEscrituraPublica(await ip()).ok) return { error: "Demasiados intentos desde esta conexión. Intenta en un minuto." };
  const tipo = texto(f.get("tipo"));
  if (tipo !== "PROVEEDOR" && tipo !== "CONTRATISTA") return { error: "Elige si te registras como proveedor o como contratista." };
  const correo = texto(f.get("correo")), telefono = texto(f.get("telefono")), pin = texto(f.get("pin"));
  if (!/^\S+@\S+\.\S+$/.test(correo)) return { error: "Escribe un correo de contacto válido." };
  if (!/^\d{4,6}$/.test(pin)) return { error: "El PIN debe tener entre 4 y 6 dígitos." };
  if (pin !== texto(f.get("pin2"))) return { error: "Los dos PIN no coinciden." };
  if (f.get("ley1581") !== "on") return { error: "Debes autorizar el tratamiento de datos (Ley 1581 de 2012)." };

  const r = await analizarTodo(f);
  if (!r.ok) return { error: r.error };
  const { ficha, evaluacion, empresa, terceros, rut, camara, e } = r;
  const [ya] = await q<{ estado: string }>(`SELECT toString(estado) AS estado FROM empresas_registro FINAL WHERE id = {n:String}`, { n: ficha.nit });
  if (ya) return { error: `La empresa con NIT ${ficha.nit} ya está registrada (estado: ${ya.estado}). Ingresa con tu usuario y PIN.` };

  const ahora = aCH(), version = Date.now();
  const dir = join(process.cwd(), "..", ".anexos");
  await mkdir(dir, { recursive: true });
  await Promise.all([writeFile(join(dir, `${rut.sha256}.pdf`), rut.bytes!), writeFile(join(dir, `${camara.sha256}.pdf`), camara.bytes!)]);

  const contacto = crypto.randomUUID();
  const pii = terceros.map((t) => ({ ...t, pii: crypto.randomUUID() }));
  await insertar("personas_pii", [
    { id: contacto, relacion: "CONTACTO", nombre: ficha.razon_social, telefono, email: correo, finalidad: "Contacto de empresa registrada", consentimiento_ts: ahora, version },
    ...pii.map((t) => ({ id: t.pii, relacion: t.rol.toUpperCase().replace(/\s+/g, "_"), tipo_documento: t.tipo_documento, documento: t.documento,
      nombre: t.nombre, finalidad: "Antecedentes de terceros vinculados a la empresa", consentimiento_ts: ahora, version })),
  ]);

  const usuario_id = `${tipo.toLowerCase()}-${ficha.nit}`;
  await insertar("roles_asignados", [{ usuario_id, nombre: ficha.razon_social, emergencia_id: "*", rol: tipo, accion: "OTORGA", vigente_desde: ahora,
    otorgado_por: "registro-web", motivo: "Registro con RUT y Cámara de Comercio", pin_hash: await hashPin(pin), ts: ahora }]);
  await insertar("usuarios_entidad", [{ usuario_id, entidad: ficha.razon_social, nit: ficha.nit, vigente_desde: ahora, otorgado_por: "registro-web",
    motivo: "Registro con RUT y Cámara de Comercio", ts: ahora }]);
  await insertar("empresas_registro", [{
    id: ficha.nit, tipo, nit: ficha.nit, dv: ficha.dv, razon_social: ficha.razon_social, fecha_constitucion: ficha.fecha_constitucion || null,
    antiguedad_dias: evaluacion.antiguedad_dias, ciiu: ficha.ciiu, actividad: ficha.actividad, municipio: ficha.municipio, direccion: ficha.direccion,
    estado_matricula: ficha.estado_matricula, estado: evaluacion.estado, motivos: evaluacion.motivos,
    terceros: JSON.stringify(pii.map(({ documento, pii: id, ...t }) => ({ ...t, documento: enmascarar(documento), pii_id: id }))),
    antecedentes: JSON.stringify(empresa), extraccion: JSON.stringify({ metodo: ficha.metodo, fuente_fecha: ficha.fuente_fecha, faltan: ficha.faltan, nit_rut: ficha.nit_rut, nit_camara: ficha.nit_camara }),
    rut_sha256: rut.sha256, camara_sha256: camara.sha256, usuario_id, contacto_pii_id: contacto, version, usuario: "registro-web", ts: ahora,
  }]);
  await alerta(e, { regla: "REGISTRO", nivel: evaluacion.estado === "INVALIDA" ? "BLOQUEA" : evaluacion.estado === "CON_ALERTA" ? "ALERTA" : "INFO",
    entidad_tipo: "PROVEEDOR", entidad_id: ficha.nit,
    detalle: `Registro de ${tipo.toLowerCase()} ${ficha.razon_social}: ${evaluacion.estado}${evaluacion.motivos.length ? ` · ${evaluacion.motivos.join("; ")}` : ""}`,
    evidencia: { rut_sha256: rut.sha256, camara_sha256: camara.sha256 },
    simulada: !!empresa?.bloquea.concat(empresa.alertas).some((h) => h.simulada) || terceros.some((t) => t.simulada) });

  await iniciarSesion(usuario_id);
  redirect("/empresa");
}
