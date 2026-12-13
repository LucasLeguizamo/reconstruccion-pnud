// Ronda de demostración del vigía (node scripts/vigia.ts --demo). TODO es sintético: la emergencia «sismo-demo», sus
// hechos, los contratos de SECOP (entidades «de ejemplo») y los textos, que hacen las veces de Claude.
// Lo que sí es real: planear() y ronda() del vigía, y generar() con su verificación, sus hooks y la plantilla de papel.
// Salida: public/pildoras/vigia-demo/<id>.html por píldora y un index.html con el informe y el «feed» de la ronda.
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { generar, type Fuente } from "../lib/pildoras/generar.ts";
import { informeTexto, ronda, type Candidatos } from "../lib/pildoras/vigia.ts";
import type { EntradaClaude, EventoPublico } from "../lib/pildoras/hechos.ts";
import type { AlertaSecop } from "../lib/pildoras/secop.ts";
import type { TextoClaude } from "../lib/pildoras/verificar.ts";
import type { Fila } from "../lib/pildoras/almacen.ts";

const E = "sismo-demo";
const EVENTOS: EventoPublico[] = [
  { id: "ev-101", ts: "2026-12-12 15:10:00.000", tipo: "RECHAZO", rubro: "AGUA", monto: 30_000_000, regla: "CUPO", tipo_intentado: "ASIGNACION" },
  { id: "ev-102", ts: "2026-12-12 16:02:00.000", tipo: "RECHAZO", rubro: "SAL", monto: 18_500_000, regla: "D1", tipo_intentado: "FACTURA" },
  { id: "ev-103", ts: "2026-12-12 16:40:00.000", tipo: "ADICION", rubro: "GLOBAL", monto: 400_000_000, regla: "", tipo_intentado: "" },
  { id: "ev-104", ts: "2026-12-12 16:41:00.000", tipo: "DESBLOQUEO", rubro: "ALB", monto: 0, regla: "ADICION", tipo_intentado: "" },
];

const contrato = (k: Partial<AlertaSecop["contrato"]>): AlertaSecop["contrato"] => ({
  id_contrato: "", entidad: "", departamento: "", ciudad: "", fecha_firma: "", valor: 0, valor_facturado: 0, valor_pagado: 0,
  rubro: "OTRO", objeto: "", url: "", persona_natural: false, proveedor: "Proveedor de Ejemplo SAS", ...k,
});
const SENALES: AlertaSecop[] = [
  { alerta_id: "C5:CO1.PCCNTR.501", regla: "C5", valor: 46_000_000, umbral: 0, abierta_ts: "2026-12-12 06:00:00.000",
    contrato: contrato({ id_contrato: "CO1.PCCNTR.501", entidad: "E.S.E. HOSPITAL DE EJEMPLO (SINTÉTICO)", departamento: "Nariño",
      ciudad: "SAN ANDRES DE TUMACO", fecha_firma: "2026-10-03 14:00:00.000", valor: 210_000_000, valor_facturado: 256_000_000,
      valor_pagado: 230_000_000, rubro: "SAL", objeto: "SUMINISTRO DE MEDICAMENTOS E INSUMOS PARA LA ATENCION DE LA EMERGENCIA INVERNAL" }) },
  { alerta_id: "C4:CO1.PCCNTR.000", regla: "C4", valor: 7.34, umbral: 5, abierta_ts: "2026-12-12 06:00:00.000",
    contrato: contrato({ id_contrato: "CO1.PCCNTR.000", entidad: "MUNICIPIO DE EJEMPLO (SINTÉTICO)", departamento: "Putumayo", ciudad: "MOCOA",
      fecha_firma: "2026-11-28 15:00:00.000", valor: 1_250_000_000, rubro: "ALB",
      objeto: "SUMINISTRO DE CARPAS Y KITS DE ALBERGUE TEMPORAL PARA FAMILIAS DAMNIFICADAS" }) },
  { alerta_id: "C1:CO1.PCCNTR.777", regla: "C1", valor: 4, umbral: 3, abierta_ts: "2026-12-12 06:00:00.000",
    contrato: contrato({ id_contrato: "CO1.PCCNTR.777", entidad: "GOBERNACIÓN DE EJEMPLO (SINTÉTICA)", departamento: "Chocó", ciudad: "QUIBDO",
      fecha_firma: "2026-12-01 10:00:00.000", valor: 48_000_000, rubro: "ALI", objeto: "SUMINISTRO DE MERCADOS PARA FAMILIAS DAMNIFICADAS" }) },
];

