// Antecedentes de proveedores y donantes (PARAMETROS §25). decidirAntecedentes() es pura: recibe lo que dijo cada
// fuente (Croma o el mock rotulado) y devuelve bloqueos y alertas explicables, cada uno con su fuente.

export type Fuente = { fuente: string; endpoint: string; simulada: boolean; as_of?: string };

export type Antecedentes = {
  rut?: Fuente & { estado: string };                       // RUES / DIAN: ACTIVA, SUSPENDIDA, CANCELADA...
  procuraduria?: Fuente & { sanciones: number };            // procuraduria/disciplinary-records
  contraloria?: Fuente & { responsable_fiscal: boolean };   // contraloria/fiscal-records
  secop?: Fuente & { inhabilidades: number };              // secop/profile o secop/sanctions-search
  ofac?: Fuente & { coincidencias: { nombre: string; puntaje: number }[] }; // ofac/sanctions-screen
  policia_rep_legal?: Fuente & { tiene_antecedentes: boolean }; // policia/criminal-records del representante legal
};

export type Hallazgo = { regla: string; texto: string; fuente: string; simulada: boolean };
export type DecisionAntecedentes = { bloquea: Hallazgo[]; alertas: Hallazgo[]; faltan: string[]; estado: "OK" | "ALERTA" | "BLOQUEA" };

const ACTIVOS = new Set(["ACTIVA", "ACTIVO", "VIGENTE", "REGISTRADO"]);

export function decidirAntecedentes(a: Antecedentes): DecisionAntecedentes {
  const bloquea: Hallazgo[] = [], alertas: Hallazgo[] = [], faltan: string[] = [];
  const h = (f: Fuente, regla: string, texto: string): Hallazgo => ({ regla, texto, fuente: f.endpoint, simulada: f.simulada });
  if (!a.rut) faltan.push("RUT/RUES");
  else if (!ACTIVOS.has(a.rut.estado.toUpperCase())) bloquea.push(h(a.rut, "RUT", `RUT/matrícula ${a.rut.estado}`));
  if (!a.procuraduria) faltan.push("Procuraduría");
  else if (a.procuraduria.sanciones > 0) bloquea.push(h(a.procuraduria, "PROCURADURIA", `${a.procuraduria.sanciones} sanción(es) disciplinaria(s) vigente(s)`));
  if (!a.contraloria) faltan.push("Contraloría");
  else if (a.contraloria.responsable_fiscal) bloquea.push(h(a.contraloria, "CONTRALORIA", "reportado como responsable fiscal (boletín SIBOR)"));
  if (!a.secop) faltan.push("SECOP");
  else if (a.secop.inhabilidades > 0) bloquea.push(h(a.secop, "SECOP", `${a.secop.inhabilidades} inhabilidad(es) o sanción(es) en SECOP`));
  if (!a.ofac) faltan.push("OFAC");
  else if (a.ofac.coincidencias.length)
    bloquea.push(h(a.ofac, "OFAC", `coincide con la lista OFAC: ${a.ofac.coincidencias.map((c) => `${c.nombre} (${c.puntaje}/100)`).join(", ")}`));
  if (a.policia_rep_legal?.tiene_antecedentes)
    alertas.push(h(a.policia_rep_legal, "POLICIA", "el representante legal registra antecedentes judiciales: decide el validador con justificación"));
  return { bloquea, alertas, faltan, estado: bloquea.length ? "BLOQUEA" : alertas.length || faltan.length ? "ALERTA" : "OK" };
}

// Antecedentes de una persona vinculada a la empresa (representante, socio, junta, revisor fiscal): mismas reglas de
// PARAMETROS §25 aplicadas a una persona natural. Policía alerta; el resto bloquea.
export type AntecedentesPersona = {
  procuraduria?: Fuente & { sanciones: number };
  contraloria?: Fuente & { responsable_fiscal: boolean };
  ofac?: Fuente & { coincidencias: { nombre: string; puntaje: number }[] };
  policia?: Fuente & { tiene_antecedentes: boolean };
};

export function decidirPersona(a: AntecedentesPersona): DecisionAntecedentes {
  const bloquea: Hallazgo[] = [], alertas: Hallazgo[] = [], faltan: string[] = [];
  const h = (f: Fuente, regla: string, texto: string): Hallazgo => ({ regla, texto, fuente: f.endpoint, simulada: f.simulada });
  if (!a.procuraduria) faltan.push("Procuraduría");
  else if (a.procuraduria.sanciones > 0) bloquea.push(h(a.procuraduria, "PROCURADURIA", `${a.procuraduria.sanciones} sanción(es) disciplinaria(s) vigente(s)`));
  if (!a.contraloria) faltan.push("Contraloría");
  else if (a.contraloria.responsable_fiscal) bloquea.push(h(a.contraloria, "CONTRALORIA", "reportado como responsable fiscal (boletín SIBOR)"));
  if (!a.ofac) faltan.push("OFAC");
  else if (a.ofac.coincidencias.length)
    bloquea.push(h(a.ofac, "OFAC", `coincide con la lista OFAC: ${a.ofac.coincidencias.map((c) => `${c.nombre} (${c.puntaje}/100)`).join(", ")}`));
  if (!a.policia) faltan.push("Policía");
  else if (a.policia.tiene_antecedentes) alertas.push(h(a.policia, "POLICIA", "registra antecedentes judiciales: decide el validador con justificación"));
  return { bloquea, alertas, faltan, estado: bloquea.length ? "BLOQUEA" : alertas.length || faltan.length ? "ALERTA" : "OK" };
}

// Conteo tolerante de una respuesta de Croma: `found: false` = 0; si no, el largo de la primera lista conocida.
export function contar(data: unknown): number {
  if (!data || typeof data !== "object") return 0;
  const o = data as Record<string, unknown>;
  if (o.found === false) return 0;
  for (const k of ["results", "records", "matches", "items", "sanctions", "processes", "antecedentes", "data"])
    if (Array.isArray(o[k])) return (o[k] as unknown[]).length;
  return o.found === true ? 1 : 0;
}

// Veredicto de certificados (Procuraduría, Contraloría, Policía): busca palabras de «sin antecedentes».
export function sinAntecedentes(data: unknown): boolean {
  if (!data || typeof data !== "object") return true;
  const o = data as Record<string, unknown>;
  if (o.found === false) return true;
  const v = String(o.verdict ?? o.veredicto ?? o.status ?? o.result ?? "").toUpperCase();
  if (/NO (REGISTRA|TIENE|PRESENTA)|SIN ANTECEDENTES|NO SE ENCUENTRA|NOT FOUND|CLEAN|NO_RECORDS/.test(v)) return true;
  if (/REGISTRA|TIENE|PRESENTA|REPORTADO|FOUND|RECORDS/.test(v)) return false;
  return contar(data) === 0;
}
