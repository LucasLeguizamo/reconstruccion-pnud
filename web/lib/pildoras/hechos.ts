// De un hecho del libro (o del resumen de un día) a dos cosas separadas:
//   - `Datos`: lo que la plantilla pinta. TODAS las cifras salen de aquí, formateadas desde el evento o la API.
//   - `EntradaClaude`: lo único que ve Claude. Sin cifras, sin NIT, sin razón social, sin usuarios, sin `motivo`
//     (texto libre que puede traer nombres o montos). Claude redacta; nunca calcula ni copia números.
// Funciones puras: se prueban en test/pildoras.test.ts.

export const TIPOS_EVENTO = ["RECHAZO", "SOBREGIRO", "DESBLOQUEO", "ADICION", "REDUCCION"] as const;
export type TipoEvento = (typeof TIPOS_EVENTO)[number];
// SECOP: una señal de los agentes C1–C5 sobre un contrato real de urgencia manifiesta (secop.ts).
// PANORAMA: los contratos de urgencia firmados en los últimos días, según SECOP II.
export type TipoHecho = TipoEvento | "RESUMEN" | "SECOP" | "PANORAMA";

export const esEventoPildora = (tipo: string): tipo is TipoEvento => (TIPOS_EVENTO as readonly string[]).includes(tipo);

export type Datos = {
  tipo: TipoHecho;
  emergencia_id: string;
  regla: string; // código (CUPO, D1, R1...) o '' si no aplica
  nombre_regla: string;
  rubro: string;
  cifra: string; // la cifra grande, ya formateada
  etiqueta_cifra: string; // qué es la cifra, en palabras (sin números)
  lineas: { texto: string; cifra: string }[]; // desglose opcional (resumen: por regla)
  fecha: string; // AAAA-MM-DD del hecho, hora de Colombia
  fuente: string; // ruta de /api/v1 de donde salieron los datos
  // Solo SECOP/PANORAMA (secop.ts): filas del tiquete en lugar de las de siempre, una nota fija del código para el
  // cierre («una señal no es una prueba») y el texto de la fuente al pie.
  filas?: [string, string][];
  nota?: string;
  pie_fuente?: string;
  objeto?: string; // solo SECOP: qué se compró, del contrato tal cual (texto del código en pantalla; Claude no lo ve así)
  // Hook (ADR 0009), se agregan después de que Claude redacta: las 3 propuestas tal cual (con «{CIFRA}»), cuál se
  // usó (-1: ninguna pasó la verificación y se usa el titular) y el texto final en pantalla, con la cifra del código.
  hooks?: string[];
  hook_elegido?: number;
  hook?: string;
};

export type EntradaClaude = {
  tipo_hecho: TipoHecho;
  que_paso: string; // descripción plana, sin cifras
  // Sin el código de la regla (D1, R1…): lleva dígitos y es jerga. Va solo su nombre en claro.
  nombre_regla: string;
  regla_explicada: string; // REGLA_CLARA: punto de partida para regla_en_claro
  rubro: string; // nombre del rubro (agua, albergue...), sin montos
  // Si la cifra grande es un monto en pesos o un conteo. Sin el número: solo para saber si el hook puede usar {CIFRA}.
  cifra_es: "monto" | "conteo";
  reglas_del_dia?: string[]; // resumen: nombres de las reglas que actuaron, sin conteos
  // SECOP: lugar del contrato (departamento y municipio, datos públicos) y su objeto sin cifras. Sin entidad ni proveedor.
  lugar?: string;
  objeto?: string;
  rubros_del_periodo?: string[]; // PANORAMA: en qué se contrató más, sin montos
};

// Etiquetas de rubro de PARAMETROS §1 en lenguaje claro.
export const RUBRO_CLARO: Record<string, string> = {
  AGUA: "agua y saneamiento", ALB: "albergue", SAL: "salud", ALI: "alimentación", LOG: "logística y transporte",
  RES: "reserva para imprevistos", GLOBAL: "el total de la emergencia",
};

