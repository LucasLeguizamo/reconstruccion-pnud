// Lectura incremental de los datos abiertos de compras públicas (datos.gov.co: sin credenciales ni créditos de Croma)
// para la sincronización (PARAMETROS §25). Tres fuentes con el mismo filtro:
//   - SECOP II contratos (jbjy-vk9h) y SECOP I procesos (f789-7hwg): firmados desde la declaratoria y actualizados
//     desde el último corte (menos sync_solape_horas), así un contrato viejo que factura o paga de nuevo vuelve a entrar.
//   - Tienda Virtual del Estado (rgxm-mmea): órdenes de compra desde el último corte.
// Filtro: entidades de la emergencia por NIT, o entidades de los municipios afectados cuando el contrato es de urgencia
// manifiesta o su objeto tiene palabras clave de la emergencia. Una fuente que falla no frena a las demás: queda en el
// resumen de la corrida con su error.
import { createHash } from "node:crypto";

const BASE = "https://www.datos.gov.co/resource";
export const DATASETS = { SECOP_II: "jbjy-vk9h", SECOP_I: "f789-7hwg", TVEC: "rgxm-mmea", DIVIPOLA: "gdxc-w37w" } as const;
export type Fuente = "SECOP_II" | "SECOP_I" | "TVEC";

// Palabras que marcan un contrato de atención de emergencia en el objeto (se suman las del nombre de la emergencia).
export const PALABRAS_EMERGENCIA = ["EMERGENCIA", "DAMNIFICAD", "INUNDACI", "ALBERGUE", "HUMANITARI", "CALAMIDAD", "DESASTRE", "AFECTAD"];
const VACIAS = new Set(["PARA", "CON", "LOS", "LAS", "DEL", "POR", "UNA", "RESPUESTA", "ATENCION", "ATENCIÓN", "ESCENA", "DEMO"]);

export type Filtro = { entidades: string[]; municipios: string[]; palabras: string[]; desde_firma: string; desde_cambio: string };

// Misma forma que contratos_observados (db/schema.sql).
export type FilaContrato = {
  id_contrato: string; proceso_de_compra: string; nit_entidad: string; entidad: string; departamento: string; ciudad: string;
  estado_contrato: string; tipo_de_contrato: string; justificacion: string; unspsc: string; objeto: string;
  fecha_firma: string | null; fecha_fin: string | null; persona_natural: number; proveedor_id: string; proveedor: string;
  valor: number; valor_facturado: number; valor_pagado: number; url: string; fuente: string;
};
export type Lectura = { filas: FilaContrato[]; fuentes: Record<Fuente, { ok: boolean; n: number; error?: string }> };

type Crudo = Record<string, unknown>;
const s = (v: unknown) => (v === undefined || v === null ? "" : typeof v === "object" && "url" in (v as Crudo) ? String((v as Crudo).url) : String(v));
const n = (v: unknown) => Math.round(Number(s(v).replace(/[^\d.-]/g, "")) || 0);
const lit = (x: string) => `'${x.replace(/'/g, "''")}'`;
const lista = (xs: string[]) => xs.map(lit).join(", ");
const iso = (ch: string) => ch.replace(" ", "T").slice(0, 19);
const aCH = (v: unknown) => { const t = s(v); return t ? t.replace("T", " ").slice(0, 23) : null; };
// Persona natural: nunca se guarda la cédula, solo un seudónimo estable (mismo que db/ingesta_secop.sh).
const seudonimo = (doc: string) => `PN-${createHash("sha256").update(doc).digest("hex").slice(0, 16).toUpperCase()}`;

// Palabras clave: las fijas más las del nombre de la emergencia (≥ 5 letras, sin palabras vacías).
export function palabrasClave(nombre: string): string[] {
  const propias = nombre.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^A-Z]+/).filter((w) => w.length >= 5 && !VACIAS.has(w));
  return [...new Set([...PALABRAS_EMERGENCIA, ...propias])];
}

// Cláusula SoQL: entidad de la emergencia (por NIT o por municipio afectado) Y contrato de la emergencia (urgencia
// manifiesta, palabra clave o nombre de un municipio afectado en el objeto).
export function clausula(f: Filtro, campos: { nit: string; municipio: string; objeto: string; urgencia?: string }): string {
  const quien: string[] = [];
  if (f.entidades.length) quien.push(`${campos.nit} in (${lista(f.entidades)})`);
  if (f.municipios.length) quien.push(`upper(${campos.municipio}) in (${lista(f.municipios.map((m) => m.toUpperCase()))})`);
  if (!quien.length) return "false";
  const tema = [...(campos.urgencia ? [campos.urgencia] : []),
    ...[...f.palabras, ...f.municipios.map((m) => m.toUpperCase())].map((p) => `upper(${campos.objeto}) like ${lit(`%${p}%`)}`)];
  return `(${quien.join(" OR ")}) AND (${tema.join(" OR ")})`;
}

