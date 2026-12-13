// Reputación de los contratistas de la crisis (PARAMETROS §21, ADR 0023). Funciones puras sobre respuestas de Croma ya
// leídas: sin red ni ClickHouse. Las usa web/scripts/auditoria.ts (subcomando `reputacion`) y las prueba test/croma.test.ts.
//
// Reglas que alimentan (no hay reglas paralelas):
//   S8 → A11  antecedentes en firme: sanciones SECOP del NIT y de la cédula del representante legal (secop/sanctions-search),
//             responsable fiscal (contraloria/fiscal-records) y sanción disciplinaria (procuraduria/disciplinary-records),
//             las dos últimas solo aceptan cédula: se consultan sobre la del representante legal que trae RUES.
//   S5 → A16  vínculo compartido entre contratistas de la crisis: representante legal, socio con participación ≥
//             aud_socio_participacion_min (Supersociedades), mismo teléfono o mismo domicilio.
//
// Ley 1581: los documentos de personas, teléfonos y direcciones solo se comparan por hash (sha256) y nunca salen en el
// detalle; el texto dice «comparte representante legal con NIT …», no quién es.
import { createHash } from "node:crypto";
import type { Perfil, Rues } from "./senales.ts";

export const SANCIONES = "secop/sanctions-search";
export const CONTRALORIA = "contraloria/fiscal-records";
export const PROCURADURIA = "procuraduria/disciplinary-records";
export const INSOLVENCIA = "supersociedades/insolvency-processes-search";
export const PROPIEDAD = "supersociedades/filing-ownership";
export const ESTADOS = "supersociedades/filing-statements"; // último estado financiero reportado (dataset, 1 cr.)
export const EMPRESA = "supersociedades/company"; // ficha de la sociedad (dataset, 1 cr.)

export type RuesContacto = Rues & {
  entity?: (NonNullable<Rues["entity"]> & {
    commercial_address?: string | null; commercial_municipality?: string | null; commercial_phones?: (string | null)[] | null;
    fiscal_address?: string | null; fiscal_municipality?: string | null; fiscal_phones?: (string | null)[] | null;
  }) | null;
};
export type PerfilContacto = Perfil & { supplier?: (NonNullable<Perfil["supplier"]> & { city?: string | null }) | null };
export type Propiedad = {
  found?: boolean;
  filing?: {
    shareholders?: { document_type?: string | null; document_number?: string | null; participation_pct?: number | null }[] | null;
    officers?: { role?: string | null; document_type?: string | null; document_number?: string | null }[] | null;
  } | null;
};
export type Sancion = { entity?: string | null; resolution_number?: string | null; final_date?: string | null; published_date?: string | null; value?: number | null };
export type Sanciones = { total?: number; results?: Sancion[] };
export type Fiscal = { found?: boolean; is_fiscal_responsible?: boolean; records?: { ruling_number?: string | null; ruling_date?: string | null; amount?: number | null }[] };
export type Disciplinario = { found?: boolean; has_records?: boolean; records?: { category?: string | null; siri?: string | null }[] };

export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const soloDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");
const esCedula = (tipo: unknown) => /^(cc|c\.c\.|cedula|cédula)/i.test(String(tipo ?? "").trim());
// RUES a veces trae el representante sin tipo de documento: cuenta como cédula si no tiene forma de NIT (9 dígitos que empiezan por 8 o 9).
const cedulaSinTipo = (tipo: unknown, doc: unknown) => String(tipo ?? "").trim() === "" && !/^[89]\d{8}$/.test(soloDigitos(doc));
// NIT como lo acepta Croma: sin puntos, guion ni espacios (SECOP publica a veces «800215370-6» o «800.215.370»).
export const nitConsulta = (nit: string) => nit.replace(/[.\- ]/g, "");
// NIT de 10 dígitos que termina en el DV (así lo publica SECOP) → 9 dígitos, como lo piden RUES y Supersociedades.
export const sinDv = (nit: string) => { const n = nitConsulta(nit); return /^[89]\d{9}$/.test(n) ? n.slice(0, 9) : n; };
export const esAsociativa = (razon: string) => /^(UNION|UNIÓN|UT |U\.T|CONSORCIO)/i.test(razon.trim());

