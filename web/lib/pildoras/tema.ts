// Tema visual de cada píldora (ADR 0036, «Un tema por noticia»): para que cada tipo de hecho y cada señal se vea
// distinto en el feed: color de papel, patrón de fondo, color de resaltado y una ilustración grande propia.
// Las ilustraciones son SVG del código (viewBox 0 0 200 200): decorativas, no llevan cifras.
import type { Datos } from "./hechos.ts";

export type Tema = {
  papel: string; // color del papel de fondo
  fondo: string; // CSS del patrón (capa #rayos)
  gira: boolean; // el patrón rota despacio (rayos) o se desliza (los demás)
  resalta: string; // color del marcador del hook
  seccion: string; // color de la etiqueta de sección
  ilustracion: string; // SVG grande
  estilo: Estilo; // cómo se compone la información, no solo el color
};
// periodico: recortes de papel (el original) · cartel: bloques planos con borde grueso y sombra dura · tabloide: titular
// en franja roja a todo lo ancho y la ilustración arriba · expediente: carpeta manila y máquina de escribir · pizarra: tablero oscuro.
export type Estilo = "periodico" | "cartel" | "tabloide" | "expediente" | "pizarra" | "noticiero";

const T = "#161412", R = "#c4271d", A = "#1f4e8c", V = "#2f7a4a", AM = "#e3b341";

const rayos = (c = "rgba(255,255,255,.55)") => `repeating-conic-gradient(from 0deg at 50% 50%, ${c} 0deg 7deg, rgba(0,0,0,0) 7deg 14deg)`;
const cuadricula = (c: string) => `linear-gradient(${c} 2px, transparent 2px) 0 0/64px 64px, linear-gradient(90deg, ${c} 2px, transparent 2px) 0 0/64px 64px`;
const puntos = (c: string) => `radial-gradient(${c} 7px, transparent 8px) 0 0/48px 48px`;
const franjas = (c: string) => `repeating-linear-gradient(135deg, ${c} 0 26px, transparent 26px 64px)`;
const ondas = (c: string) => `radial-gradient(circle at 50% 120%, transparent 30%, ${c} 31%, ${c} 33%, transparent 34%) 0 0/120px 60px`;

const billete = (x: number, y: number, w = 90, h = 50, rot = 0) =>
  `<g transform="rotate(${rot} ${x + w / 2} ${y + h / 2})"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="#5aa36a" stroke="${T}" stroke-width="4"/><circle cx="${x + w / 2}" cy="${y + h / 2}" r="${h / 3.4}" fill="#cfe8cf" stroke="${T}" stroke-width="3"/></g>`;