async function soql(ds: string, params: Record<string, string>, memo?: Map<string, Promise<Crudo[]>>): Promise<Crudo[]> {
  const url = `${BASE}/${ds}.json?${new URLSearchParams(params).toString()}`;
  const hit = memo?.get(url);
  if (hit) return hit;
  const p = fetch(url, { signal: AbortSignal.timeout(60_000), headers: { accept: "application/json" } }).then(async (r) => {
    if (!r.ok) throw new Error(`${ds} respondió ${r.status}`);
    return (await r.json()) as Crudo[];
  });
  memo?.set(url, p);
  return p;
}

const LIMITE = "5000";

function secop2(x: Crudo): FilaContrato {
  const pn = s(x.tipodocproveedor) !== "NIT";
  return { id_contrato: s(x.id_contrato), proceso_de_compra: s(x.proceso_de_compra), nit_entidad: s(x.nit_entidad), entidad: s(x.nombre_entidad),
    departamento: s(x.departamento), ciudad: s(x.ciudad), estado_contrato: s(x.estado_contrato), tipo_de_contrato: s(x.tipo_de_contrato),
    justificacion: s(x.justificacion_modalidad_de), unspsc: s(x.codigo_de_categoria_principal).replace(/^V1\./, ""), objeto: s(x.objeto_del_contrato),
    fecha_firma: aCH(x.fecha_de_firma), fecha_fin: aCH(x.fecha_de_fin_del_contrato), persona_natural: pn ? 1 : 0,
    proveedor_id: pn ? seudonimo(s(x.documento_proveedor)) : s(x.documento_proveedor), proveedor: pn ? "Persona natural" : s(x.proveedor_adjudicado),
    valor: n(x.valor_del_contrato), valor_facturado: n(x.valor_facturado), valor_pagado: n(x.valor_pagado), url: s(x.urlproceso), fuente: "SECOP_II_DATOS_ABIERTOS" };
}

function secop1(x: Crudo): FilaContrato {
  const pn = !/NIT/i.test(s(x.tipo_identifi_del_contratista));
  const doc = s(x.identificacion_del_contratista);
  return { id_contrato: `SECOP1-${s(x.uid)}`, proceso_de_compra: s(x.numero_de_proceso), nit_entidad: s(x.nit_de_la_entidad), entidad: s(x.nombre_entidad),
    departamento: s(x.departamento_entidad), ciudad: s(x.municipio_entidad), estado_contrato: s(x.estado_del_proceso), tipo_de_contrato: s(x.tipo_de_contrato),
    justificacion: s(x.causal_de_otras_formas_de), unspsc: s(x.id_clase), objeto: s(x.detalle_del_objeto_a_contratar),
    fecha_firma: aCH(x.fecha_de_firma_del_contrato), fecha_fin: aCH(x.fecha_fin_ejec_contrato), persona_natural: pn ? 1 : 0,
    proveedor_id: pn ? seudonimo(doc) : doc, proveedor: pn ? "Persona natural" : s(x.nom_razon_social_contratista),
    valor: n(x.valor_contrato_con_adiciones) || n(x.cuantia_contrato), valor_facturado: 0, valor_pagado: 0, url: s(x.ruta_proceso_en_secop_i), fuente: "SECOP_I_DATOS_ABIERTOS" };
}

function tvec(x: Crudo): FilaContrato {
  const id = s(x.identificador_de_la_orden);
  return { id_contrato: `TVEC-${id}`, proceso_de_compra: s(x.solicitud), nit_entidad: s(x.nit_entidad), entidad: s(x.entidad), departamento: s(x.departamento),
    ciudad: s(x.ciudad), estado_contrato: s(x.estado), tipo_de_contrato: "Orden de compra", justificacion: s(x.agregacion), unspsc: "",
    objeto: `${s(x.agregacion)}: ${s(x.items)}`.slice(0, 2000), fecha_firma: aCH(x.fecha), fecha_fin: aCH(x.fecha_vence), persona_natural: 0,
    proveedor_id: s(x.nit_proveedor), proveedor: s(x.proveedor), valor: n(x.total), valor_facturado: 0, valor_pagado: 0,
    url: `https://www.colombiacompra.gov.co/tienda-virtual-del-estado-colombiano/ordenes-compra/${id}`, fuente: "TVEC_DATOS_ABIERTOS" };
}