// Cédula del representante legal principal: RUES (related_parties) primero, luego Supersociedades (officers) y por último
// SECOP (supplier.legal_rep_document, que a veces trae el NIT de la empresa: se descarta si coincide con el NIT).
export function cedulaRepresentante(nit: string, rues: Rues | null, prop: Propiedad | null, perfil: Perfil | null): string | null {
  const rep = (rues?.found ? rues.related_parties ?? [] : []).filter((r) => /representante/i.test(r.role ?? "") && (esCedula(r.document_type) || cedulaSinTipo(r.document_type, r.document_number)));
  const principal = rep.find((r) => /principal/i.test(r.role ?? "")) ?? rep[0];
  const ofi = (prop?.filing?.officers ?? []).find((o) => o.role === "legal_representative" && esCedula(o.document_type));
  const sup = perfil?.supplier;
  const candidatos = [principal?.document_number, ofi?.document_number, esCedula(sup?.legal_rep_document_type) ? sup?.legal_rep_document : null];
  for (const c of candidatos) {
    const d = soloDigitos(c);
    if (d.length >= 5 && d !== nit && d !== sinDv(nit)) return d;
  }
  return null;
}

export type Claves = { nit: string; rep: string[]; socio: string[]; tel: string[]; dir: string[] };
// Dirección comparable: sin tildes, sin «No»/«#» y solo letras y dígitos, con la ciudad delante. Los marcadores de SECOP
// («No Provisto», «No Definido», «N/A») y las direcciones sin número no cuentan: no identifican un domicilio.
const PLACEHOLDER = /^(NO ?PROVISTO|NO ?DEFINIDO|NO ?APLICA|N\/?A|SIN ?DIRECCION|NINGUNA?|NULL)?$/;
const limpio = (x: unknown) => String(x ?? "").toUpperCase().normalize("NFD").replace(/\p{Mn}/gu, "").trim();
const normDir = (dir: unknown, ciudad: unknown) => {
  const crudo = limpio(dir);
  if (PLACEHOLDER.test(crudo) || !/\d/.test(crudo)) return "";
  const d = crudo.replace(/\b(NO|NUMERO|NRO|N)\b/g, " ").replace(/[^A-Z0-9]/g, "");
  const c = PLACEHOLDER.test(limpio(ciudad)) ? "" : limpio(ciudad).replace(/[^A-Z]/g, "");
  return d.length >= 8 ? `${c}|${d}` : "";
};
// Teléfono comparable: últimos 10 dígitos; menos de 7 o un solo dígito repetido (0000000) no cuenta.
const normTel = (t: unknown) => { const d = soloDigitos(t); return d.length >= 7 && !/^(\d)\1+$/.test(d) ? d.slice(-10) : ""; };
const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

// Claves de vínculo de un contratista, todas hasheadas. Representantes: cualquier rol «Representante» de RUES (principal o
// suplente) y el de Supersociedades; el revisor fiscal no cuenta (las firmas de revisoría se comparten por oficio).
// Socios: accionistas con participación ≥ socioMin (fracción); si el socio es una empresa, su NIT también se compara con
// los NIT de los otros contratistas («es socio de»).
export function clavesVinculo(nit: string, rues: RuesContacto | null, prop: Propiedad | null, perfil: PerfilContacto | null, socioMin: number): Claves {
  const e = rues?.found ? rues.entity ?? null : null;
  const rep = [
    ...(rues?.found ? rues.related_parties ?? [] : []).filter((r) => /representante/i.test(r.role ?? "")).map((r) => soloDigitos(r.document_number)),
    ...(prop?.filing?.officers ?? []).filter((o) => o.role === "legal_representative").map((o) => soloDigitos(o.document_number)),
  ].filter((d) => d.length >= 5 && d !== nit && d !== sinDv(nit));
  const socio = (prop?.filing?.shareholders ?? []).filter((s) => Number(s.participation_pct ?? 0) >= 100 * socioMin)
    .map((s) => sinDv(soloDigitos(s.document_number))).filter((d) => d.length >= 5 && d !== sinDv(nit));
  const sup = perfil?.supplier;
  const tel = [sup?.phone, ...(e?.commercial_phones ?? []), ...(e?.fiscal_phones ?? [])].map(normTel);
  const dir = [normDir(sup?.address, sup?.city), normDir(e?.commercial_address, e?.commercial_municipality), normDir(e?.fiscal_address, e?.fiscal_municipality)];
  return { nit: sinDv(nit), rep: uniq(rep).map(hash), socio: uniq(socio).map(hash), tel: uniq(tel).map(hash), dir: uniq(dir).map(hash) };
}

