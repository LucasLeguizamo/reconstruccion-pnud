// Extracción de RUT y certificado de Cámara de Comercio (PARAMETROS §25, «Registro de proveedores y contratistas»).
// leerRut() y leerCamara() son puras sobre el texto del PDF. Claude, si hay ANTHROPIC_API_KEY, solo completa campos
// descriptivos y terceros: NIT y fechas se aceptan únicamente si aparecen literales en el texto (§10).

export type Tercero = { rol: string; nombre: string; tipo_documento: string; documento: string };

export type Ficha = {
  nit: string;
  dv: string;
  razon_social: string;
  fecha_constitucion: string; // ISO yyyy-mm-dd o ""
  fuente_fecha: string;
  ciiu: string;
  actividad: string;
  municipio: string;
  direccion: string;
  estado_matricula: string;
  nit_rut: string;
  nit_camara: string;
  terceros: Tercero[];
  faltan: string[];
  metodo: "REGLAS" | "REGLAS+CLAUDE";
};

const MESES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

const iso = (a: number, m: number, d: number) => {
  if (a < 1900 || a > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return "";
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

// Fechas como aparecen en los certificados: «12 de marzo de 2015», «2015/03/12», «12/03/2015», «2015 03 12», «20150312».
export function leerFecha(s: string): string {
  const t = s.toLowerCase();
  let m = t.match(/(\d{1,2})\s+de\s+([a-záéíóú]+)\s+(?:de|del)\s+(\d{4})/);
  if (m && MESES[m[2]]) return iso(+m[3], MESES[m[2]], +m[1]);
  m = t.match(/(\d{4})[\/\-. ](\d{1,2})[\/\-. ](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = t.match(/\b(\d{4})(\d{2})(\d{2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  return "";
}

export const soloDigitos = (s: string) => s.replace(/\D/g, "");

function primero(texto: string, patrones: RegExp[]): string {
  for (const p of patrones) {
    const m = texto.match(p);
    if (m?.[1]) return m[1].trim();
  }
  return "";
}

function nitDe(texto: string): { nit: string; dv: string } {
  const m = texto.match(/N(?:\.\s*)?I(?:\.\s*)?T\.?[^\d\n]{0,40}?(\d{3}[.\s]?\d{3}[.\s]?\d{3,4})\s*[-–]?\s*(\d)?\b/i)
    ?? texto.match(/N[úu]mero de Identificaci[óo]n Tributaria[^\d]{0,40}(\d[\d .]{7,14})\s*(?:DV|[-–])?\s*(\d)?/i);
  if (!m) return { nit: "", dv: "" };
  const d = soloDigitos(m[1]);
  return { nit: d.length === 10 && !m[2] ? d.slice(0, 9) : d, dv: m[2] ?? (d.length === 10 ? d[9] : "") };
}

const limpiarNombre = (s: string) => s.replace(/\s+/g, " ").replace(/[,;:]+$/, "").replace(/(?<![A-Z])\.$/, "").trim();

// Roles de terceros que reconocemos en los certificados, en el orden en que se prueban.
const ROLES: [RegExp, string][] = [
  [/representante\s+legal\s+suplente|suplente\s+del\s+representante|segundo\s+suplente|primer\s+suplente|suplente/i, "Representante legal suplente"],
  [/representante\s+legal|gerente\s+general|gerente/i, "Representante legal"],
  [/revisor\s+fiscal/i, "Revisor fiscal"],
  [/junta\s+directiva|miembro\s+principal|miembro\s+suplente|rengl[oó]n/i, "Junta directiva"],
  [/socios?|accionistas?|asociados?|capital\s+social/i, "Socio"],
  [/contador/i, "Contador"],
];

const rolDe = (s: string) => ROLES.find(([r]) => r.test(s))?.[1] ?? "";

const PERSONA = /([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ'’]+(?:\s+[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ'’]+){1,5})\s*(?:[,\-–]\s*)?(?:identificad[oa]\s+con\s+)?(C\.?\s?C\.?|C[ée]dula\s+de\s+ciudadan[íi]a|C\.?\s?E\.?|Pasaporte|PA)\s*(?:No\.?|N[°º.]|n[úu]mero)?\s*:?\s*([\d.]{5,14})/g;

// Terceros: cada «NOMBRE C.C. 123» toma el rol de su misma línea o, si no tiene, del último encabezado de sección visto.
export function leerTerceros(texto: string): Tercero[] {
  const out: Tercero[] = [];
  const vistos = new Set<string>();
  let seccion = "";
  for (const linea of texto.split(/\n+/)) {
    const enLinea = rolDe(linea);
    const personas = [...linea.matchAll(PERSONA)];
    if (!personas.length) {
      if (enLinea) seccion = enLinea;
      continue;
    }
    for (const p of personas) {
      const antes = linea.slice(0, p.index ?? 0);
      const rol = rolDe(antes) || enLinea || seccion || "Vinculado";
      const documento = soloDigitos(p[3]);
      const nombre = quitarRolDelNombre(p[1]);
      const tipo = /^(pasaporte|pa)$/i.test(p[2]) ? "PA" : /^C\.?\s?E\.?$/i.test(p[2]) ? "CE" : "CC";
      const clave = `${documento}|${rol}`;
      if (documento.length < 5 || nombre.split(" ").length < 2 || vistos.has(clave)) continue;
      vistos.add(clave);
      out.push({ rol, nombre, tipo_documento: tipo, documento });
    }
  }
  return out;
}

function quitarRolDelNombre(n: string): string {
  return limpiarNombre(n.replace(/\b(REPRESENTANTE|LEGAL|SUPLENTE|PRINCIPAL|GERENTE|GENERAL|REVISOR|FISCAL|JUNTA|DIRECTIVA|MIEMBRO|SOCIO|ACCIONISTA|NOMBRE|CARGO|PRIMER|SEGUNDO|RENGL[OÓ]N|CONTADOR)\b/g, ""));
}

export function leerRut(texto: string) {
  const { nit, dv } = nitDe(texto);
  const razon = primero(texto, [
    /Raz[óo]n\s+social\s*:?\s*\n?\s*([^\n]{3,120})/i,
    /35\.\s*Raz[óo]n social\s*\n?\s*([^\n]{3,120})/i,
  ]);
  const inicio = primero(texto, [
    /Fecha\s+(?:de\s+)?inicio\s+(?:de\s+)?actividad(?:es)?[^\d\n]{0,30}([^\n]{6,40})/i,
    /47\.\s*Fecha inicio actividad[^\d\n]{0,20}([^\n]{6,30})/i,
  ]);
  const ciiu = primero(texto, [/Actividad\s+principal[^\n]{0,40}?(?:C[óo]digo|CIIU)?\s*:?\s*([A-Z]?\d{4})\b/i, /46\.\s*C[óo]digo\s*([A-Z]?\d{4})/i]);
  const municipio = primero(texto, [/Ciudad\s*\/?\s*Municipio\s*:?\s*([^\n]{3,60})/i, /Municipio\s*:?\s*([^\n]{3,60})/i]);
  const direccion = primero(texto, [/Direcci[óo]n\s+principal\s*:?\s*([^\n]{5,120})/i, /Direcci[óo]n\s*:?\s*([^\n]{5,120})/i]);
  return { nit, dv, razon_social: limpiarNombre(razon), fecha_inicio: leerFecha(inicio), ciiu, municipio: limpiarNombre(municipio), direccion: limpiarNombre(direccion), terceros: leerTerceros(texto) };
}

export function leerCamara(texto: string) {
  const { nit, dv } = nitDe(texto);
  const razon = primero(texto, [/(?:Raz[óo]n\s+social|Nombre)\s*:?\s*([^\n]{3,120})/i]);
  const constitucion = primero(texto, [
    /Fecha\s+de\s+constituci[óo]n\s*:?\s*([^\n]{6,60})/i,
    /constituida[^\n]{0,160}?(\d{1,2}\s+de\s+[a-záéíóú]+\s+de\s+\d{4})/i,
    /Constituci[óo]n\s*:?[^\n]{0,160}?(\d{1,2}\s+de\s+[a-záéíóú]+\s+de\s+\d{4})/i,
  ]);
  const matricula = primero(texto, [/Fecha\s+de\s+matr[íi]cula\s*:?\s*([^\n]{6,60})/i]);
  const estado = primero(texto, [/Estado\s+(?:de\s+la\s+)?matr[íi]cula\s*:?\s*([A-ZÁÉÍÓÚ]+)/i, /Estado\s*:?\s*(ACTIVA|ACTIVO|CANCELADA|INACTIVA|SUSPENDIDA)/i]);
  const ciiu = primero(texto, [/Actividad\s+principal\s*(?:c[óo]digo\s+CIIU)?\s*:?\s*([A-Z]?\d{4})/i, /CIIU\s*:?\s*([A-Z]?\d{4})/i]);
  const actividad = primero(texto, [/Actividad\s+principal\s*(?:c[óo]digo\s+CIIU)?\s*:?\s*[A-Z]?\d{4}\s*[-–:]?\s*([^\n]{5,140})/i, /Objeto\s+social\s*:?\s*([^\n]{5,200})/i]);
  const municipio = primero(texto, [/Domicilio(?:\s+principal)?\s*:?\s*([^\n]{3,60})/i, /Municipio\s*:?\s*([^\n]{3,60})/i]);
  const direccion = primero(texto, [/Direcci[óo]n(?:\s+del\s+domicilio\s+principal|\s+comercial)?\s*:?\s*([^\n]{5,120})/i]);
  return {
    nit, dv, razon_social: limpiarNombre(razon), fecha_constitucion: leerFecha(constitucion), fecha_matricula: leerFecha(matricula),
    estado_matricula: estado.toUpperCase(), ciiu, actividad: limpiarNombre(actividad), municipio: limpiarNombre(municipio),
    direccion: limpiarNombre(direccion), terceros: leerTerceros(texto),
  };
}

// La fecha que cuenta para la antigüedad es la más antigua de las que aparecen literales en los anexos.
function masAntigua(cands: [string, string][]): [string, string] {
  const v = cands.filter(([f]) => f).sort((a, b) => a[0].localeCompare(b[0]));
  return v[0] ?? ["", ""];
}

export function combinar(rut: ReturnType<typeof leerRut>, cam: ReturnType<typeof leerCamara>): Ficha {
  const [fecha, fuente] = masAntigua([
    [cam.fecha_constitucion, "Constitución (Cámara de Comercio)"],
    [cam.fecha_matricula, "Matrícula mercantil (Cámara de Comercio)"],
    [rut.fecha_inicio, "Inicio de actividad (RUT)"],
  ]);
  const terceros: Tercero[] = [];
  const vistos = new Set<string>();
  for (const t of [...cam.terceros, ...rut.terceros]) {
    const k = `${t.documento}|${t.rol}`;
    if (!vistos.has(k)) { vistos.add(k); terceros.push(t); }
  }
  const f: Ficha = {
    nit: cam.nit || rut.nit,
    dv: cam.dv || rut.dv,
    razon_social: cam.razon_social || rut.razon_social,
    fecha_constitucion: fecha,
    fuente_fecha: fuente,
    ciiu: cam.ciiu || rut.ciiu,
    actividad: cam.actividad,
    municipio: cam.municipio || rut.municipio,
    direccion: cam.direccion || rut.direccion,
    estado_matricula: cam.estado_matricula,
    nit_rut: rut.nit,
    nit_camara: cam.nit,
    terceros,
    faltan: [],
    metodo: "REGLAS",
  };
  f.faltan = faltantes(f);
  return f;
}

export function faltantes(f: Ficha): string[] {
  const out: string[] = [];
  if (!f.nit_rut) out.push("NIT en el RUT");
  if (!f.nit_camara) out.push("NIT en la Cámara de Comercio");
  if (!f.razon_social) out.push("Razón social");
  if (!f.fecha_constitucion) out.push("Fecha de constitución o matrícula");
  if (!f.terceros.some((t) => t.rol === "Representante legal")) out.push("Representante legal");
  return out;
}

// Texto de un PDF digital. Un PDF escaneado (sin capa de texto) devuelve "" y el campo queda para revisión humana.
export async function textoPdf(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  return Array.isArray(text) ? text.join("\n") : text;
}