// Hace las veces de Claude: un texto fijo por tipo de hecho. El de la ADICION trae «dos» a propósito, para mostrar que
// el verificador lo detiene igual que detendría a Claude.
const TEXTOS: Record<string, TextoClaude> = {
  "RECHAZO|Cupo del rubro": {
    hooks: ["{CIFRA} iban a salir de una plata que ya no existía", "¿Quién frena una compra cuando ya no hay con qué pagarla?"],
    titular: "Intentaron gastar plata que el agua ya no tenía",
    regla_en_claro: "Ningún rubro puede gastar más de lo que tiene asignado.",
    frase: "El dinero no salió: el sistema lo frenó antes del pago, no después." },
  "ADICION|": {
    hooks: ["{CIFRA} nuevos para la emergencia, con soporte"],
    titular: "Llegaron dos donaciones verificadas",
    regla_en_claro: "Solo cuenta el dinero que llega con soporte verificable.",
    frase: "Todos los topes se recalcularon solos y el movimiento queda a la vista de todos." },
  "DESBLOQUEO|": {
    hooks: ["{CIFRA} para que el albergue vuelva a comprar", "El albergue estaba bloqueado. Ya no"],
    titular: "El albergue vuelve a tener con qué comprar",
    regla_en_claro: "Cuando entra dinero verificado, los rubros se reabren.",
    frase: "Las compras para alojar a las familias pueden seguir, con los mismos controles." },
  "SECOP|Ejecución por encima de lo contratado": {
    hooks: ["{CIFRA} facturados por encima de lo que decía el contrato", "¿Se puede cobrar más de lo que dice un contrato?"],
    titular: "En Tumaco se facturó más de lo contratado",
    regla_en_claro: "Nadie debería facturar ni cobrar más de lo que dice su contrato.",
    frase: "Puede ser una adición sin publicar o un error de registro: por eso vale la pena mirar el expediente." },
  "SECOP|Monto fuera de lo común": {
    hooks: ["{CIFRA} en carpas para Mocoa, en un solo contrato", "¿Por qué este contrato de carpas es tan grande?"],
    titular: "Un contrato de carpas en Mocoa llama la atención",
    regla_en_claro: "Un contrato mucho más grande que los de su tipo se revisa.",
    frase: "Es mucho más grande que los demás de su categoría. Está en SECOP para que cualquiera lo mire." },
};
const clave = (x: EntradaClaude) => `${x.tipo_hecho}|${x.tipo_hecho === "ADICION" || x.tipo_hecho === "DESBLOQUEO" ? "" : x.nombre_regla}`;

