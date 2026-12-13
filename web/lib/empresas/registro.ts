// Registro de proveedores y contratistas (PARAMETROS §25, «Registro de proveedores y contratistas»).
// evaluarEmpresa() es pura: recibe la ficha extraída y los antecedentes y devuelve estado y motivos explicables.
// analizarAnexos() y consultarAntecedentes() son de servidor (leen PDF y consultan Croma o su mock rotulado).
import type { DecisionAntecedentes } from "../antecedentes.ts";
import { combinar, leerCamara, leerRut, textoPdf, type Ficha, type Tercero } from "./extraccion.ts";

// Copia de PARAMETROS §25 (configuración del registro, no filas de `parametros`): si cambia allá, cambia aquí.
export const REGISTRO = { empresa_antiguedad_min_dias: 365 } as const;

export type EstadoEmpresa = "EN_REVISION" | "CON_ALERTA" | "INVALIDA" | "HABILITADA" | "RECHAZADA";
export type TerceroEvaluado = Tercero & { estado: DecisionAntecedentes["estado"]; hallazgos: string[]; faltan: string[]; simulada: boolean };
export type Evaluacion = { estado: EstadoEmpresa; motivos: string[]; antiguedad_dias: number; minimo_dias: number };

export const diasEntre = (desde: string, hasta: string) => Math.floor((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);

export function evaluarEmpresa(f: Ficha, hoy: string, empresa: DecisionAntecedentes | null, terceros: TerceroEvaluado[],
  minDias: number = REGISTRO.empresa_antiguedad_min_dias): Evaluacion {
  const invalida: string[] = [], alerta: string[] = [];
  const antiguedad = f.fecha_constitucion ? diasEntre(f.fecha_constitucion, hoy) : -1;
  if (antiguedad >= 0 && antiguedad <= minDias)
    invalida.push(`Empresa con ${antiguedad} días de constituida (${f.fuente_fecha}): el mínimo es más de ${minDias} días`);
  if (f.nit_rut && f.nit_camara && f.nit_rut !== f.nit_camara)
    invalida.push(`El NIT del RUT (${f.nit_rut}) no coincide con el de la Cámara de Comercio (${f.nit_camara})`);
  if (f.estado_matricula && !/ACTIV/.test(f.estado_matricula)) invalida.push(`Matrícula mercantil ${f.estado_matricula}`);
  for (const b of empresa?.bloquea ?? []) invalida.push(`Empresa: ${b.texto}`);
  for (const t of terceros) for (const h of t.estado === "BLOQUEA" ? t.hallazgos : []) invalida.push(`${t.rol} ${t.nombre}: ${h}`);
  for (const a of empresa?.alertas ?? []) alerta.push(`Empresa: ${a.texto}`);
  for (const t of terceros) if (t.estado === "ALERTA") for (const h of t.hallazgos) alerta.push(`${t.rol} ${t.nombre}: ${h}`);
  for (const c of f.faltan) alerta.push(`No se encontró en los anexos: ${c}`);
  const sinConsultar = [...new Set([...(empresa?.faltan ?? []), ...terceros.flatMap((t) => t.faltan)])];
  if (sinConsultar.length) alerta.push(`Fuentes sin respuesta: ${sinConsultar.join(", ")}`);
  return {
    estado: invalida.length ? "INVALIDA" : alerta.length ? "CON_ALERTA" : "EN_REVISION",
    motivos: [...invalida, ...alerta],
    antiguedad_dias: antiguedad,
    minimo_dias: minDias,
  };
}

export async function analizarAnexos(rut: Uint8Array, camara: Uint8Array): Promise<Ficha> {
  const [tr, tc] = await Promise.all([textoPdf(rut).catch(() => ""), textoPdf(camara).catch(() => "")]);
  let f = combinar(leerRut(tr), leerCamara(tc));
  if (!tr) f.faltan.unshift("Texto del RUT (¿PDF escaneado?)");
  if (!tc) f.faltan.unshift("Texto de la Cámara de Comercio (¿PDF escaneado?)");
  const { claudeDisponible, completarConClaude } = await import("./claude.ts");
  if (claudeDisponible() && (f.faltan.length || !f.terceros.length)) f = await completarConClaude(f, tr, tc).catch(() => f);
  return f;
}

export async function consultarAntecedentes(emergencia_id: string, f: Ficha) {
  const { antecedentesDe, antecedentesPersona } = await import("../croma/externos.ts");
  const { decidirAntecedentes, decidirPersona } = await import("../antecedentes.ts");
  const [empresa, terceros] = await Promise.all([
    f.nit ? antecedentesDe(emergencia_id, f.nit, f.razon_social).then(decidirAntecedentes) : Promise.resolve(null),
    Promise.all(f.terceros.map(async (t): Promise<TerceroEvaluado> => {
      const d = decidirPersona(await antecedentesPersona(emergencia_id, t.documento, t.tipo_documento));
      return { ...t, estado: d.estado, hallazgos: [...d.bloquea, ...d.alertas].map((h) => h.texto), faltan: d.faltan,
        simulada: [...d.bloquea, ...d.alertas].some((h) => h.simulada) };
    })),
  ]);
  return { empresa, terceros };
}

export const enmascarar = (doc: string) => (doc.length > 4 ? `${"•".repeat(Math.min(6, doc.length - 4))}${doc.slice(-4)}` : doc);
