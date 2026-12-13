// Plantilla «periódico de papel» de las píldoras (vertical 9:16 para redes). Pura: devuelve el HTML de HyperFrames.
// Estilo de explicador en collage: papel con grano, cabezote de periódico, tiras rasgadas, marcador, sellos, recibo y
// ficha. Todo dibujado aquí (CSS y SVG propios): sin fotos ni imágenes de terceros.
// Cuatro escenas que siguen el guion de la voz (guion.ts): hook (titular) → cifra → regla → cierre (frase y fuente).
// Las cifras vienen de `Datos` y entran directo; el texto de Claude entra escapado y ya verificado (ADR 0004).
// Con voz (ADR 0009): las escenas cambian cuando la voz empieza cada parte y hay subtítulos palabra por palabra.
// Todo el contenido queda dentro de la franja que no tapan las apps (168–1330 px de alto).
import { PAPEL, PILDORA } from "./config.ts";
import { RUBRO_CLARO, type Datos } from "./hechos.ts";
import { partesGuion } from "./guion.ts";
import { bloquesDe, duracionPapel, iniciosEscenas, palabrasDe } from "./escenas.ts";
import type { TextoClaude } from "./verificar.ts";
import type { Tiempos } from "./voz.ts";

export type VozPapel = { src: string; duracion_s: number; tiempos?: Tiempos };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const SECCION: Record<Datos["tipo"], string> = {
  RECHAZO: "El control actuó", SOBREGIRO: "Rubro bloqueado", DESBLOQUEO: "Rubro reabierto",
  ADICION: "Entraron recursos", REDUCCION: "Bajó el presupuesto", RESUMEN: "Resumen del día",
  SECOP: "Lupa a SECOP", PANORAMA: "Contratos de urgencia",
};
const SELLO: Record<Datos["tipo"], string> = {
  RECHAZO: "Detenido", SOBREGIRO: "Bloqueado", DESBLOQUEO: "Reabierto",
  ADICION: "Verificado", REDUCCION: "Recorte", RESUMEN: "Al día",
  SECOP: "Para revisar", PANORAMA: "En SECOP",
};

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** «2026-08-12» → «12 de agosto de 2026». Si no tiene esa forma, se devuelve tal cual. */
export const fechaLarga = (f: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f);
  return m && MESES[Number(m[2]) - 1] ? `${Number(m[3])} de ${MESES[Number(m[2]) - 1]} de ${m[1]}` : f;
};

// Borde rasgado: polígono con dientes irregulares arriba y abajo. Determinista (misma semilla, mismo borde).
export function rasgado(semilla: number, paso = 4): string {
  let x = semilla * 9301 + 49297;
  const azar = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  const arriba: string[] = [], abajo: string[] = [];
  for (let p = 0; p <= 100; p += paso) {
    arriba.push(`${p}% ${(azar() * 4).toFixed(1)}%`);
    abajo.push(`${100 - p}% ${(96 + azar() * 4).toFixed(1)}%`);
  }
  return `polygon(${[...arriba, ...abajo].join(", ")})`;
}

// Borde inferior en zigzag de recibo.
const ZIGZAG = `polygon(0 0, 100% 0, 100% 96%, ${Array.from({ length: 21 }, (_, i) => `${100 - i * 5}% ${i % 2 ? 100 : 96}%`).join(", ")}, 0 96%)`;

