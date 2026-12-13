// OpenAPI 3.1 de la API pública, escrito a mano. Si agregás un endpoint, agregalo aquí y en public/llms.txt.
import { LIMITE_PAGINA_DEFECTO, LIMITE_PAGINA_MAX } from "./datos.ts";
import { RATE } from "./limites.ts";
import { SALIDA } from "./redaccion.ts";

const id = { name: "id", in: "path", required: true, description: "Id de la emergencia (p. ej. sismo-demo). `observacion` = alertas de SECOP II.", schema: { type: "string" } };
const aFecha = { name: "a_fecha", in: "query", description: "Fecha ISO 8601 en UTC (o YYYY-MM-DD = fin de ese día). Sin ella: ahora.", schema: { type: "string", format: "date-time" } };
const paginacion = [
  { name: "pagina", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
  { name: "limite", in: "query", schema: { type: "integer", minimum: 1, maximum: LIMITE_PAGINA_MAX, default: LIMITE_PAGINA_DEFECTO } },
];
const rango = [
  { name: "desde", in: "query", schema: { type: "string", format: "date-time" } },
  { name: "hasta", in: "query", schema: { type: "string", format: "date-time" } },
];
const q = (name: string, description: string) => ({ name, in: "query", description, schema: { type: "string" } });

const fila = (cols: readonly string[]) => ({ type: "object", properties: Object.fromEntries(cols.map((c) => [c, {}])) });
const pag = (cols: readonly string[]) => ({
  type: "object",
  properties: { emergencia_id: { type: "string" }, pagina: { type: "integer" }, limite: { type: "integer" }, hay_mas: { type: "boolean" }, datos: { type: "array", items: fila(cols) } },
});
const ok = (description: string, schema: object) => ({
  "200": { description, content: { "application/json": { schema } } },
  "400": { $ref: "#/components/responses/Error" },
  "404": { $ref: "#/components/responses/Error" },
  "429": { $ref: "#/components/responses/Error" },
});
const get = (summary: string, parameters: object[], respuesta: ReturnType<typeof ok>) => ({ get: { summary, parameters, responses: respuesta } });

export const OPENAPI = {
  openapi: "3.1.0",
  info: {
    title: "Control previo del gasto de la emergencia — API pública",
    version: "1.0.0",
    description:
      "Lectura pública, sin login y solo lectura del libro de compromisos de una emergencia: cuadre por rubro (actual o a una fecha), " +
      "libro de eventos, alertas explicables (regla, número observado, umbral y texto), parámetros vigentes y su historial, proveedores " +
      "con score desglosado S1–S8, línea de tiempo de auditoría e invariantes. Sin datos personales (Ley 1581): personas = rol + id. " +
      `Límite: ${RATE.max} consultas por minuto por IP. Montos en COP enteros; fechas en UTC. Ver /llms.txt.`,
  },
  servers: [{ url: "/" }],
  paths: {
    "/api/v1/emergencias": get("Emergencias con total vigente y conteos", [], ok("Lista", { type: "array", items: fila(SALIDA.emergencias) })),
    "/api/v1/emergencias/{id}/cuadre": get("Cuadre por rubro (tope, comprometido, causado, pagado, disponible, semáforo), actual o reconstruido a una fecha", [id, aFecha],
      ok("Cuadre", { type: "object", properties: { emergencia_id: {}, a_fecha: {}, total_vigente: { type: "integer" }, rubros: { type: "array", items: fila(SALIDA.cuadre) } } })),
    "/api/v1/emergencias/{id}/libro": get("Eventos del libro append-only (incluye RECHAZO), en orden de tiempo",
      [id, q("tipo", "ADICION, REDUCCION, REPROGRAMACION, ASIGNACION, LIBERACION, FACTURA, RECIBIDO, PAGO, RECHAZO, DESBLOQUEO, SOBREGIRO"), q("rubro", "Código de rubro"), ...rango, ...paginacion],
      ok("Página de eventos", pag(SALIDA.libro))),
    "/api/v1/emergencias/{id}/alertas": get("Alertas registradas (paginadas) y calculadas en vivo (D1–D6, sobreprecio, S5), cada una con regla, valor, umbral y explicación",
      [id, q("regla", "D1…D6, SOBREPRECIO, S1…S8, C1…C5, P1, R1"), q("nivel", "INFO, ALERTA, BLOQUEA"), q("estado", "ABIERTA, RESUELTA, DESCARTADA (solo registradas)"),
        q("calculadas", "0 para omitir las calculadas en vivo"), ...paginacion],
      ok("Alertas", { type: "object", properties: { pagina: {}, limite: {}, hay_mas: {}, registradas: { type: "array", items: fila(SALIDA.alertas) }, calculadas: { type: "array", items: fila(SALIDA.alertas) } } })),
    "/api/v1/emergencias/{id}/parametros": get("Parámetros vigentes (override de la emergencia > global), ahora o a una fecha", [id, aFecha],
      ok("Parámetros", { type: "object", properties: { emergencia_id: {}, a_fecha: {}, parametros: { type: "array", items: fila(SALIDA.parametros) } } })),
    "/api/v1/emergencias/{id}/parametros/historial": get("Todas las versiones de cada parámetro, con quién, cuándo y por qué", [id, q("clave", "Filtrar por clave"), ...paginacion],
      ok("Historial", pag(SALIDA.parametros_historial))),
    "/api/v1/emergencias/{id}/proveedores": get("Proveedores con estado, score y desglose S1–S8 (fuente y as_of de cada señal)", [id],
      ok("Proveedores", { type: "object", properties: { emergencia_id: {}, proveedores: { type: "array", items: fila(SALIDA.proveedores) } } })),
    "/api/v1/emergencias/{id}/proveedores/{nit}": get("Un proveedor por NIT", [id, { name: "nit", in: "path", required: true, schema: { type: "string" } }],
      ok("Proveedor", { type: "object", properties: { emergencia_id: {}, proveedores: { type: "array", items: fila(SALIDA.proveedores) } } })),
    "/api/v1/emergencias/{id}/auditoria": get("Línea de tiempo: eventos del libro, cambios de parámetro y alertas, con total vigente después de cada evento", [id, ...rango, ...paginacion],
      ok("Página de la línea de tiempo", pag(SALIDA.auditoria))),
    "/api/v1/emergencias/{id}/integridad": get("Invariantes del libro (I0–I6, IMV), ok = 1 si se cumple", [id],
      ok("Chequeos", { type: "object", properties: { emergencia_id: {}, ok: { type: "boolean" }, chequeos: { type: "array", items: fila(SALIDA.integridad) } } })),
    "/api/v1/contratos/auditoria": get("Score de auditoría de cada contrato SECOP (ADR 0010): embudo y tabla con desglose por regla (régimen, tipo, puntos y puntos en régimen ordinario)",
      [q("periodo", "CRISIS, PRE_CRISIS u OTRO"), q("nivel", "CRITICO, ALTO, MEDIO, BAJO o SIN_HALLAZGOS"), q("regla", "Solo contratos que incumplen esta regla (A<n>)"), ...paginacion],
      ok("Embudo y página de contratos", { type: "object" })),
    "/api/v1/contratos/auditoria/reglas": get("Resumen por regla de la última corrida: contratos que incumplen, cuántos suman puntos y cuántos exceptúa el régimen de emergencia",
      [q("periodo", "CRISIS, PRE_CRISIS u OTRO")], ok("Reglas", { type: "array", items: fila(SALIDA.reglas_auditoria) })),
    "/api/v1/contratos/auditoria/a19": get("A19 priorizada por un modelo System One (OBSERVACION, no cambia el score): última corrida con resumen por prioridad y, por contrato, objeto literal, elección del modelo, probabilidades y la regla de código que la convierte en prioridad",
      [q("prioridad", "PRIORIDAD_ALTA, REVISAR_REGIMEN, REVISAR_ESTUDIOS_PREVIOS, CONEXIDAD_PLAUSIBLE o REQUIERE_REVISION"), ...paginacion],
      ok("Cola A19", { type: "object", properties: { modo: { type: "string" }, efecto_operativo: { type: "string" }, corrida: fila(SALIDA.a19_corrida),
        resumen: { type: "array", items: fila(SALIDA.a19_resumen) }, pagina: { type: "integer" }, limite: { type: "integer" }, hay_mas: { type: "boolean" },
        datos: { type: "array", items: fila(SALIDA.a19_priorizada) } } })),
    "/api/v1/contratos/auditoria/delta": get("Qué cambió desde la corrida anterior (ADR 0022): contratos que entran o salen de MEDIO o más, cambios de nivel, CRÍTICO nuevos, hallazgos nuevos y desaparecidos y contratistas verificados con Croma por primera vez. Sin datos personales",
      [q("tipo", "ENTRA_MEDIO_O_MAS, SALE_MEDIO_O_MAS, CAMBIO_NIVEL, HALLAZGO_NUEVO, HALLAZGO_DESAPARECIDO o CONTRATISTA_AUDITADO"), q("periodo", "CRISIS, PRE_CRISIS u OTRO"),
        q("critico_nuevo", "1 = solo contratos que llegan a CRITICO"), ...paginacion],
      ok("Resumen y página de cambios", { type: "object", properties: { tipo: {}, periodo: {}, resumen: fila(SALIDA.delta_resumen), pagina: { type: "integer" },
        limite: { type: "integer" }, hay_mas: { type: "boolean" }, datos: { type: "array", items: fila(SALIDA.delta_auditoria) } } })),
    "/api/v1/contratos/auditoria/destilado": get("Destilado de la última corrida: de lo ingestado de SECOP a lo que la compuerta frena (evaluados, con hallazgos, MEDIO o más, ALTO o más, CRÍTICO, S10), con contratos y valor en COP en total, en la crisis y antes, y lo que no se revisó (NO_AUDITADO, EVIDENCIA_VENCIDA). Sin datos personales",
      [], ok("Etapas", { type: "array", items: fila(SALIDA.destilado_auditoria) })),
    "/api/v1/contratos/auditoria/cobertura": get("Cobertura por tipo de irregularidad: reglas que la cubren, fuente de datos, estado (COBERTURA, PARCIAL o SIN_COBERTURA, con el motivo o el dato que falta) y, por regla, hallazgos, universo y tasa. Sin datos personales",
      [], ok("Tipos", { type: "array", items: { ...fila(SALIDA.cobertura_tipo), properties: { ...fila(SALIDA.cobertura_tipo).properties,
        detalle: { type: "array", items: fila(SALIDA.cobertura_regla) } } } })),
    "/api/v1/contratos/auditoria/{id}": get("Un contrato con su score y desglose", [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      ok("Contrato", fila(SALIDA.score_contrato))),
    "/api/v1/pildoras": get("Píldoras de video APROBADAS para la ciudadanía (texto redactado por Claude, cifras del libro, ruta del MP4 vertical)",
      [q("emergencia", "Filtrar por id de emergencia"), ...paginacion],
      ok("Página de píldoras", { type: "object", properties: { pagina: { type: "integer" }, limite: { type: "integer" }, hay_mas: { type: "boolean" },
        datos: { type: "array", items: { ...fila(SALIDA.pildoras), properties: { ...fila(SALIDA.pildoras).properties, datos: fila(SALIDA.pildora_datos) } } } } })),
    "/api/v1/pqr": get("PQR a la Contraloría FIRMADAS o RADICADAS: anomalía de origen, regla, texto del borrador (sin datos personales), canal oficial y número de radicado. El sistema no radica: lo hace una persona",
      [q("emergencia", "Filtrar por id de emergencia"), q("id", "Una PQR por id (p. ej. pqr-1a2b3c4d)"), ...paginacion],
      ok("Página de PQR", { type: "object", properties: { pagina: { type: "integer" }, limite: { type: "integer" }, hay_mas: { type: "boolean" }, datos: { type: "array", items: fila(SALIDA.pqr) } } })),
  },
  components: {
    responses: {
      Error: { description: "Error con mensaje legible", content: { "application/json": { schema: { type: "object", properties: { error: { type: "string" } } } } } },
    },
  },
};
