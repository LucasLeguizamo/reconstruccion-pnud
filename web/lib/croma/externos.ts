// Consultas de Croma de la spec v2 (ADR 0009 §6): DIAN CUFE, antecedentes y OFAC. Solo servidor. Misma caché y tope de
// créditos que la validación de proveedores (consultar()). Sin credencial o si la fuente falla: con CROMA_MOCK=1 responde
// el mock rotulado; sin CROMA_MOCK falla cerrado (no hay validación a medias).
import { cliente, q } from "../ch.ts";
import { contar, sinAntecedentes, type Antecedentes } from "../antecedentes.ts";
import { antecedentesMock, cufeMock } from "./mock.ts";
import { consultar } from "./proveedor.ts";

export const mockActivo = () => process.env.CROMA_MOCK === "1";

async function ctx(emergencia_id: string, motivo: string) {
  const p = await q<{ clave: string; v: number }>(
    `SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = now64(3))
     WHERE clave IN ('croma_cache_ttl_horas', 'croma_creditos_tope_demo')`, { e: emergencia_id });
  const m = Object.fromEntries(p.map((r) => [r.clave, Number(r.v)]));
  if (m.croma_cache_ttl_horas === undefined || m.croma_creditos_tope_demo === undefined) throw new Error("faltan parámetros de Croma (§11)");
  return { emergencia_id, motivo, ttl_horas: m.croma_cache_ttl_horas, tope: m.croma_creditos_tope_demo };
}

export type Cufe = { existe: boolean; simulada: boolean; motivo: string } | { existe: null; simulada: false; motivo: string };

// DIAN: ¿existe el CUFE emitido por ese NIT? existe = null cuando no se pudo saber (y no hay mock): falla cerrado.
export async function validarCufe(emergencia_id: string, cufe: string, nit: string): Promise<Cufe> {
  const r = await consultar<{ found?: boolean }>(cliente(), "dian/electronic-document", { cufe, document_number: nit },
    await ctx(emergencia_id, `CUFE de factura de ${nit}`));
  if (r.ok) return { existe: r.data.found !== false, simulada: false, motivo: r.data.found === false ? "la DIAN no tiene ese CUFE para ese NIT" : "CUFE validado en la DIAN" };
  if (mockActivo()) {
    const m = cufeMock(cufe, nit);
    return { existe: m.found, simulada: true, motivo: `${m.found ? "CUFE válido" : "CUFE inexistente"} (SIMULADO: ${r.motivo})` };
  }
  return { existe: null, simulada: false, motivo: `no se pudo validar el CUFE en la DIAN: ${r.motivo}` };
}

// Antecedentes de una empresa (proveedor o donante) por NIT y nombre. Cada fuente que falle queda en `faltan`
// (decidirAntecedentes lo muestra); con CROMA_MOCK=1 se completa con el mock rotulado.
export async function antecedentesDe(emergencia_id: string, nit: string, nombre: string): Promise<Antecedentes> {
  const c = await ctx(emergencia_id, `antecedentes de ${nit}`);
  const ch = cliente();
  // OFAC no es un endpoint /co/ de Croma (ruta() solo arma esos): hoy se consulta solo en el mock; sin mock queda en
  // `faltan` y la UI lo dice. ponytail: agregar la ruta de OFAC al cliente cuando se fije su costo en costs.json.
  void nombre;
  // La Contraloría (SIBOR) no acepta NIT como tipo de documento: el responsable fiscal se consulta por la persona
  // (representante legal, en personas_pii). Pendiente: sin mock queda en `faltan`.
  const [proc, sanc] = await Promise.all([
    consultar(ch, "procuraduria/disciplinary-records", { document_number: nit, document_type: "NIT" }, c),
    consultar(ch, "secop/sanctions-search", { provider_document: nit }, c),
  ]);
  const f = (endpoint: string, as_of: string) => ({ fuente: "CROMA", endpoint, simulada: false, as_of });
  const a: Antecedentes = {};
  if (proc.ok) a.procuraduria = { ...f("procuraduria/disciplinary-records", proc.as_of), sanciones: sinAntecedentes(proc.data) ? 0 : Math.max(1, contar(proc.data)) };
  if (sanc.ok) a.secop = { ...f("secop/sanctions-search", sanc.as_of), inhabilidades: contar(sanc.data) };
  // El estado del RUT ya lo trae la validación de proveedores (proveedores.estado_rues).
  const rues = await q<{ estado: string }>(`SELECT estado_rues AS estado FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String} LIMIT 1`,
    { e: emergencia_id, n: nit });
  if (rues[0]?.estado) a.rut = { fuente: "CROMA", endpoint: "rues/entity-by-nit", simulada: false, estado: rues[0].estado };
  if (!mockActivo()) return a;
  const m = antecedentesMock(nit);
  return { rut: a.rut ?? m.rut, procuraduria: a.procuraduria ?? m.procuraduria, contraloria: a.contraloria ?? m.contraloria,
    secop: a.secop ?? m.secop, ofac: a.ofac ?? m.ofac, policia_rep_legal: m.policia_rep_legal };
}