export async function leerFuentes(f: Filtro, memo?: Map<string, Promise<Crudo[]>>): Promise<Lectura> {
  const firma = iso(f.desde_firma), cambio = iso(f.desde_cambio), desdeTvec = firma > cambio ? firma : cambio;
  const tareas: [Fuente, () => Promise<FilaContrato[]>][] = [
    ["SECOP_II", async () => (await soql(DATASETS.SECOP_II, { $limit: LIMITE, $order: "fecha_de_firma DESC",
      $where: `fecha_de_firma >= ${lit(firma)} AND ultima_actualizacion >= ${lit(cambio)} AND ${clausula(f,
        { nit: "nit_entidad", municipio: "ciudad", objeto: "objeto_del_contrato", urgencia: "justificacion_modalidad_de = 'Urgencia manifiesta'" })}` }, memo)).map(secop2)],
    ["SECOP_I", async () => (await soql(DATASETS.SECOP_I, { $limit: LIMITE, $order: "fecha_de_firma_del_contrato DESC",
      $where: `fecha_de_firma_del_contrato >= ${lit(firma)} AND ultima_actualizacion >= ${lit(cambio)} AND ${clausula(f,
        { nit: "nit_de_la_entidad", municipio: "municipio_entidad", objeto: "detalle_del_objeto_a_contratar", urgencia: "upper(causal_de_otras_formas_de) like '%URGENCIA%'" })}` }, memo)).map(secop1)],
    ["TVEC", async () => (await soql(DATASETS.TVEC, { $limit: LIMITE, $order: "fecha DESC",
      $where: `fecha >= ${lit(desdeTvec)} AND ${clausula(f, { nit: "nit_entidad", municipio: "ciudad", objeto: "items" })}` }, memo)).map(tvec)],
  ];
  const res = await Promise.allSettled(tareas.map(([, t]) => t()));
  const fuentes = {} as Lectura["fuentes"];
  const filas: FilaContrato[] = [];
  res.forEach((r, i) => {
    const fuente = tareas[i][0];
    if (r.status === "fulfilled") {
      const validas = r.value.filter((x) => x.id_contrato && x.nit_entidad);
      filas.push(...validas);
      fuentes[fuente] = { ok: true, n: validas.length };
    } else fuentes[fuente] = { ok: false, n: 0, error: r.reason instanceof Error ? r.reason.message : String(r.reason) };
  });
  return { filas, fuentes };
}

// Nombres DIVIPOLA de los municipios (código DANE de 5 dígitos). Se guardan en memoria del proceso.
const nombres = new Map<string, string>();
// Centro del municipio (DIVIPOLA trae latitud y longitud con coma decimal). null si no se pudo leer.
const centros = new Map<string, { lat: number; lon: number; nombre: string } | null>();
export async function centroMunicipio(codigo: string): Promise<{ lat: number; lon: number; nombre: string } | null> {
  if (!/^\d{5}$/.test(codigo)) return null;
  if (centros.has(codigo)) return centros.get(codigo)!;
  try {
    const [x] = await soql(DATASETS.DIVIPOLA, { $select: "nom_mpio, latitud, longitud", $where: `cod_mpio = '${codigo}'` });
    const n = (v: unknown) => Number(s(v).replace(",", "."));
    const c = x && Number.isFinite(n(x.latitud)) && Number.isFinite(n(x.longitud)) ? { lat: n(x.latitud), lon: n(x.longitud), nombre: s(x.nom_mpio) } : null;
    centros.set(codigo, c);
    return c;
  } catch { return null; }
}

// Código DANE del municipio a partir del departamento (código de 2 dígitos) y el nombre que escribe SECOP («Cali»,
// «Santa Rosa De Cabal»). Compara sin tildes ni mayúsculas; si no hay nombre exacto, acepta una única coincidencia
// por palabras al final («cali» → «santiago de cali»). "" si no se encuentra o DIVIPOLA no responde.
const sinTildes = (x: string) => x.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const porDepto = new Map<string, Promise<Map<string, string>>>();
export async function codigoMunicipio(dpto: string, ciudad: string): Promise<string> {
  const c = sinTildes(ciudad);
  if (!/^\d{2}$/.test(dpto) || !c) return "";
  if (!porDepto.has(dpto)) porDepto.set(dpto, soql(DATASETS.DIVIPOLA, { $select: "cod_mpio, nom_mpio", $where: `cod_dpto = '${dpto}'`, $limit: "2000" })
    .then((r) => new Map(r.map((x) => [sinTildes(s(x.nom_mpio)), s(x.cod_mpio)])))
    .catch(() => { porDepto.delete(dpto); return new Map<string, string>(); }));
  const m = await porDepto.get(dpto)!;
  const exacto = m.get(c);
  if (exacto) return exacto;
  const parecidos = [...m].filter(([n]) => n.endsWith(` ${c}`));
  return parecidos.length === 1 ? parecidos[0][1] : "";
}

export async function municipios(codigos: string[]): Promise<string[]> {
  const faltan = [...new Set(codigos.filter((c) => /^\d{5}$/.test(c) && !nombres.has(c)))];
  if (faltan.length) {
    try {
      const r = await soql(DATASETS.DIVIPOLA, { $select: "cod_mpio, nom_mpio", $where: `cod_mpio in (${lista(faltan)})` });
      for (const x of r) nombres.set(s(x.cod_mpio), s(x.nom_mpio));
    } catch { /* sin DIVIPOLA el filtro queda solo por NIT de entidad */ }
  }
  return [...new Set(codigos.map((c) => nombres.get(c)).filter((x): x is string => !!x))];
}