export type Vinculo = { nit: string; tipos: ("representante legal" | "socio" | "teléfono" | "domicilio")[] };
// Vínculos de cada contratista con los demás. Uniones temporales y consorcios no entran: comparten por definición
// representante, socio y domicilio con sus integrantes (Ley 80 art. 7). `todos` = [nit, claves, asociativa].
export function vinculos(todos: { nit: string; claves: Claves; asociativa: boolean }[]): Map<string, Vinculo[]> {
  const out = new Map<string, Vinculo[]>();
  const comun = (a: string[], b: string[]) => a.some((x) => b.includes(x));
  for (const a of todos) {
    if (a.asociativa) continue;
    const vs: Vinculo[] = [];
    for (const b of todos) {
      if (b === a || b.asociativa || b.claves.nit === a.claves.nit) continue;
      const tipos: Vinculo["tipos"] = [];
      if (comun(a.claves.rep, b.claves.rep)) tipos.push("representante legal");
      if (comun(a.claves.socio, b.claves.socio) || a.claves.socio.includes(hash(b.claves.nit)) || b.claves.socio.includes(hash(a.claves.nit))) tipos.push("socio");
      if (comun(a.claves.tel, b.claves.tel)) tipos.push("teléfono");
      if (comun(a.claves.dir, b.claves.dir)) tipos.push("domicilio");
      if (tipos.length) vs.push({ nit: b.nit, tipos });
    }
    out.set(a.nit, vs);
  }
  return out;
}

// Texto de S5 para un contratista con vínculos: NIT y tipo, nunca la persona ni el dato compartido.
export function detalleVinculos(vs: Vinculo[]): string {
  return vs.map((v) => `${v.nit} (${v.tipos.join(", ")})`).join("; ");
}

export type Antecedente = { fuente: "SECOP" | "SECOP_REPRESENTANTE" | "CONTRALORIA" | "PROCURADURIA"; endpoint: string; texto: string };
const miles = (n: number) => n.toLocaleString("es-CO");
const sancionTxt = (s: Sancion) => `${s.entity ?? "entidad sin nombre"} resolución ${s.resolution_number ?? "s/n"}${s.final_date ? ` en firme ${s.final_date}` : s.published_date ? ` publicada ${s.published_date}` : ""}${s.value ? ` por $${miles(Math.round(s.value))}` : ""}`;

// Antecedentes en firme que encontró la consulta. [] = ninguno. Una respuesta null = no consultada (lo dice `consultadas`).
export function antecedentes(a: { sanNit: Sanciones | null; sanRep: Sanciones | null; fiscal: Fiscal | null; disc: Disciplinario | null }): Antecedente[] {
  const out: Antecedente[] = [];
  const nNit = Number(a.sanNit?.total ?? a.sanNit?.results?.length ?? 0);
  if (nNit > 0) out.push({ fuente: "SECOP", endpoint: SANCIONES, texto: `${miles(nNit)} multas o sanciones en SECOP al NIT, p. ej. ${sancionTxt(a.sanNit!.results?.[0] ?? {})}` });
  const nRep = Number(a.sanRep?.total ?? a.sanRep?.results?.length ?? 0);
  if (nRep > 0) out.push({ fuente: "SECOP_REPRESENTANTE", endpoint: SANCIONES, texto: `${miles(nRep)} multas o sanciones en SECOP a la cédula del representante legal, p. ej. ${sancionTxt(a.sanRep!.results?.[0] ?? {})}` });
  if (a.fiscal?.is_fiscal_responsible) {
    const r = a.fiscal.records?.[0];
    out.push({ fuente: "CONTRALORIA", endpoint: CONTRALORIA, texto: `el representante legal figura como responsable fiscal en el SIBOR de la Contraloría (${miles(a.fiscal.records?.length ?? 1)} fallos${r?.ruling_number ? `, p. ej. fallo ${r.ruling_number}${r.ruling_date ? ` del ${r.ruling_date}` : ""}${r.amount ? ` por $${miles(Math.round(r.amount))}` : ""}` : ""})` });
  }
  if (a.disc?.has_records) {
    const cats = uniq((a.disc.records ?? []).map((r) => String(r.category ?? "").trim())).slice(0, 3);
    out.push({ fuente: "PROCURADURIA", endpoint: PROCURADURIA, texto: `el representante legal registra antecedentes disciplinarios en el SIRI de la Procuraduría (${miles(a.disc.records?.length ?? 1)} registros${cats.length ? `: ${cats.join("; ")}` : ""})` });
  }
  return out;
}

