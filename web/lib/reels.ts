// Reels del influencer virtual: cada uno explica una señal de riesgo encontrada en un contrato público de SECOP II.
// Cada señal tiene dos versiones en public/reels: <id>.mp4 (formato editorial) y <id>-tigre.mp4 (la presenta el Tigre Vigía).
export type Reel = { id: string; senal: string; corto: string; titulo: string; cifra: string; formato: string };

export const REELS: Reel[] = [
  { id: "compra-partida-cartel", senal: "Compra partida", corto: "Partida", titulo: "Un contrato que se suma a una serie con el mismo proveedor", cifra: "$496 M", formato: "Cartel" },
  { id: "proveedor-concentrado-tabloide", senal: "Proveedor concentrado", corto: "Proveedor", titulo: "Un proveedor concentra el gasto de urgencia de la entidad", cifra: "$600 M", formato: "Tabloide" },
  { id: "contrato-repetido-expediente", senal: "Contrato repetido", corto: "Repetido", titulo: "Un contrato casi igual a otro reciente", cifra: "$463 M", formato: "Expediente" },
  { id: "monto-fuera-de-lo-comun-pizarra", senal: "Monto fuera de lo común", corto: "Monto", titulo: "Muy por encima de lo usual en su categoría", cifra: "$2.400 M", formato: "Pizarra" },
  { id: "cobro-de-mas-noticiero", senal: "Cobro de más", corto: "Cobro", titulo: "Facturado o pagado por encima de lo contratado", cifra: "$359.389", formato: "Noticiero" },
];

export const archivoReel = (id: string) => `/reels/${id}-tigre`;