// Qué hace cada regla que rechaza, en una línea sin jerga (sin números: los umbrales están en /parametros).
export const REGLA_CLARA: Record<string, string> = {
  CUPO: "Ningún rubro puede gastar más de lo que tiene asignado.",
  MONTO_MAX: "Ninguna compra puede superar el máximo permitido por solicitud.",
  PROVEEDOR: "Solo se contrata con proveedores verificados.",
  FIRMAS: "Los gastos de riesgo necesitan la firma de una segunda persona.",
  R1: "Cada acción la hace solo quien tiene el rol, y nadie se aprueba a sí mismo.",
  P1: "Las reglas de control solo cambian dentro de rangos seguros y con motivo.",
  MONTO: "Toda solicitud debe tener un valor válido.",
  TOTAL: "No se puede recortar más dinero del que existe.",
  RUBRO: "Solo se gasta en rubros que existen.",
  D1: "Una misma factura electrónica no se cobra dos veces.",
  D2: "Un proveedor no puede cobrar dos veces el mismo número de factura.",
  D3: "El mismo archivo de factura no se cobra dos veces.",
  D4: "Una factura casi igual a otra se revisa antes de pagar.",
  D5: "Partir una compra en facturas pequeñas para evadir controles se detecta.",
  SOBREPRECIO: "Lo que se compra se compara con el precio de referencia.",
  RECORTE: "Si baja el presupuesto, ningún rubro puede quedar gastando de más.",
  ADICION: "Cuando entra dinero verificado, los rubros se reabren.",
};

export const NOMBRE_REGLA: Record<string, string> = {
  CUPO: "Cupo del rubro", MONTO_MAX: "Máximo por solicitud", PROVEEDOR: "Proveedor verificado", FIRMAS: "Segunda firma",
  R1: "Rol y separación de funciones", P1: "Cambio de regla controlado", MONTO: "Valor válido", TOTAL: "Recorte posible",
  RUBRO: "Rubro existente", D1: "Factura repetida", D2: "Factura repetida", D3: "Factura repetida", D4: "Casi duplicado",
  D5: "Compra fraccionada", SOBREPRECIO: "Sobreprecio", RECORTE: "Recorte de presupuesto", ADICION: "Nuevos recursos",
};

// Qué se intentó, en palabras de calle.
const INTENTO: Record<string, string> = {
  ASIGNACION: "reservar dinero para una compra", ADICION: "sumar recursos", REDUCCION: "recortar el presupuesto",
  FACTURA: "cargar una factura", PAGO: "pagar una factura", RECIBIDO: "registrar una entrega",
};

export const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");
export const fechaColombia = (ts: string) => {
  const d = new Date(/Z$|[+-]\d\d:?\d\d$/.test(ts) ? ts : ts.replace(" ", "T") + "Z");
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(d);
};

// Fila del libro tal como la devuelve la API pública (allowlist SALIDA.libro).
export type EventoPublico = { id: string; ts: string; tipo: string; rubro: string; monto: number | string; regla: string; tipo_intentado: string };

export type Contexto = {
  // RECHAZO sin monto (p. ej. R1 al cambiar un parámetro): cuántos rechazos hay con esa regla en la emergencia.
  rechazos_misma_regla?: number;
  // DESBLOQUEO: disponible del rubro justo después, de /cuadre?a_fecha=.
  disponible_despues?: number;
};

