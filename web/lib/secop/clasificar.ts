// Clasificación de un contrato SECOP en un rubro de la emergencia (PARAMETROS §25). Pura y explicable: primero por el
// código UNSPSC (prefijo más largo que coincida), si no por palabras del objeto. El concepto se traduce al código del
// rubro de la emergencia por su código o su nombre (R02 «Alimentación», ALI «Alimentacion»…). Sin concepto o sin rubro
// que lo cubra → null (la sincronización lo trata como fuera de rubro y lo dice).

export type Concepto = "ALIMENTACION" | "AGUA" | "SALUD" | "ALBERGUE" | "EDUCACION" | "PROTECCION" | "COORDINACION" | "MONETARIA";

// Prefijos UNSPSC (segmento, familia o clase) → concepto.
const UNSPSC: [string, Concepto][] = [
  ["50", "ALIMENTACION"], ["9010", "ALIMENTACION"],
  ["4710", "AGUA"], ["4712", "AGUA"], ["4713", "AGUA"], ["5313", "AGUA"], ["7610", "AGUA"], ["7611", "AGUA"], ["7612", "AGUA"], ["831015", "AGUA"],
  ["42", "SALUD"], ["51", "SALUD"], ["85", "SALUD"],
  ["30", "ALBERGUE"], ["72", "ALBERGUE"], ["4912", "ALBERGUE"], ["5212", "ALBERGUE"], ["5610", "ALBERGUE"], ["9011", "ALBERGUE"],
  ["60", "EDUCACION"], ["86", "EDUCACION"],
  ["9314", "PROTECCION"],
  ["78", "COORDINACION"], ["80", "COORDINACION"], ["81", "COORDINACION"], ["55", "COORDINACION"], ["15", "COORDINACION"],
  ["84", "MONETARIA"],
];

const PALABRAS: [RegExp, Concepto][] = [
  [/MERCADO|ALIMENT|RACION|VIVERES|COMIDA|NUTRICI/, "ALIMENTACION"],
  [/AGUA POTABLE|CARROTANQUE|SANEAMIENTO|BATERIAS? SANITARIA|HIGIENE|ACUEDUCTO|ALCANTARILLADO|POTABILIZ/, "AGUA"],
  [/MEDICAMENT|SALUD|HOSPITAL|AMBULANCIA|VACUNA/, "SALUD"],
  [/ALBERGUE|CARPA|COLCHONETA|FRAZADA|COBIJA|HAMACA|HABITAT|NO ALIMENTARIO|VIVIENDA|ARRIENDO/, "ALBERGUE"],
  [/ESCUELA|AULA|EDUCATIV|ESCOLAR|DOCENTE/, "EDUCACION"],
  [/PROTECCION|GENERO|NINEZ|MINAS|VIOLENCIA/, "PROTECCION"],
  [/TRANSPORTE|LOGISTIC|COORDINACI|ALMACENAMIENTO|BODEGA|COMBUSTIBLE|OPERADOR/, "COORDINACION"],
  [/TRANSFERENCIA|BONO|EFECTIVO|MONETARI/, "MONETARIA"],
];

// Concepto → cómo se reconoce el rubro de la emergencia por código o nombre.
const RUBRO: Record<Concepto, RegExp> = {
  ALIMENTACION: /^ALI|ALIMENT/, AGUA: /^AGUA|WASH|SANEAMIENTO/, SALUD: /^SAL$|SALUD/, ALBERGUE: /^ALB|ALBERGUE|HABITAT/,
  EDUCACION: /^EDU|EDUCACION/, PROTECCION: /^PRO|PROTECCION/, COORDINACION: /^LOG|COORDINACION|LOGISTICA/, MONETARIA: /MONETARI|EFECTIVO/,
};

const norm = (s: string) => s.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

export function concepto(unspsc: string, objeto: string): { concepto: Concepto; por: string } | null {
  const u = unspsc.replace(/\D/g, "");
  const porCodigo = UNSPSC.filter(([p]) => u.startsWith(p)).sort((a, b) => b[0].length - a[0].length)[0];
  if (porCodigo) return { concepto: porCodigo[1], por: `UNSPSC ${porCodigo[0]}` };
  const o = norm(objeto);
  for (const [re, c] of PALABRAS) {
    const m = o.match(re);
    if (m) return { concepto: c, por: `objeto («${m[0].toLowerCase()}»)` };
  }
  return null;
}

export function rubroDe(c: Concepto, rubros: { codigo: string; nombre: string }[]): string | null {
  const re = RUBRO[c];
  return rubros.find((r) => re.test(norm(r.codigo)) || re.test(norm(r.nombre)))?.codigo ?? null;
}
