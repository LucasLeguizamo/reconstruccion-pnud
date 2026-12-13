// Respaldo SIMULADO de Croma para la demo sin conexión (ADR 0029 §6). Solo se usa con CROMA_MOCK=1 y todo lo que
// devuelve va con simulada: true, que la UI muestra como «SIMULADO». Datos sintéticos: ningún NIT real.
import type { Antecedentes, AntecedentesPersona } from "../antecedentes.ts";

const fuente = (endpoint: string) => ({ fuente: "MOCK", endpoint, simulada: true, as_of: "2026-12-12T00:00:00Z" });

type Ficha = { estado_rut: string; sanciones: number; fiscal: boolean; inhab: number; ofac: string[]; policia: boolean };
const LIMPIO: Ficha = { estado_rut: "ACTIVA", sanciones: 0, fiscal: false, inhab: 0, ofac: [], policia: false };

// NIT → ficha sintética. Cualquier otro NIT responde limpio (como una empresa sin hallazgos).
export const FICHAS: Record<string, Partial<Ficha>> = {
  "900123456": {},                                            // Agua Vital S.A.S.
  "901234567": { policia: true },                             // Suministros Express S.A.S.: rep. legal con antecedentes → alerta
  "800987654": {},                                            // Salud Total S.A.
  "900543210": {},                                            // Educando Futuro
  "901999888": { sanciones: 1, inhab: 1 },                    // Distribuciones Rapidas del Sur SAS (sintética): sancionada → bloquea
  "902555444": { estado_rut: "SUSPENDIDA" },                  // Logistica Express Ya SAS (sintética): RUT suspendido → bloquea
  "900777111": {},                                            // Fundacion Esperanza (donante sintético)
  "999000111": { ofac: ["OFFSHORE HOLDINGS LTD"] },           // Inversiones Offshore Ltd (donante sintético): OFAC → bloquea
};

export function antecedentesMock(nit: string): Antecedentes {
  const f = { ...LIMPIO, ...(FICHAS[nit] ?? {}) };
  return {
    rut: { ...fuente("rues/entity-by-nit"), estado: f.estado_rut },
    procuraduria: { ...fuente("procuraduria/disciplinary-records"), sanciones: f.sanciones },
    contraloria: { ...fuente("contraloria/fiscal-records"), responsable_fiscal: f.fiscal },
    secop: { ...fuente("secop/sanctions-search"), inhabilidades: f.inhab },
    ofac: { ...fuente("ofac/sanctions-screen"), coincidencias: f.ofac.map((nombre) => ({ nombre, puntaje: 96 })) },
    policia_rep_legal: { ...fuente("policia/criminal-records"), tiene_antecedentes: f.policia },
  };
}

// Personas vinculadas (cédulas sintéticas de docs/muestras). Cualquier otra cédula responde limpia.
const PERSONAS: Record<string, { sanciones?: number; fiscal?: boolean; ofac?: string[]; policia?: boolean }> = {
  "79555123": { policia: true },     // representante de Soluciones Rápidas Express (muestra): alerta
  "52000999": { sanciones: 1 },      // socia de Soluciones Rápidas Express (muestra): bloquea
};

export function antecedentesPersonaMock(documento: string): AntecedentesPersona {
  const p = PERSONAS[documento] ?? {};
  return {
    procuraduria: { ...fuente("procuraduria/disciplinary-records"), sanciones: p.sanciones ?? 0 },
    contraloria: { ...fuente("contraloria/fiscal-records"), responsable_fiscal: p.fiscal ?? false },
    ofac: { ...fuente("ofac/sanctions-screen"), coincidencias: (p.ofac ?? []).map((nombre) => ({ nombre, puntaje: 96 })) },
    policia: { ...fuente("policia/criminal-records"), tiene_antecedentes: p.policia ?? false },
  };
}

// DIAN: un CUFE existe salvo que diga NOEXISTE o INVALIDO (así la demo muestra el bloqueo con un CUFE inventado).
export function cufeMock(cufe: string, nit: string): { found: boolean; issuer_nit: string } {
  return { found: !/NOEXISTE|INVALIDO/i.test(cufe) && cufe.length >= 8, issuer_nit: nit };
}

// secop/bidders-search: procesos en los que un NIT pujó (para conflicto de interés con un validador).
export const PUJAS_MOCK: Record<string, string[]> = { "901234567": ["CO1.NTC.SINTETICO-01"], "900123456": ["CO1.NTC.SINTETICO-02"] };

// Conflicto de interés de validadores (cédulas sintéticas). SECOP: NITs con los que la persona contrató.
// SIGEP: documento → entidad donde es servidor público. PEP: personas expuestas políticamente.
export const SECOP_PERSONA_MOCK: Record<string, string[]> = { "80111009": ["902888777"] };
export const SIGEP_MOCK: Record<string, string> = {};
export const PEP_MOCK = new Set(["66123456"]); // revisora fiscal de Constructora Andina (muestra): alerta, no bloquea
