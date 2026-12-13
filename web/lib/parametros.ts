// Validación de cambios de parámetros en vivo (PARAMETROS §16, ADR 0001). Funciones puras, sin ClickHouse ni cookies:
// la server action de /parametros les pasa los valores vigentes de la emergencia y la mayor versión existente.
// Probadas en test/parametros.test.ts. Los rangos de abajo son la tabla «Tipo y rango por unidad» de §16; si cambian
// allá, cambian acá en el mismo PR.

export type Vigente = { clave: string; valor_num: number; valor_txt: string; unidad: string; version_max: number };
export type Cambio = { clave: string; valor: string };
export type Fila = { clave: string; valor_num: number; unidad: string; version: number };
// Un error = la regla que no se cumplió, explicada con sus números. `umbral` es el límite con que se comparó (para la alerta P1).
export type ErrorP1 = { clave: string; pedido: string; valor: number | null; umbral: number | null; regla: string; mensaje: string };
export type Resultado = { ok: true; filas: Fila[] } | { ok: false; errores: ErrorP1[] };

type Rango = { tipo: "decimal" | "entero"; min?: number; minAbierto?: boolean; max?: number; texto: string };

// §16 «Tipo y rango por unidad».
const POR_UNIDAD: Record<string, Rango> = {
  ratio: { tipo: "decimal", min: 0, max: 1, texto: "decimal en [0, 1]" },
  COP: { tipo: "entero", min: 0, texto: "entero ≥ 0" },
  bool: { tipo: "entero", min: 0, max: 1, texto: "0 o 1" },
  puntos: { tipo: "entero", min: 0, max: 100, texto: "entero en [0, 100]" },
  firmas: { tipo: "entero", min: 2, texto: "entero ≥ 2 (una segunda firma exige al menos dos personas)" },
  veces: { tipo: "decimal", min: 1, minAbierto: true, texto: "decimal > 1" },
  z: { tipo: "decimal", min: 0, minAbierto: true, texto: "decimal > 0" },
  ...Object.fromEntries(["dias", "meses", "horas", "facturas", "contratos", "obs", "registros", "creditos"]
    .map((u) => [u, { tipo: "entero", min: 1, texto: "entero ≥ 1" } satisfies Rango])),
};

// §16: multiplicadores sobre una referencia que la semilla rotula `ratio`. Se validan como factor ≥ 1 por clave
// (no por unidad): así el md, la semilla y la validación dicen lo mismo sin migrar la unidad.
export const FACTORES = ["sobreprecio_alerta", "sobreprecio_bloqueo", "prima_emergencia", "d6_tolerancia_necesidad"];
const FACTOR: Rango = { tipo: "decimal", min: 1, texto: "factor ≥ 1 (multiplicador sobre la referencia)" };

// §16 «Orden entre claves». `estricto`: a < b; si no, a ≤ b.
export const ORDEN: { a: string; b: string; estricto: boolean; seccion: string }[] = [
  { a: "umbral_alerta", b: "umbral_critico", estricto: true, seccion: "§2" },
  { a: "umbral_critico", b: "umbral_bloqueo", estricto: false, seccion: "§2" },
  { a: "sobreprecio_alerta", b: "sobreprecio_bloqueo", estricto: true, seccion: "§4" },
  { a: "z_alerta", b: "z_bloqueo", estricto: true, seccion: "§4" },
  { a: "score_alerta_min", b: "score_no_validado_min", estricto: true, seccion: "§5" },
];

// Decimal(18, 6) en `parametros.valor_num`.
const DECIMALES_MAX = 6;

// Por qué una clave no se cambia desde /parametros (null = editable).
export function noEditable(clave: string, unidad: string, valor_txt = ""): string | null {
  if (clave.startsWith("peso_inicial_") || clave === "rubro_reserva")
    return "los pesos de rubro se cambian con una REPROGRAMACION en el libro (§1), no aquí";
  if (valor_txt) return "clave de texto: no se edita desde la pantalla";
  if (!FACTORES.includes(clave) && !POR_UNIDAD[unidad]) return `unidad «${unidad || "sin unidad"}» sin regla en PARAMETROS §16`;
  return null;
}

export const rango = (clave: string, unidad: string): Rango | null => (FACTORES.includes(clave) ? FACTOR : POR_UNIDAD[unidad] ?? null);
// Unidad que se muestra: los factores dicen «factor» aunque la semilla diga `ratio`.
export const unidadVisible = (clave: string, unidad: string) => (FACTORES.includes(clave) ? "factor" : unidad);

