// Genera RUT y certificados de Cámara de Comercio de muestra (datos sintéticos, ningún NIT ni cédula real) para probar
// el registro de proveedores y contratistas. Uso: node scripts/anexos-muestra.ts [carpeta]   (por defecto ../docs/muestras)
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

type Empresa = {
  archivo: string; razon: string; nit: string; dv: string; constitucion: string; matricula: string; inicio: string;
  ciiu: string; actividad: string; municipio: string; direccion: string;
  personas: { cargo: string; nombre: string; cc: string }[];
};

const EMPRESAS: Empresa[] = [
  {
    archivo: "constructora-andina", razon: "CONSTRUCTORA ANDINA DEL VALLE S.A.S.", nit: "901.456.789", dv: "3",
    constitucion: "14 de marzo de 2016", matricula: "18 de marzo de 2016", inicio: "2016 03 18", ciiu: "4290",
    actividad: "Construcción de otras obras de ingeniería civil", municipio: "Cali, Valle del Cauca", direccion: "Calle 5 # 38-25 Oficina 402",
    personas: [
      { cargo: "Representante legal", nombre: "MARIA FERNANDA OSPINA ROJAS", cc: "31.987.654" },
      { cargo: "Representante legal suplente", nombre: "CARLOS ANDRES MEJIA TORO", cc: "16.789.012" },
      { cargo: "Revisor fiscal", nombre: "LUZ ADRIANA CASTAÑO PEREZ", cc: "66.123.456" },
      { cargo: "Socio", nombre: "JORGE ELIECER OSPINA DUQUE", cc: "14.555.321" },
    ],
  },
  {
    archivo: "soluciones-express", razon: "SOLUCIONES RAPIDAS EXPRESS S.A.S.", nit: "902.888.777", dv: "1",
    constitucion: "15 de julio de 2026", matricula: "17 de julio de 2026", inicio: "2026 07 17", ciiu: "4659",
    actividad: "Comercio al por mayor de otros tipos de maquinaria y equipo", municipio: "Bogotá D.C.", direccion: "Carrera 15 # 93-60",
    personas: [
      { cargo: "Representante legal", nombre: "ANDRES FELIPE GOMEZ RUIZ", cc: "79.555.123" },
      { cargo: "Socio", nombre: "DIANA MARCELA RUIZ LOPEZ", cc: "52.000.999" },
    ],
  },
];

async function pdf(lineas: [string, number?, boolean?][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([612, 792]);
  let y = 740;
  for (const [t, size = 10, bold = false] of lineas) {
    if (y < 60) { page = doc.addPage([612, 792]); y = 740; }
    page.drawText(t, { x: 50, y, size, font: bold ? negrita : normal, color: rgb(0.1, 0.1, 0.15) });
    y -= size + 8;
  }
  return doc.save();
}

const rut = (e: Empresa) => pdf([
  ["DIRECCIÓN DE IMPUESTOS Y ADUANAS NACIONALES - DIAN", 12, true],
  ["Formulario del Registro Único Tributario - Hoja principal", 11, true],
  ["", 6],
  [`5. Número de Identificación Tributaria (NIT): ${e.nit.replaceAll(".", "")}  6. DV: ${e.dv}`],
  [`35. Razón social: ${e.razon}`],
  ["Dirección seccional: Impuestos de " + e.municipio.split(",")[0]],
  [`Ciudad/Municipio: ${e.municipio}`],
  [`Dirección principal: ${e.direccion}`],
  [`46. Código actividad principal: ${e.ciiu}`],
  [`47. Fecha inicio actividad: ${e.inicio}`],
  ["53. Responsabilidades: 05 Impuesto renta y complementarios régimen ordinario; 48 Impuesto sobre las ventas - IVA"],
  ["", 6],
  ["Hoja 3 - Representación", 11, true],
  ...e.personas.filter((p) => p.cargo.startsWith("Representante")).map((p) => [`${p.cargo}: ${p.nombre} C.C. ${p.cc}`] as [string]),
  ["", 6],
  ["Hoja 4 - Socios y/o miembros de juntas directivas", 11, true],
  ...e.personas.filter((p) => p.cargo === "Socio").map((p) => [`Socio: ${p.nombre} C.C. ${p.cc}`] as [string]),
]);

const camara = (e: Empresa) => pdf([
  ["CÁMARA DE COMERCIO", 13, true],
  ["CERTIFICADO DE EXISTENCIA Y REPRESENTACIÓN LEGAL", 12, true],
  ["", 6],
  [`Razón social: ${e.razon}`],
  [`Nit: ${e.nit}-${e.dv}`],
  [`Domicilio principal: ${e.municipio}`],
  [`Dirección del domicilio principal: ${e.direccion}`],
  ["", 6],
  ["MATRÍCULA", 11, true],
  [`Fecha de matrícula: ${e.matricula}`],
  ["Último año renovado: 2026"],
  ["Estado de la matrícula: ACTIVA"],
  ["", 6],
  ["CONSTITUCIÓN", 11, true],
  [`Por documento privado del ${e.constitucion}, inscrito en esta Cámara, se constituyó la sociedad.`],
  [`Fecha de constitución: ${e.constitucion}`],
  ["", 6],
  ["ACTIVIDAD ECONÓMICA", 11, true],
  [`Actividad principal código CIIU: ${e.ciiu} - ${e.actividad}`],
  ["", 6],
  ["REPRESENTACIÓN LEGAL", 11, true],
  ...e.personas.filter((p) => p.cargo.startsWith("Representante")).map((p) => [`${p.cargo.toUpperCase()} ${p.nombre} C.C. ${p.cc}`] as [string]),
  ["", 6],
  ...(e.personas.some((p) => p.cargo === "Revisor fiscal") ? [["REVISOR FISCAL", 11, true] as [string, number, boolean],
    ...e.personas.filter((p) => p.cargo === "Revisor fiscal").map((p) => [`Revisor fiscal principal ${p.nombre} C.C. ${p.cc}`] as [string])] : []),
  ["", 6],
  ["SOCIOS", 11, true],
  ...e.personas.filter((p) => p.cargo === "Socio").map((p) => [`${p.nombre} C.C. ${p.cc}`] as [string]),
]);

const dir = process.argv[2] ?? join(import.meta.dirname, "../../docs/muestras");
await mkdir(dir, { recursive: true });
for (const e of EMPRESAS) {
  await writeFile(join(dir, `rut-${e.archivo}.pdf`), await rut(e));
  await writeFile(join(dir, `camara-${e.archivo}.pdf`), await camara(e));
}
console.log(`Anexos de muestra en ${dir}`);