// Qué se consultó, para que el «no dispara» diga el alcance (y lo no consultado no pase por limpio).
export function alcance(a: { sanNit: unknown; sanRep: unknown; fiscal: unknown; disc: unknown; cedula: boolean }): string {
  const si = [a.sanNit && "sanciones SECOP del NIT", a.sanRep && "sanciones SECOP del representante", a.fiscal && "Contraloría", a.disc && "Procuraduría"].filter(Boolean);
  const no = [!a.sanNit && "sanciones SECOP del NIT", a.cedula && !a.sanRep && "sanciones SECOP del representante", a.cedula && !a.fiscal && "Contraloría", a.cedula && !a.disc && "Procuraduría"].filter(Boolean);
  return `consultado: ${si.join(", ") || "nada"}${no.length ? `; no consultado (presupuesto): ${no.join(", ")}` : ""}${a.cedula ? "" : "; sin cédula del representante legal en RUES ni Supersociedades: Contraloría y Procuraduría no aplican"}`;
}

// Antecedentes en firme de una persona natural contratista (A32, ADR 0031), consultados por su propio documento. Mismos
// criterios que antecedentes(); el texto dice «el contratista» y nunca el documento ni el nombre (Ley 1581). Las sanciones
// SECOP nombran a la entidad que sancionó y la resolución: son datos de la entidad, no de la persona.
export function antecedentesContratista(a: { san: Sanciones | null; fiscal: Fiscal | null; disc: Disciplinario | null }): Antecedente[] {
  const out: Antecedente[] = [];
  const n = Number(a.san?.total ?? a.san?.results?.length ?? 0);
  if (n > 0) out.push({ fuente: "SECOP", endpoint: SANCIONES, texto: `${miles(n)} multas o sanciones en SECOP a su documento, p. ej. ${sancionTxt(a.san!.results?.[0] ?? {})}` });
  if (a.fiscal?.is_fiscal_responsible) {
    const r = a.fiscal.records?.[0];
    out.push({ fuente: "CONTRALORIA", endpoint: CONTRALORIA, texto: `figura como responsable fiscal en el SIBOR de la Contraloría (${miles(a.fiscal.records?.length ?? 1)} fallos${r?.ruling_number ? `, p. ej. fallo ${r.ruling_number}${r.ruling_date ? ` del ${r.ruling_date}` : ""}${r.amount ? ` por $${miles(Math.round(r.amount))}` : ""}` : ""})` });
  }
  if (a.disc?.has_records) {
    const cats = uniq((a.disc.records ?? []).map((r) => String(r.category ?? "").trim())).slice(0, 3);
    out.push({ fuente: "PROCURADURIA", endpoint: PROCURADURIA, texto: `registra antecedentes disciplinarios en el SIRI de la Procuraduría (${miles(a.disc.records?.length ?? 1)} registros${cats.length ? `: ${cats.join("; ")}` : ""})` });
  }
  return out;
}

// Texto de pn_antecedentes: lo encontrado y lo consultado, sin documento ni nombre.
export function detalleContratista(ant: Antecedente[], a: { san: unknown; fiscal: unknown; disc: unknown }): string {
  const si = [a.san && "sanciones SECOP", a.fiscal && "Contraloría", a.disc && "Procuraduría"].filter(Boolean);
  const no = [!a.san && "sanciones SECOP", !a.fiscal && "Contraloría", !a.disc && "Procuraduría"].filter(Boolean);
  const alc = `consultado por su documento: ${si.join(", ") || "nada"}${no.length ? `; no consultado: ${no.join(", ")}` : ""}`;
  return ant.length ? `${ant.map((x) => x.texto).join("; ")} (${alc})` : `sin antecedentes en firme (${alc})`;
}