// Claves que conviene editar juntas porque tienen orden entre sí (umbral_alerta → las tres del semáforo).
export function grupo(clave: string): string[] {
  const g = new Set([clave]);
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const o of ORDEN)
      if ((g.has(o.a) || g.has(o.b)) && !(g.has(o.a) && g.has(o.b))) { g.add(o.a); g.add(o.b); cambio = true; }
  }
  const orden = ORDEN.flatMap((o) => [o.a, o.b]);
  return [...g].sort((x, y) => orden.indexOf(x) - orden.indexOf(y));
}

const fmt = (n: number) => String(n);

function leerValor(c: Cambio, r: Rango): { valor: number } | { error: string; umbral: number | null } {
  const t = c.valor.trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return { error: `«${c.valor}» no es un número (${r.texto})`, umbral: null };
  if ((t.split(".")[1]?.length ?? 0) > DECIMALES_MAX) return { error: `admite hasta ${DECIMALES_MAX} decimales`, umbral: null };
  const v = Number(t);
  if (r.tipo === "entero" && !Number.isInteger(v)) return { error: `${t} debe ser ${r.texto}`, umbral: null };
  if (r.min !== undefined && (r.minAbierto ? v <= r.min : v < r.min)) return { error: `${t} debe ser ${r.texto}`, umbral: r.min };
  if (r.max !== undefined && v > r.max) return { error: `${t} debe ser ${r.texto}`, umbral: r.max };
  return { valor: v };
}

// Valida un lote de cambios contra los vigentes de la emergencia (todos o ninguno, §16). Devuelve las filas a insertar
// (version = mayor versión existente de la clave, en la emergencia o en el global, + 1) o la lista de errores.
export function validarCambios(vigentes: Vigente[], cambios: Cambio[], motivo: string): Resultado {
  const errores: ErrorP1[] = [];
  const por = new Map(vigentes.map((v) => [v.clave, v]));
  const err = (c: Cambio, regla: string, mensaje: string, valor: number | null = null, umbral: number | null = null) =>
    errores.push({ clave: c.clave, pedido: c.valor, valor, umbral, regla, mensaje });

  if (!motivo.trim())
    err({ clave: cambios.map((c) => c.clave).join(", "), valor: cambios.map((c) => c.valor).join(", ") }, "motivo obligatorio", "el motivo es obligatorio (§16)");
  if (!cambios.length) err({ clave: "", valor: "" }, "sin cambios", "no se pidió ningún cambio");

  const nuevos = new Map<string, number>();
  const vistas = new Set<string>();
  for (const c of cambios) {
    if (vistas.has(c.clave)) { err(c, "clave repetida", `${c.clave} viene dos veces en el mismo cambio`); continue; }
    vistas.add(c.clave);
    const v = por.get(c.clave);
    if (!v) { err(c, "clave inexistente", `${c.clave} no existe en parametros; las claves nuevas no se crean desde la pantalla (§16)`); continue; }
    const motivoNo = noEditable(v.clave, v.unidad, v.valor_txt);
    if (motivoNo) { err(c, "clave no editable", `${c.clave}: ${motivoNo}`); continue; }
    const r = rango(v.clave, v.unidad)!;
    const x = leerValor(c, r);
    if ("error" in x) {
      const n = Number(c.valor.trim().replace(",", "."));
      err(c, `rango ${unidadVisible(v.clave, v.unidad)}`, `${c.clave} ${x.error}`, Number.isFinite(n) ? n : null, x.umbral);
      continue;
    }
    nuevos.set(c.clave, x.valor);
  }
  // Orden entre claves con los vigentes combinados con los nuevos. Solo se revisan reglas que tocan una clave pedida.
  if (nuevos.size) {
    const val = (k: string) => nuevos.get(k) ?? (por.has(k) ? Number(por.get(k)!.valor_num) : undefined);
    for (const o of ORDEN) {
      if (!nuevos.has(o.a) && !nuevos.has(o.b)) continue;
      const a = val(o.a), b = val(o.b);
      if (a === undefined || b === undefined) continue;
      if (o.estricto ? a < b : a <= b) continue;
      const op = o.estricto ? "<" : "≤";
      const pedida = nuevos.has(o.a) ? o.a : o.b;
      const otra = pedida === o.a ? o.b : o.a;
      const c = cambios.find((x) => x.clave === pedida)!;
      const origen = (k: string) => (nuevos.has(k) ? "pedido" : "vigente");
      err(c, `orden ${o.a} ${op} ${o.b} (${o.seccion})`,
        `${o.a} ${fmt(a)} debe ser ${op} ${o.b} ${fmt(b)} (${o.a} ${origen(o.a)}, ${o.b} ${origen(o.b)})`,
        nuevos.get(pedida)!, val(otra)!);
    }
  }

  if (errores.length) return { ok: false, errores };
  return {
    ok: true,
    filas: [...nuevos].map(([clave, valor_num]) => {
      const v = por.get(clave)!;
      return { clave, valor_num, unidad: v.unidad, version: v.version_max + 1 };
    }),
  };
}