const hoja = (x: number, y: number, s = 1, rot = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><rect x="0" y="0" width="70" height="90" rx="4" fill="#fffdf8" stroke="${T}" stroke-width="4"/><path d="M12 20 H58 M12 34 H58 M12 48 H44" stroke="#888" stroke-width="5"/><path d="M14 72 c8 -10 14 6 22 -4 s10 4 14 0" stroke="${A}" stroke-width="4" fill="none"/></g>`;

const ILUSTRACION: Record<string, string> = {
  // Compra partida: un billete cortado en pedazos y unas tijeras.
  C1: `${billete(10, 70, 50, 56, -8)}${billete(66, 64, 50, 56, 4)}${billete(122, 72, 50, 56, -3)}
    <path d="M20 150 L180 40" stroke="${R}" stroke-width="5" stroke-dasharray="12 9"/>
    <g transform="translate(120 120) rotate(-35)"><circle cx="0" cy="0" r="16" fill="none" stroke="${T}" stroke-width="7"/><circle cx="0" cy="44" r="16" fill="none" stroke="${T}" stroke-width="7"/><path d="M12 10 L70 34 M12 34 L70 10" stroke="${T}" stroke-width="8" stroke-linecap="round"/></g>`,
  // Proveedor concentrado: una torta con una tajada enorme.
  C2: `<circle cx="100" cy="100" r="80" fill="#ddd3bf" stroke="${T}" stroke-width="6"/><path d="M100 100 L100 20 A80 80 0 1 1 52 36 Z" fill="${R}" stroke="${T}" stroke-width="6" stroke-linejoin="round"/>
    <circle cx="100" cy="100" r="8" fill="${T}"/>`,
  // Contrato repetido: dos hojas gemelas y un signo igual.
  C3: `${hoja(18, 50, 1.15, -6)}${hoja(112, 50, 1.15, 6)}<path d="M92 92 H112 M92 110 H112" stroke="${R}" stroke-width="8" stroke-linecap="round"/>`,
  // Monto fuera de lo común: barras pequeñas y una gigante.
  C4: `<path d="M14 186 H190" stroke="${T}" stroke-width="6" stroke-linecap="round"/>${[20, 48, 76, 104].map((x, i) => `<rect x="${x}" y="${160 - (i % 2) * 8}" width="22" height="${26 + (i % 2) * 8}" rx="3" fill="#8d8679" stroke="${T}" stroke-width="3"/>`).join("")}
    <rect x="140" y="14" width="44" height="172" rx="4" fill="${R}" stroke="${T}" stroke-width="5"/><path d="M162 4 l-10 -2 M162 4 l10 -2" stroke="${T}" stroke-width="0"/>`,
  // Cobro por encima de lo contratado: un frasco que se rebosa de monedas.
  C5: `<path d="M50 60 H150 V170 a14 14 0 0 1 -14 14 H64 a14 14 0 0 1 -14 -14 Z" fill="#cfe3f5" stroke="${T}" stroke-width="6"/>
    ${[[70, 160], [100, 160], [130, 160], [85, 136], [115, 136], [70, 112], [100, 112], [130, 112], [85, 88], [115, 88], [100, 64], [70, 50], [130, 46], [160, 70], [40, 74]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="14" fill="${AM}" stroke="${T}" stroke-width="4"/>`).join("")}`,
  PANORAMA: `${hoja(20, 70, 0.9, -12)}${hoja(70, 60, 0.9, 0)}${hoja(120, 70, 0.9, 12)}<path d="M100 8 C72 8 58 30 58 50 C58 80 100 118 100 118 C100 118 142 80 142 50 C142 30 128 8 100 8 Z" fill="${R}" stroke="${T}" stroke-width="6"/><circle cx="100" cy="50" r="15" fill="#fff"/>`,
  RECHAZO: `<polygon points="64,14 136,14 186,64 186,136 136,186 64,186 14,136 14,64" fill="${R}" stroke="${T}" stroke-width="6"/><path d="M60 100 H140" stroke="#fff" stroke-width="22" stroke-linecap="round"/>`,
  SOBREGIRO: `<path d="M20 150 A80 80 0 0 1 180 150" fill="none" stroke="#ddd3bf" stroke-width="30"/><path d="M140 86 A80 80 0 0 1 180 150" fill="none" stroke="${R}" stroke-width="30"/><path d="M100 150 L164 96" stroke="${T}" stroke-width="10" stroke-linecap="round"/><circle cx="100" cy="150" r="14" fill="${T}"/>`,
  DESBLOQUEO: `<path d="M60 92 V60 A40 40 0 0 1 140 52" stroke="#555" stroke-width="18" fill="none" stroke-linecap="round"/><rect x="34" y="88" width="132" height="98" rx="14" fill="${V}" stroke="${T}" stroke-width="6"/><circle cx="100" cy="132" r="14" fill="#1d4a2a"/>`,
  ADICION: `${billete(30, 110, 140, 70, -6)}<path d="M100 96 V14 M66 46 L100 12 L134 46" stroke="${V}" stroke-width="16" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  REDUCCION: `${billete(30, 20, 140, 70, 6)}<path d="M100 104 V186 M66 154 L100 188 L134 154" stroke="${R}" stroke-width="16" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  RESUMEN: `<rect x="40" y="20" width="120" height="166" rx="10" fill="#fffdf8" stroke="${T}" stroke-width="6"/><rect x="72" y="8" width="56" height="26" rx="6" fill="#8d8679" stroke="${T}" stroke-width="5"/>
    ${[60, 100, 140].map((y, i) => `<path d="M58 ${y} l10 10 l18 -20" stroke="${i === 1 ? R : V}" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M96 ${y} H142" stroke="#888" stroke-width="6"/>`).join("")}`,
};

const TEMAS: Record<string, Omit<Tema, "ilustracion">> = {
  "SECOP:C1": { estilo: "cartel", papel: "#dfeaf3", fondo: cuadricula("rgba(31,78,140,.16)"), gira: false, resalta: "#ffd83d", seccion: A },
  "SECOP:C2": { estilo: "tabloide", papel: "#f6dfd8", fondo: puntos("rgba(196,39,29,.13)"), gira: false, resalta: "#ffd83d", seccion: R },
  "SECOP:C3": { estilo: "expediente", papel: "#e2efe2", fondo: franjas("rgba(47,122,74,.12)"), gira: false, resalta: "#ffe14d", seccion: V },
  "SECOP:C4": { estilo: "pizarra", papel: "#1f2d27", fondo: cuadricula("rgba(255,255,255,.05)"), gira: false, resalta: "#ff9f80", seccion: T },
  "SECOP:C5": { estilo: "noticiero", papel: "#dfe6f2", fondo: franjas("rgba(31,78,140,.08)"), gira: false, resalta: "#ffe14d", seccion: "#c4271d" },
  PANORAMA: { estilo: "expediente", papel: "#e8e4dc", fondo: cuadricula("rgba(0,0,0,.07)"), gira: false, resalta: "#ffe14d", seccion: T },
  RECHAZO: { estilo: "tabloide", papel: "#efe4cc", fondo: rayos(), gira: true, resalta: "#ffe14d", seccion: R },
  SOBREGIRO: { estilo: "pizarra", papel: "#f5dcc8", fondo: franjas("rgba(196,39,29,.1)"), gira: false, resalta: "#ffe14d", seccion: R },
  DESBLOQUEO: { estilo: "cartel", papel: "#dcefe0", fondo: puntos("rgba(47,122,74,.14)"), gira: false, resalta: "#ffe14d", seccion: V },
  ADICION: { estilo: "periodico", papel: "#e3f0dc", fondo: rayos("rgba(255,255,255,.6)"), gira: true, resalta: "#ffe14d", seccion: V },
  REDUCCION: { estilo: "cartel", papel: "#f1e0d6", fondo: ondas("rgba(196,39,29,.12)"), gira: false, resalta: "#ffe14d", seccion: R },
  RESUMEN: { estilo: "expediente", papel: "#e4e6ee", fondo: cuadricula("rgba(31,78,140,.1)"), gira: false, resalta: "#ffe14d", seccion: A },
};

// Lo que cambia cada estilo sobre la plantilla base (plantilla-papel.ts), como CSS con el prefijo .v-<estilo>.
export const CSS_ESTILOS = `
  .v-cartel .sombra { filter: none; }
  .v-cartel .tira, .v-cartel .recibo, .v-cartel .columna, .v-cartel .ficha { clip-path: none !important; border: 7px solid #161412;
    border-radius: 22px; box-shadow: 16px 16px 0 #161412; transform: none; background-image: none; }
  .v-cartel .tira { background: var(--amarillo); } .v-cartel .marcador { background-image: none; }
  .v-cartel .titular { font-family: Inter, sans-serif; font-weight: 900; letter-spacing: -.03em; }
  .v-cartel .ficha { background: #fff; padding-left: 46px; } .v-cartel .ficha p { font-family: Inter, sans-serif; font-weight: 800; line-height: 1.2; }
  .v-cartel .seccion { border-radius: 40px; transform: none; }
  .v-cartel .pasos { flex-direction: column; gap: 14px; } .v-cartel .paso { display: flex; align-items: center; gap: 22px; text-align: left; padding: 12px 22px; border-width: 5px; border-radius: 16px; }
  .v-cartel .paso .ico { width: 84px; height: 84px; margin: 0; flex: none; } .v-cartel .paso .num { position: static; flex: none; }
  .v-cartel .heroe { width: 340px; height: 340px; }

  .v-tabloide #e1 .pie { order: -1; justify-content: center; margin: 0 0 10px; } .v-tabloide #e1 .seccion { order: -2; }
  .v-tabloide .heroe { width: 380px; height: 380px; }
  .v-tabloide .tira { clip-path: none !important; background: var(--rojo); margin: 0 -64px; padding: 40px 64px 44px; transform: rotate(-2deg); }
  .v-tabloide .titular { color: #fff; font-family: Inter, sans-serif; font-weight: 900; text-transform: uppercase; letter-spacing: -.02em; }
  .v-tabloide .marcador { background-image: linear-gradient(transparent 62%, rgba(0,0,0,.35) 62%, rgba(0,0,0,.35) 92%, transparent 92%); }
  .v-tabloide .bajada { color: #fff; border-color: #fff; }
  .v-tabloide .recibo { clip-path: none !important; background: var(--amarillo); border: 8px solid #161412; }
  .v-tabloide .cifra { color: var(--rojo); }
  .v-tabloide #e1 .sello { position: absolute; right: 20px; top: 40px; }

  .v-expediente .tira, .v-expediente .recibo, .v-expediente .columna { clip-path: none !important; background: #e8cf98; border-radius: 0 14px 14px 14px;
    position: relative; margin-top: 46px; box-shadow: inset 0 0 0 3px rgba(90,60,10,.35); }
  .v-expediente .tira::before, .v-expediente .recibo::before, .v-expediente .columna::before { content: "EXPEDIENTE"; position: absolute; top: -46px; left: 0;
    background: #e8cf98; padding: 8px 30px; border-radius: 14px 14px 0 0; font-family: "Special Elite", monospace; font-size: 26px; letter-spacing: .1em; }
  .v-expediente .titular, .v-expediente .frase { font-family: "Special Elite", monospace; font-weight: 400; letter-spacing: -.01em; }
  .v-expediente .titular { font-size: 76px !important; line-height: 1.12; }
  .v-expediente .marcador { background-image: linear-gradient(transparent 86%, var(--rojo) 86%, var(--rojo) 96%, transparent 96%); }
  .v-expediente .ficha { transform: rotate(-1.5deg); }
  .v-expediente .heroe { transform: rotate(-6deg); }

  .v-pizarra { --tinta: #f3efe3; }
  .v-pizarra #cabezote { background: rgba(0,0,0,.25); }
  .v-pizarra .sombra { filter: none; }
  .v-pizarra .tira, .v-pizarra .recibo, .v-pizarra .columna, .v-pizarra .ficha, .v-pizarra .comparar, .v-pizarra .paso, .v-pizarra .glosa, .v-pizarra .objeto, .v-pizarra .nota {
    clip-path: none !important; background: rgba(255,255,255,.06) !important; background-image: none !important; border: 4px dashed rgba(243,239,227,.55); border-radius: 12px; box-shadow: none; transform: none; color: #f3efe3; }
  .v-pizarra .titular, .v-pizarra .cifra, .v-pizarra .frase { font-family: "Special Elite", monospace; font-weight: 400; }
  .v-pizarra .titular { font-size: 82px !important; }
  .v-pizarra .marcador { background-image: linear-gradient(transparent 80%, #ffd83d 80%, #ffd83d 90%, transparent 90%); }
  .v-pizarra .riel { background: rgba(255,255,255,.12); } .v-pizarra .filas .puntos { border-color: rgba(255,255,255,.3); }
  .v-pizarra .ficha { padding-left: 46px; } .v-pizarra .glosa .gq, .v-pizarra .objeto .oq { color: #ffd83d; }
  .v-pizarra .seccion { background: #ffd83d; color: #161412; }
  .v-pizarra .heroe { filter: drop-shadow(0 0 0 #fff) drop-shadow(0 0 14px rgba(255,255,255,.35)); }
  .v-pizarra .quien { color: #ffd83d; }
`;
// Encabezado propio de cada estilo (el periódico conserva su cabezote «Boletín del gasto»).
export function encabezado(e: Estilo, x: { caso: string; fecha: string }): string {
  if (e === "cartel") return `<p class="cab cab-cartel">Control Previo<span>te lo explica</span></p>`;
  if (e === "tabloide") return `<p class="cab cab-tabloide">¡Ojo al gasto!</p>`;
  if (e === "expediente") return `<p class="cab cab-exp">Caso ${x.caso}<span>${x.fecha}</span></p>`;
  if (e === "pizarra") return `<p class="cab cab-piz">La lección de hoy</p>`;
  if (e === "noticiero") return `<p class="cab cab-tv"><b>● En vivo</b>Control Previo · Noticias</p>`;
  return "";
}
export const CSS_ENCABEZADOS = `
  .v-cartel #cabezote, .v-tabloide #cabezote, .v-expediente #cabezote, .v-pizarra #cabezote, .v-noticiero #cabezote { display: none; }
  .cab { position: absolute; z-index: 3; font-family: Inter, sans-serif; font-weight: 900; }
  .cab-cartel { top: 150px; left: 64px; background: var(--amarillo); border: 7px solid #161412; border-radius: 60px; padding: 14px 40px;
    font-size: 54px; text-transform: uppercase; box-shadow: 10px 10px 0 #161412; transform: rotate(-3deg); }
  .cab-cartel span { display: block; font-size: 26px; letter-spacing: .1em; }
  .cab-tabloide { top: 130px; left: 0; right: 0; text-align: center; background: #161412; color: #fff; font-size: 104px; text-transform: uppercase;
    letter-spacing: -.02em; padding: 18px 0 22px; border-bottom: 14px solid var(--rojo); }
  .cab-exp { top: 160px; right: 70px; border: 8px solid var(--rojo); color: var(--rojo); padding: 12px 30px; font-family: "Special Elite", monospace;
    font-weight: 400; font-size: 44px; transform: rotate(4deg); text-align: right; mix-blend-mode: multiply; }
  .cab-exp span { display: block; font-size: 26px; }
  .cab-piz { top: 150px; left: 0; right: 0; text-align: center; color: #f3efe3; font-family: "Special Elite", monospace; font-weight: 400; font-size: 76px;
    text-decoration: underline wavy #ffd83d 6px; text-underline-offset: 18px; }
  .cab-tv { top: 140px; left: 64px; right: 64px; background: #0f2a52; color: #fff; font-size: 40px; padding: 18px 26px; text-transform: uppercase;
    letter-spacing: .04em; display: flex; gap: 24px; align-items: center; border-radius: 6px; }
  .cab-tv b { background: var(--rojo); padding: 6px 16px; border-radius: 4px; }
  #ticker { position: absolute; left: 0; right: 0; bottom: 70px; height: 92px; background: var(--rojo); color: #fff; overflow: hidden; z-index: 3;
    border-top: 6px solid #0f2a52; display: flex; align-items: center; }
  #ticker span { white-space: nowrap; font-family: Inter, sans-serif; font-weight: 900; font-size: 42px; text-transform: uppercase; letter-spacing: .02em; padding-left: 40px; }

  /* Distribución distinta por estilo */
  .v-tabloide .escena { top: 420px; justify-content: flex-start; }
  .v-pizarra .escena { text-align: center; } .v-pizarra .escena > .seccion { align-self: center; }
  .v-pizarra #e1 .pie { justify-content: center; flex-direction: column; gap: 20px; }
  .v-pizarra .filas div { text-align: left; }
  .v-cartel .escena { top: 380px; }
  .v-expediente .escena { top: 380px; }
  .v-noticiero .escena { top: 300px; }
  .v-noticiero .tira, .v-noticiero .recibo, .v-noticiero .columna, .v-noticiero .ficha { clip-path: none !important; background: #fff; border-left: 18px solid #0f2a52;
    border-radius: 4px; box-shadow: 0 18px 40px rgba(15,42,82,.25); transform: none; background-image: none; }
  .v-noticiero .sombra { filter: none; }
  .v-noticiero .titular { font-family: Inter, sans-serif; font-weight: 900; letter-spacing: -.02em; }
  .v-noticiero .ficha { padding-left: 46px; } .v-noticiero .ficha p { font-family: Inter, sans-serif; font-weight: 700; line-height: 1.25; font-size: 50px; }
  .v-noticiero .seccion { transform: none; border-radius: 4px; }
  .v-noticiero #e1 .pie { flex-direction: row-reverse; }

  /* Subtítulos por estilo */
  .v-cartel .bloque { font-size: 76px; -webkit-text-stroke: 14px #161412; }
  .v-tabloide #subs { top: 1560px; } .v-tabloide .bloque { background: #161412; -webkit-text-stroke: 0; font-size: 64px; text-transform: uppercase; }
  .v-expediente .bloque { font-family: "Special Elite", monospace; font-weight: 400; -webkit-text-stroke: 10px #5a420c; }
  .v-pizarra .bloque { font-family: "Special Elite", monospace; font-weight: 400; -webkit-text-stroke: 0; text-shadow: 0 0 12px rgba(255,255,255,.35); }
  .v-noticiero #subs { top: 1490px; } .v-noticiero .bloque { background: #0f2a52; -webkit-text-stroke: 0; font-size: 58px; justify-content: flex-start; padding: 0 30px; border-left: 14px solid var(--rojo); }
`;

// Cómo entra cada escena según el estilo (vars de GSAP).
export const ENTRADA: Record<Estilo, string> = {
  periodico: "{ opacity: 0, y: 90, rotation: R }",
  cartel: "{ opacity: 0, scale: 0.6, rotation: 0 }",
  tabloide: "{ opacity: 0, x: -700, rotation: 0 }",
  expediente: "{ opacity: 0, x: 500, rotation: 6 }",
  pizarra: "{ opacity: 0, y: 0, rotation: 0, filter: 'blur(12px)' }",
  noticiero: "{ opacity: 0, y: 260, rotation: 0 }",
};

export function temaDe(d: Datos): Tema {
  const clave = d.tipo === "SECOP" ? `SECOP:${d.regla}` : d.tipo;
  const t = TEMAS[clave] ?? TEMAS.RECHAZO;
  const ilustracion = ILUSTRACION[d.tipo === "SECOP" ? d.regla : d.tipo] ?? ILUSTRACION.RECHAZO;
  return { ...t, ilustracion };
}