// Ícono recortado por rubro (SVG propio, 100×100). Lo que no está en la lista lleva un billete.
const ICONO: Record<string, string> = {
  AGUA: `<path d="M50 6 C50 6 16 50 16 66 A34 34 0 0 0 84 66 C84 50 50 6 50 6Z" fill="#2f7fd1"/><path d="M34 66 A16 16 0 0 0 50 82" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round"/>`,
  ALB: `<polygon points="50,10 96,88 4,88" fill="#e0773b"/><polygon points="50,44 66,88 34,88" fill="#7a3510"/>`,
  SAL: `<rect x="36" y="10" width="28" height="80" rx="4" fill="#d33b3b"/><rect x="10" y="36" width="80" height="28" rx="4" fill="#d33b3b"/>`,
  ALI: `<path d="M8 48 H92 A42 42 0 0 1 8 48Z" fill="#e2b13c"/><path d="M36 38 C30 30 42 24 36 14 M52 38 C46 30 58 24 52 14 M68 38 C62 30 74 24 68 14" stroke="#7a5a10" stroke-width="5" fill="none" stroke-linecap="round"/>`,
  LOG: `<rect x="6" y="30" width="56" height="40" rx="4" fill="#3f8f5b"/><path d="M62 42 H80 L94 58 V70 H62Z" fill="#2c6b42"/><circle cx="26" cy="76" r="10" fill="#222"/><circle cx="78" cy="76" r="10" fill="#222"/>`,
  RES: `<path d="M30 46 V32 A20 20 0 0 1 70 32 V46" stroke="#555" stroke-width="10" fill="none"/><rect x="18" y="44" width="64" height="48" rx="8" fill="#c99a2e"/><circle cx="50" cy="66" r="7" fill="#5a420c"/>`,
};
const BILLETE = `<rect x="4" y="22" width="92" height="56" rx="6" fill="#5aa36a"/><circle cx="50" cy="50" r="16" fill="#cfe8cf"/><rect x="12" y="30" width="14" height="8" fill="#cfe8cf"/><rect x="74" y="62" width="14" height="8" fill="#cfe8cf"/>`;
const icono = (rubro: string, clase: string) =>
  `<div class="recorte ${clase}"><svg viewBox="0 0 100 100" width="100%" height="100%">${ICONO[rubro] ?? BILLETE}</svg></div>`;

// Tamaño de la cifra para que quepa en una línea del recibo (≈ 840 px útiles).
export const tamCifraPapel = (cifra: string) => Math.min(190, Math.floor(840 / (Math.max(cifra.length, 1) * 0.62)));

// Tamaño del titular grande según su largo: corto y enorme para que pegue; largo, más chico para que quepa.
export const tamTitular = (s: string) => (s.length <= 36 ? 104 : s.length <= 52 ? 90 : 78);

/** Duración del video con esta plantilla (con o sin voz). */
export const duracionVideoPapel = (voz?: VozPapel) => duracionPapel(voz?.duracion_s);