export async function demo() {
  const dir = resolve(import.meta.dirname, "../public/pildoras/vigia-demo");
  await mkdir(dir, { recursive: true });
  const filas: Fila[] = [];
  let n = 0;
  const fuente: Fuente = {
    evento: async (_e, id) => EVENTOS.find((x) => x.id === id),
    rechazosConRegla: async () => 1,
    disponibleDespues: async () => 85_000_000,
    dia: async () => ({ asignado: 640_000_000, asignaciones: 12, detenidos: [{ regla: "CUPO", n: 4 }, { regla: "D1", n: 2 }] }),
    proveedores: async () => [{ nit: "900100003", razon_social: "Importadora Rapida SAS (sintetica)" }],
    existente: async () => undefined,
    secop: async (id) => SENALES.find((s) => s.alerta_id === id),
    panorama: async (hasta, dias) => ({ hasta, dias, contratos: 300, total: 200e9, entidades: 50, departamentos: 18,
      por_rubro: [{ rubro: "OTRO", valor: 110e9, n: 80 }, { rubro: "SAL", valor: 50e9, n: 120 }] }),
  };
  const deps = {
    fuente,
    redactor: { modelo: "textos fijos (demo)", redactar: async (x: EntradaClaude) => {
      const t = TEXTOS[clave(x)];
      if (!t) throw new Error(`la demo no tiene texto para ${clave(x)}`);
      return t;
    } },
    nuevoId: () => `demo-${++n}`,
    insertar: async (f: Fila) => { filas.push(f); },
    renderizar: async (html: string, id: string) => { await writeFile(resolve(dir, `${id}.html`), html); return `/pildoras/vigia-demo/${id}.html`; },
  };

  // Lo que leería candidatosVigia() de ClickHouse, con historial: ev-100 ya tiene píldora y ev-102 fue rechazado
  // dos veces por el verificador, así que el vigía no los toca.
  const candidatos: Candidatos = {
    eventos: [
      { emergencia_id: E, evento_id: "ev-100", tipo: "RECHAZO", ts: "2026-12-12 14:00:00.000", previas: { fallidas: 0, otras: 1 } },
      ...EVENTOS.map((ev) => ({ emergencia_id: E, evento_id: ev.id, tipo: ev.tipo, ts: ev.ts,
        previas: ev.id === "ev-102" ? { fallidas: 2, otras: 0 } : undefined })),
    ],
    senales: SENALES.map((s) => ({ alerta_id: s.alerta_id, regla: s.regla, valor: s.valor })),
    resumenes: [{ emergencia_id: E, fecha: "2026-12-11" }],
    panorama: { fecha: "2026-12-12" },
  };
  const inf = await ronda(async () => candidatos, (p) => generar(p, deps));
  const texto = informeTexto(inf, "12/12/26 20:15 (demo)");
  console.log(texto);

  const hechas = inf.resultados.filter((x) => x.r.ok);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const tarjetas = hechas.map(({ que, r }) => {
    const id = r.ok ? r.id : "";
    const f = filas.find((x) => x.id === id && x.estado === "BORRADOR");
    const datos = f ? JSON.parse(f.datos) : {};
    return `<figure><div class="tel"><iframe src="${id}.html?t=2.6" loading="lazy" title="${esc(que)}"></iframe></div>
      <figcaption><b>${esc(que)}</b><span class="estado">BORRADOR · espera aprobación</span>
      <span>Hook ${Number(datos.hook_elegido) + 1} de ${datos.hooks?.length ?? 0}: «${esc(datos.hook ?? f?.titular ?? "")}»</span>
      <a href="${id}.html?play" target="_blank">Ver animado ▸</a></figcaption></figure>`;
  }).join("\n");
  await writeFile(resolve(dir, "index.html"), `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Vigía · ronda de demostración</title>
<style>
  body { margin: 0; font: 15px/1.45 system-ui, sans-serif; background: #ece6d8; color: #1b1b1b; }
  header { padding: 22px 28px 6px; } h1 { margin: 0 0 4px; font: 900 28px Georgia, serif; } header p { margin: 0; color: #555; }
  pre { margin: 14px 28px; padding: 14px 16px; background: #1b1b1b; color: #e9e4d6; border-radius: 8px; overflow-x: auto; font-size: 13px; }
  main { display: flex; flex-wrap: wrap; gap: 22px; padding: 8px 28px 40px; }
  figure { margin: 0; width: 270px; } .tel { width: 270px; height: 480px; overflow: hidden; border-radius: 22px; border: 6px solid #1b1b1b; background: #000; }
  iframe { width: 1080px; height: 1920px; border: 0; transform: scale(.25); transform-origin: 0 0; }
  figcaption { display: flex; flex-direction: column; gap: 3px; padding-top: 8px; font-size: 13px; }
  .estado { color: #a4161a; font-weight: 700; } a { color: #1d3d8f; }
</style></head><body>
<header><h1>Vigía de píldoras · ronda de demostración</h1>
<p>Datos y textos sintéticos. Corre el planificador y generar() reales: verificación, hooks y plantilla. Nada se publica sin aprobación de Comunicaciones.</p></header>
<pre>${esc(texto)}</pre>
<main>${tarjetas}</main>
</body></html>`);
  console.log(`\nFeed de la ronda: web/public/pildoras/vigia-demo/index.html`);
}