// Texto de un rechazo P1 para la UI y la alerta: «umbral_alerta 0.97 debe ser < umbral_critico 0.95».
export const explicarP1 = (errores: ErrorP1[]) => errores.map((e) => e.mensaje).join(" · ");

// ── Relajar un control exige segunda firma (PARAMETROS §16 «Qué afloja un control») ───────────────────────────
// Dirección en que cada clave AFLOJA el control. `patron` termina en `*` para un prefijo. Esta tabla es la de §16:
// test/parametros.test.ts la compara con el md y falla si difieren.
export type Afloja = { patron: string; afloja: "sube" | "baja"; porque: string };
export const AFLOJA: Afloja[] = [
  { patron: "umbral_critico", afloja: "sube", porque: "más uso del rubro antes de exigir segunda aprobación" },
  { patron: "umbral_bloqueo", afloja: "sube", porque: "más uso del rubro antes de bloquear" },
  { patron: "monto_max_*", afloja: "sube", porque: "asignaciones más grandes por proveedor" },
  { patron: "sobreprecio_*", afloja: "sube", porque: "más sobreprecio antes de alertar o retener" },
  { patron: "z_*", afloja: "sube", porque: "más desviación antes de alertar o retener" },
  { patron: "score_*", afloja: "sube", porque: "más riesgo de proveedor antes de alertar o rechazar" },
  { patron: "aprobaciones_*", afloja: "baja", porque: "menos firmas para operar" },
  { patron: "adicion_monto_segunda_firma", afloja: "sube", porque: "adiciones más grandes con una sola firma" },
  { patron: "dup_similitud_items", afloja: "sube", porque: "menos facturas casi duplicadas retenidas" },
  { patron: "dup_tolerancia_total", afloja: "baja", porque: "menos facturas casi duplicadas retenidas" },
  { patron: "dup_ventana_dias", afloja: "baja", porque: "menos facturas casi duplicadas retenidas" },
  { patron: "fracc_ventana_dias", afloja: "baja", porque: "menos asignaciones fraccionadas con segunda firma" },
];
// Y además, sin importar la dirección: un cambio que deja umbral_critico = umbral_bloqueo (desaparece el tramo CRITICO).
export const IGUALDAD_AFLOJA = { a: "umbral_critico", b: "umbral_bloqueo" } as const;

export const reglaAfloja = (clave: string): Afloja | undefined =>
  AFLOJA.find((r) => (r.patron.endsWith("*") ? clave.startsWith(r.patron.slice(0, -1)) : clave === r.patron));

// Motivos por los que un cambio afloja un control (vacío = no afloja). `actuales` = vigentes de la emergencia,
// `nuevos` = solo las claves pedidas. Pura: la usan la server action (decide) y el formulario (abre la firma antes).
export function aflojamientos(actuales: Map<string, number>, nuevos: Map<string, number>): string[] {
  const out: string[] = [];
  for (const [clave, nuevo] of nuevos) {
    const r = reglaAfloja(clave), antes = actuales.get(clave);
    if (!r || antes === undefined) continue;
    if (r.afloja === "sube" ? nuevo > antes : nuevo < antes)
      out.push(`${clave} ${r.afloja} de ${fmt(antes)} a ${fmt(nuevo)}: ${r.porque}`);
  }
  const { a, b } = IGUALDAD_AFLOJA;
  if (nuevos.has(a) || nuevos.has(b)) {
    const va = nuevos.get(a) ?? actuales.get(a), vb = nuevos.get(b) ?? actuales.get(b);
    if (va !== undefined && vb !== undefined && va === vb)
      out.push(`${a} = ${b} = ${fmt(va)}: desaparece el tramo CRITICO (se pasa de ALERTA a BLOQUEADO sin segunda aprobación)`);
  }
  return out;
}