export function htmlPapel(d: Datos, t: TextoClaude, voz?: VozPapel): string {
  const { ancho: W, alto: H } = PILDORA;
  const D = duracionPapel(voz?.duracion_s);
  const partes = voz ? partesGuion(d, t) : ["", "", "", ""];
  const inicios = iniciosEscenas(partes, voz?.tiempos, voz?.duracion_s);
  const bloques = voz?.tiempos ? bloquesDe(palabrasDe(voz.tiempos)) : [];
  const rubro = d.rubro ? (d.rubro === "GLOBAL" ? "todo el presupuesto" : RUBRO_CLARO[d.rubro] ?? d.rubro.toLowerCase()) : "";
  const fecha = fechaLarga(d.fecha);
  const clip = (id: string, cuerpo: string) => `<div id="${id}" class="clip" data-start="0" data-duration="${D}">${cuerpo}</div>`;

  const lineas = d.lineas.length
    ? `<dl class="lineas">${d.lineas.map((l) => `<div><dt>${esc(l.texto)}</dt><dd>${esc(l.cifra)}</dd></div>`).join("")}</dl>`
    : "";
  // Filas del tiquete: solo texto del código (estado, regla, rubro, fecha; en SECOP, las del contrato), nada de Claude.
  const filas = (d.filas ?? [
    ["Estado", SELLO[d.tipo]], d.nombre_regla && d.tipo !== "RESUMEN" ? ["Regla", d.nombre_regla] : null,
    rubro ? ["Rubro", rubro] : null, ["Fecha", fecha],
  ].filter((f): f is [string, string] => !!f))
    .map(([k, v], i) => `<div><dt>${esc(k)}</dt><span class="puntos"></span><dd${i === 0 ? ' class="rojo"' : ""}>${esc(v)}</dd></div>`).join("");
  const subs = bloques
    .map((b, i) => `<p class="bloque" id="sb${i}">${b.palabras.map((p, j) => `<span id="sb${i}w${j}">${esc(p.texto)}</span>`).join(" ")}</p>`)
    .join("");

  // Línea de tiempo: entra cada escena, sale antes de la siguiente; detalles propios de cada una.
  const fin = (i: number) => (i + 1 < inicios.length ? inicios[i + 1] : D);
  const js: string[] = [];
  inicios.forEach((s, i) => {
    js.push(`tl.fromTo("#e${i + 1}", { opacity: 0, y: 90, rotation: ${i % 2 ? 2.5 : -2.5} }, { opacity: 1, y: 0, rotation: 0, duration: 0.5, ease: "back.out(1.5)" }, ${s});`);
    if (i + 1 < inicios.length) js.push(`tl.to("#e${i + 1}", { opacity: 0, y: -70, duration: 0.3, ease: "power2.in" }, ${Math.max(s + 0.6, fin(i) - 0.3)});`);
  });
  const [s1, s2, s3, s4] = inicios;
  js.push(
    `tl.fromTo("#e1 .marcador", { backgroundSize: "0% 100%" }, { backgroundSize: "100% 100%", duration: 0.8, ease: "power2.out" }, ${s1 + 0.4});`,
    `tl.fromTo("#e1 .bajada", { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.4 }, ${s1 + 1.4});`,
    `tl.fromTo("#e1 .sello", { opacity: 0, scale: 2.6 }, { opacity: 0.92, scale: 1, duration: 0.25, ease: "power4.in" }, ${s1 + 1.1});`,
    `tl.fromTo("#e1 .icono", { opacity: 0, scale: 0.4, rotation: -20 }, { opacity: 1, scale: 1, rotation: 8, duration: 0.5, ease: "back.out(2)" }, ${s1 + 0.6});`,
    `tl.fromTo("#e2 .cifra", { opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1, duration: 0.5, ease: "back.out(1.8)" }, ${s2 + 0.3});`,
    `tl.fromTo("#e2 .filas > div", { opacity: 0, x: -30 }, { opacity: 1, x: 0, duration: 0.25, stagger: 0.12 }, ${s2 + 0.8});`,
    `tl.fromTo("#e2 .icono", { opacity: 0, x: 120, rotation: 30 }, { opacity: 1, x: 0, rotation: -10, duration: 0.5, ease: "back.out(1.6)" }, ${s2 + 0.6});`,
    `tl.fromTo("#e3 .subrayado path", { strokeDashoffset: 900 }, { strokeDashoffset: 0, duration: 0.7, ease: "power2.out" }, ${s3 + 0.7});`,
    `tl.fromTo("#e4 .insignia", { opacity: 0, scale: 0.6, rotation: -14 }, { opacity: 1, scale: 1, rotation: -6, duration: 0.4, ease: "back.out(2)" }, ${s4 + 0.9});`,
    `tl.fromTo("#rayos", { rotation: 0 }, { rotation: 14, duration: ${D}, ease: "none" }, 0);`,
  );
  bloques.forEach((b, i) => {
    js.push(`tl.set("#sb${i}", { opacity: 1 }, ${b.inicio}); tl.set("#sb${i}", { opacity: 0 }, ${b.fin});`);
    b.palabras.forEach((p, j) => js.push(`tl.set("#sb${i}w${j}", { color: "#ffd83d" }, ${p.inicio}); tl.set("#sb${i}w${j}", { color: "#ffffff" }, ${p.fin});`));
  });

  const ruido = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='320' height='320'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .32 0 0 0 0 .26 0 0 0 0 .16 0 0 0 .22 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")`;

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${W}, height=${H}" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700;900&family=Special+Elite&family=Inter:wght@800;900&display=block" rel="stylesheet" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
  :root { --papel: #efe4cc; --tinta: #161412; --rojo: #c4271d; --azul: #1f4e8c; --amarillo: #ffe14d; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: var(--papel); }
  #root { width: 100%; height: 100%; position: relative; color: var(--tinta); font-family: "Playfair Display", Georgia, serif;
    background-color: var(--papel); background-image: ${ruido}, radial-gradient(ellipse at 50% 40%, transparent 55%, rgba(60,40,10,.28) 100%); }
  #rayos { position: absolute; left: -40%; top: -20%; width: 180%; height: 140%; opacity: .55;
    background: repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,.55) 0deg 7deg, rgba(0,0,0,0) 7deg 14deg); }
  .clip { position: absolute; inset: 0; }

  /* Cabezote fijo */
  #cabezote { position: absolute; top: 172px; left: 70px; right: 70px; text-align: center; border-top: 9px double var(--tinta);
    border-bottom: 3px solid var(--tinta); padding: 10px 0 12px; background: rgba(239,228,204,.85); }
  #cabezote h2 { font-size: 76px; font-weight: 900; letter-spacing: .02em; text-transform: uppercase; line-height: 1; }
  #cabezote p { font-family: "Special Elite", monospace; font-size: 27px; display: flex; justify-content: space-between;
    border-top: 1px solid var(--tinta); margin-top: 10px; padding-top: 8px; }

  .escena { position: absolute; top: 400px; left: 64px; right: 64px; height: 740px; opacity: 0;
    display: flex; flex-direction: column; justify-content: safe center; }
  .escena > .seccion { align-self: flex-start; }
  .sombra { filter: drop-shadow(10px 12px 0 rgba(0,0,0,.22)); }
  .recorte { position: absolute; width: 210px; height: 210px; filter: drop-shadow(0 0 0 #fff) drop-shadow(7px 9px 0 rgba(0,0,0,.25)); }
  .recorte svg { filter: drop-shadow(0 0 6px #fff) drop-shadow(0 0 3px #fff); }

  /* Escena 1: hook */
  .seccion { display: inline-block; background: var(--tinta); color: #fff; font-family: Inter, sans-serif; font-weight: 900;
    font-size: 32px; letter-spacing: .12em; text-transform: uppercase; padding: 12px 22px; transform: rotate(-2deg); margin-bottom: 26px; }
  .tira { background: #fbf7ee; padding: 56px 50px 62px; }
  .titular { font-size: 100px; font-weight: 900; line-height: 1.04; letter-spacing: -.015em; }
  .bajada { font-size: 40px; font-weight: 700; font-style: italic; line-height: 1.2; margin-top: 26px; padding-top: 20px; border-top: 3px solid var(--tinta); }
  .marcador { background-image: linear-gradient(transparent 58%, var(--amarillo) 58%, var(--amarillo) 92%, transparent 92%);
    background-repeat: no-repeat; background-size: 0% 100%; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  .sello { position: absolute; right: 10px; bottom: 40px; border: 9px solid var(--rojo); color: var(--rojo); padding: 8px 26px;
    font-family: Inter, sans-serif; font-weight: 900; font-size: 64px; letter-spacing: .1em; text-transform: uppercase;
    transform: rotate(-11deg); border-radius: 10px; mix-blend-mode: multiply; opacity: 0; }
  #e1 .pie { display: flex; justify-content: space-between; align-items: center; margin-top: 18px; padding: 0 10px; }
  #e1 .pie .recorte { position: relative; width: 170px; height: 170px; }
  #e1 .pie .sello { position: relative; right: auto; bottom: auto; }

  /* Escena 2: la cifra en un recibo */
  .recibo { background: #fffdf8; padding: 46px 50px 90px; }
  .maquina { font-family: "Special Elite", monospace; font-size: 34px; letter-spacing: .06em; }
  .recibo .maquina:first-child { text-align: center; border-bottom: 3px dashed #999; padding-bottom: 18px; margin-bottom: 26px; }
  .cifra { font-weight: 900; line-height: 1; letter-spacing: -.03em; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .etiqueta { margin-top: 14px; font-size: 42px; }
  .filas { margin-top: 30px; border-top: 3px dashed #999; padding-top: 18px; font-family: "Special Elite", monospace; font-size: 32px; }
  .filas div { display: flex; gap: 12px; padding: 6px 0; }
  .filas dt { flex: none; }
  .filas dt::after { content: ""; }
  .filas .puntos { flex: 1; border-bottom: 3px dotted #aaa; margin-bottom: 10px; }
  .filas dd { flex: none; font-weight: 700; max-width: 62%; text-align: right; }
  .filas .rojo { color: var(--rojo); }
  .lineas { margin-top: 26px; font-family: "Special Elite", monospace; font-size: 30px; display: flex; flex-direction: column; gap: 8px; }
  .lineas div { display: flex; justify-content: space-between; border-bottom: 2px dotted #888; padding-bottom: 6px; }
  .chips { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 30px; }
  .chip { font-family: Inter, sans-serif; font-weight: 800; font-size: 28px; background: var(--azul); color: #fff; padding: 8px 18px; border-radius: 6px; }
  #e2 .icono { right: -14px; top: 10px; width: 170px; height: 170px; }

  /* Escena 3: la regla en una ficha */
  .ficha { background-color: #fff3a8; background-image: linear-gradient(90deg, transparent 88px, rgba(196,39,29,.55) 88px, rgba(196,39,29,.55) 92px, transparent 92px),
    repeating-linear-gradient(transparent 0 78px, rgba(31,78,140,.28) 78px 80px); padding: 40px 46px 60px 120px; transform: rotate(1.2deg); }
  .ficha h3 { font-family: Inter, sans-serif; font-weight: 900; font-size: 34px; letter-spacing: .12em; text-transform: uppercase; }
  .ficha h3 span { font-family: "Special Elite", monospace; letter-spacing: 0; text-transform: none; font-weight: 400; margin-left: 12px; color: var(--rojo); }
  .ficha { min-height: 560px; }
  .ficha p { font-family: "Special Elite", monospace; font-size: 62px; line-height: 80px; margin-top: 34px; }
  .subrayado { display: block; margin-top: 10px; }
  .subrayado path { stroke: var(--rojo); stroke-width: 9; fill: none; stroke-linecap: round; stroke-dasharray: 900; }

  /* Escena 4: cierre tipo recorte de periódico */
  .columna { background: #fbf7ee; padding: 60px 50px 64px; }
  .columna .nota { font-size: 34px; font-style: italic; margin-top: 26px; padding: 14px 18px; background: #f3e3a0; border-left: 8px solid var(--rojo); }
  .columna .frase { font-size: 68px; line-height: 1.18; font-weight: 700; }
  .columna .frase::first-letter { float: left; font-size: 150px; line-height: .8; font-weight: 900; margin: 8px 14px 0 0; color: var(--rojo); }
  .fuente { font-family: "Special Elite", monospace; font-size: 28px; margin-top: 34px; border-top: 2px solid var(--tinta); padding-top: 14px; }
  .insignia { align-self: flex-end; margin: -30px 20px 0 0; position: relative; background: var(--azul); color: #fff; font-family: Inter, sans-serif;
    font-weight: 900; font-size: 34px; letter-spacing: .1em; text-transform: uppercase; padding: 16px 26px; border: 5px solid #fff;
    box-shadow: 8px 10px 0 rgba(0,0,0,.25); transform: rotate(-6deg); opacity: 0; text-align: center; line-height: 1.15; font-size: 40px; }
  .insignia small { display: block; font-size: 22px; letter-spacing: .04em; font-weight: 800; text-transform: none; }

  /* Subtítulos (solo con voz) */
  #subs { position: absolute; top: 1160px; left: 60px; right: 60px; height: 160px; }
  .bloque { position: absolute; inset: 0; display: flex; flex-wrap: wrap; justify-content: center; align-content: center; gap: 0 18px;
    font-family: Inter, sans-serif; font-weight: 900; font-size: 70px; line-height: 1.1; color: #fff; text-align: center; opacity: 0;
    -webkit-text-stroke: 12px var(--tinta); paint-order: stroke fill; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${D}" data-width="${W}" data-height="${H}">
  ${clip("c-rayos", `<div id="rayos"></div>`)}
  ${clip("c-cabezote", `<header id="cabezote"><h2>${esc(PAPEL.cabezote)}</h2><p><span>${esc(PAPEL.edicion)}</span><span>${esc(fecha)}</span></p></header>`)}
  ${clip("c-e1", `<section class="escena" id="e1">
    <p class="seccion">${esc(SECCION[d.tipo])}</p>
    <div class="sombra"><div class="tira" style="clip-path:${rasgado(1)}"><h1 class="titular" style="font-size:${tamTitular(d.hook || t.titular)}px"><span class="marcador">${esc(d.hook || t.titular)}</span></h1>${d.hook ? `<p class="bajada">${esc(t.titular)}</p>` : ""}</div></div>
    <div class="pie">${icono(d.rubro, "icono")}<p class="sello">${esc(SELLO[d.tipo])}</p></div>
  </section>`)}
  ${clip("c-e2", `<section class="escena" id="e2">
    <div class="sombra"><div class="recibo" style="clip-path:${ZIGZAG}">
      <p class="maquina">— La cifra —</p>
      <p class="cifra" style="font-size:${tamCifraPapel(d.cifra)}px">${esc(d.cifra)}</p>
      <p class="etiqueta maquina">${esc(d.etiqueta_cifra)}</p>
      ${lineas}
      <dl class="filas">${filas}</dl>
    </div></div>
    ${icono(d.rubro, "icono")}
  </section>`)}
  ${clip("c-e3", `<section class="escena" id="e3">
    <div class="sombra"><div class="ficha">
      <h3>${d.tipo === "SECOP" ? "La señal" : d.tipo === "PANORAMA" ? "Cómo funciona" : d.regla ? "La regla" : "Qué cambia"}${d.nombre_regla ? `<span>${esc(d.nombre_regla)}</span>` : ""}</h3>
      <p>${esc(t.regla_en_claro)}</p>
      <svg class="subrayado" width="640" height="40" viewBox="0 0 640 40"><path d="M6 26 C120 6 220 34 330 18 S520 8 634 24" /></svg>
    </div></div>
  </section>`)}
  ${clip("c-e4", `<section class="escena" id="e4">
    <div class="sombra"><div class="columna" style="clip-path:${rasgado(4, 5)}">
      <p class="frase">${esc(t.frase)}</p>
      ${d.nota ? `<p class="nota">${esc(d.nota)}</p>` : ""}
      <p class="fuente">Fuente: ${d.pie_fuente ? esc(d.pie_fuente) : `libro público de la emergencia · ${esc(PILDORA.sello)}`}</p>
    </div></div>
    <p class="insignia">Control Previo<small>Revisa el expediente completo</small></p>
  </section>`)}
  ${bloques.length ? clip("c-subs", `<div id="subs">${subs}</div>`) : ""}
  ${voz ? `<audio id="voz" src="${esc(voz.src)}" data-start="0" data-duration="${D}" data-volume="1"></audio>` : ""}
</div>
<script>
  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({ paused: true });
  ${js.join("\n  ")}
  tl.set({}, {}, ${D});
  window.__timelines["main"] = tl;
  tl.seek(0);
  // Vista previa en el navegador (HyperFrames no pasa parámetros): ?t=segundos muestra ese instante; ?play la reproduce.
  const q = new URLSearchParams(location.search);
  if (q.has("t")) tl.seek(Number(q.get("t")));
  if (q.has("play")) tl.play(0);
</script>
</body>
</html>
`;
}