export function datosDeEvento(e: string, ev: EventoPublico, ctx: Contexto = {}): { datos: Datos; entrada: EntradaClaude } {
  if (!esEventoPildora(ev.tipo)) throw new Error(`el evento ${ev.id} es ${ev.tipo}: no genera píldora`);
  const monto = Number(ev.monto) || 0;
  const rubro = RUBRO_CLARO[ev.rubro] ?? ev.rubro.toLowerCase();
  const regla = ev.tipo === "ADICION" || ev.tipo === "REDUCCION" ? "" : ev.regla;
  const base = { tipo: ev.tipo, emergencia_id: e, regla, nombre_regla: NOMBRE_REGLA[regla] ?? regla, rubro: ev.rubro,
    lineas: [], fecha: fechaColombia(ev.ts), fuente: `/api/v1/emergencias/${e}/libro?tipo=${ev.tipo}` };
  let cifra: string, etiqueta: string, que: string;
  switch (ev.tipo) {
    case "RECHAZO": {
      const intento = INTENTO[ev.tipo_intentado] ?? "hacer una acción";
      que = `El sistema detuvo un intento de ${intento}${ev.rubro !== "GLOBAL" ? ` en el rubro de ${rubro}` : ""} porque no cumplía la regla «${base.nombre_regla}».`;
      if (monto > 0) { cifra = cop(monto); etiqueta = "que no salieron"; }
      else { cifra = String(ctx.rechazos_misma_regla ?? 1); etiqueta = "intentos detenidos por esta regla"; }
      break;
    }
    case "SOBREGIRO":
      que = `Tras un recorte del presupuesto, el rubro de ${rubro} quedó con más compromisos que su nuevo tope; queda bloqueado para compras nuevas hasta resolverlo.`;
      cifra = cop(monto); etiqueta = "por encima del nuevo tope";
      break;
    case "DESBLOQUEO":
      que = `Entraron recursos verificados y el rubro de ${rubro}, que estaba bloqueado, vuelve a tener dinero disponible.`;
      cifra = cop(ctx.disponible_despues ?? 0); etiqueta = "disponibles de nuevo";
      break;
    case "ADICION":
      que = "Un aportante verificado sumó recursos a la emergencia y todos los topes de los rubros se recalcularon.";
      cifra = cop(monto); etiqueta = "nuevos recursos verificados";
      break;
    case "REDUCCION":
      que = "Se recortó el presupuesto de la emergencia y todos los topes de los rubros se recalcularon.";
      cifra = cop(monto); etiqueta = "menos en el presupuesto";
      break;
  }
  return {
    datos: { ...base, cifra, etiqueta_cifra: etiqueta },
    entrada: { tipo_hecho: ev.tipo, que_paso: que, nombre_regla: base.nombre_regla, regla_explicada: REGLA_CLARA[regla] ?? "", rubro,
      cifra_es: cifra.startsWith("$") ? "monto" : "conteo" },
  };
}

export type DiaLibro = { asignado: number; asignaciones: number; detenidos: { regla: string; n: number }[] };

export function datosDeResumen(e: string, fecha: string, dia: DiaLibro): { datos: Datos; entrada: EntradaClaude } {
  const n = dia.detenidos.reduce((a, r) => a + r.n, 0);
  const principal = [...dia.detenidos].sort((a, b) => b.n - a.n)[0]?.regla ?? "";
  const nombres = dia.detenidos.map((r) => NOMBRE_REGLA[r.regla] ?? r.regla);
  return {
    datos: {
      tipo: "RESUMEN", emergencia_id: e, regla: principal, nombre_regla: NOMBRE_REGLA[principal] ?? principal, rubro: "",
      cifra: String(n), etiqueta_cifra: n === 1 ? "intento detenido" : "intentos detenidos",
      lineas: [
        { texto: "Reservado para compras", cifra: cop(dia.asignado) },
        // Las tres reglas que más detuvieron (el total está en la cifra grande; el resto, en la API).
        ...[...dia.detenidos].sort((a, b) => b.n - a.n).slice(0, 3).map((r) => ({ texto: NOMBRE_REGLA[r.regla] ?? r.regla, cifra: String(r.n) })),
      ],
      fecha, fuente: `/api/v1/emergencias/${e}/libro?desde=${fecha}`,
    },
    entrada: {
      tipo_hecho: "RESUMEN",
      que_paso: n
        ? "Resumen del día: se reservó dinero para compras de la emergencia y el sistema detuvo intentos que no cumplían las reglas."
        : "Resumen del día: se reservó dinero para compras de la emergencia y ninguna solicitud tuvo que ser detenida.",
      nombre_regla: NOMBRE_REGLA[principal] ?? principal, regla_explicada: REGLA_CLARA[principal] ?? "", rubro: "", reglas_del_dia: [...new Set(nombres)],
      cifra_es: "conteo",
    },
  };
}

// Toda cifra que la plantilla va a pintar (y por eso la única que Claude podría repetir sin inventar).
export const numerosDe = (d: Datos) => [d.cifra, d.regla, d.fecha, ...d.lineas.map((l) => l.cifra)];
