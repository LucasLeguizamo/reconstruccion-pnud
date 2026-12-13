// «Tigre Vigía»: presentador de las píldoras (ADR 0009, «Presentador»). Puro: devuelve HTML, CSS y líneas de GSAP.
// Es un personaje dibujado aquí (SVG propio, sin fotos ni marcas de terceros) y no imita a ninguna persona real.
// Se sienta en un lugar distinto según el estilo de la noticia (tema.ts) y mueve la mandíbula con la voz:
//   1. con la envolvente de volumen de la voz grabada (`boca`, la calcula quien tiene el MP3 y ffmpeg), o
//   2. con los tiempos por carácter de ElevenLabs (abre en las vocales, cierra en consonantes y pausas), o
//   3. sin ninguno de los dos, con un vaivén genérico mientras dura la voz.
// Sin voz, el tigre está pero no habla.
import { PAPEL } from "./config.ts";
import type { Estilo } from "./tema.ts";
import type { Tiempos } from "./voz.ts";

/** Apertura de la boca en el tiempo: [segundo, 0..1]. */
export type Boca = [number, number][];

type Lugar = { escena_top: number; mira: number; lema: string; css: string };

// Dónde se sienta el tigre en cada estilo. escena_top está en px «con zoom» (la tarjeta se reduce para dejarle espacio).
export const LUGAR: Record<Estilo, Lugar> = {
  periodico: { escena_top: 556, mira: -7, lema: "Control Previo · Noticias del gasto", css: `
    #root #subs { top: 1240px; left: 24px; right: 470px; }` },
  tabloide: { escena_top: 556, mira: -7, lema: "Control Previo · Noticias del gasto", css: `
    #root #subs { top: 1240px; left: 24px; right: 470px; } .v-tabloide .bloque { font-size: 54px; }` },
  cartel: { escena_top: 556, mira: -7, lema: "Te cuenta la compra pública", css: `
    #tigre { left: 10px; bottom: 150px; } #tigre svg { transform: scaleX(-1); }
    #escritorio { text-align: right; background: linear-gradient(180deg, #b3261e 0%, #6e120d 100%); border-top-color: #ffd83d; }
    #escritorio .linea { background: #ffd83d; } #escritorio span { color: #fff; }
    #escritorio .micro { right: auto; left: 470px; }
    #root #subs { top: 1240px; left: 500px; right: 24px; }` },
  expediente: { escena_top: 556, mira: 0, lema: "Abrimos el expediente", css: `
    #tigre { left: 275px; }
    #escritorio { padding: 22px 40px; background: linear-gradient(180deg, #e2c07a 0%, #b08a42 100%); border-top-color: #5a420c; color: #2b1d0a; }
    #escritorio .linea { background: repeating-linear-gradient(90deg, #5a420c 0 40px, transparent 40px 60px); height: 8px; }
    #escritorio b { font-size: 38px; } #escritorio span { font-size: 24px; color: #5a3a0c; } #escritorio .micro { right: 170px; }
    #root #subs { top: 1700px; left: 40px; right: 40px; }` },
  pizarra: { escena_top: 556, mira: -7, lema: "La lección del gasto", css: `
    #tigre { left: 470px; bottom: -60px; width: 640px; height: 810px; }
    #escritorio { background: none; border: none; box-shadow: none; height: auto; left: 50px; right: auto; bottom: 120px; padding: 0; }
    #escritorio .linea, #escritorio .micro { display: none; }
    #escritorio b { font-family: "Special Elite", monospace; font-weight: 400; font-size: 66px; color: #fff; text-shadow: 0 0 12px rgba(255,255,255,.35); }
    #escritorio span { font-family: "Special Elite", monospace; font-weight: 400; color: #ffd83d; font-size: 36px; }
    #root #subs { top: 1240px; left: 24px; right: 560px; }` },
  noticiero: { escena_top: 417, mira: 7, lema: "Corresponsal del gasto", css: `
    #tigre { left: 40px; bottom: 196px; width: 440px; height: 557px; overflow: hidden; border: 8px solid #fff; border-radius: 12px;
      background: radial-gradient(circle at 50% 35%, #2c5fa8 0%, #0f2a52 75%); box-shadow: 0 14px 30px rgba(0,0,0,.35); }
    #tigre::before { content: "● EN VIVO"; position: absolute; top: 14px; left: 14px; z-index: 2; background: #c4271d; color: #fff;
      font: 900 28px Inter, sans-serif; padding: 6px 14px; border-radius: 4px; }
    #tigre svg { position: relative; top: 30px; }
    #escritorio { left: 500px; right: 40px; bottom: 330px; height: auto; padding: 24px 30px; background: #0f2a52; border-top: none;
      border-left: 14px solid #c4271d; }
    #escritorio .linea, #escritorio .micro { display: none; }
    #escritorio b { font-size: 54px; } #escritorio span { font-size: 28px; }
    #root #subs { top: 1170px; left: 500px; right: 24px; height: 260px; }` },
};

const ojo = (lado: "I" | "D") => {
  const almendra = lado === "I"
    ? "M192 272 C208 248 246 246 270 268 C252 288 214 292 192 272 Z"
    : "M408 272 C392 248 354 246 330 268 C348 288 386 292 408 272 Z";
  const cx = lado === "I" ? 234 : 366;
  return `<clipPath id="clip${lado}"><path d="${almendra}"/></clipPath>
    <path d="${almendra}" fill="#140c08" stroke="#140c08" stroke-width="9" stroke-linejoin="round"/>
    <g clip-path="url(#clip${lado})"><circle cx="${cx}" cy="270" r="19" fill="url(#iris)"/>
     <g class="pupila"><ellipse cx="${cx}" cy="270" rx="6" ry="10" fill="#050302"/><circle cx="${cx + 6}" cy="263" r="3.5" fill="#fff" opacity=".9"/></g>
     <path class="parpado" d="M180 160 H420 V230 H180 Z" fill="#c9681f"/></g>`;
};

const OREJA = `<path d="M118 205 C92 128 128 62 192 72 C232 80 246 122 240 152 Z" fill="url(#pelo)" stroke="#2a1a10" stroke-width="4"/>
     <path d="M140 182 C130 132 156 100 190 106 C214 112 221 136 214 156 Z" fill="#f4ece0" filter="url(#pelaje)"/>
     <path d="M122 152 C116 110 140 80 178 72 C152 96 142 122 142 165 Z" fill="#160e0a"/>`;

const SVG = `<svg viewBox="0 0 600 760" width="100%" height="100%">
   <defs>
    <radialGradient id="pelo" cx="50%" cy="38%" r="62%"><stop offset="0" stop-color="#f5a64d"/><stop offset=".55" stop-color="#e2781f"/><stop offset="1" stop-color="#9c4210"/></radialGradient>
    <radialGradient id="iris" cx="45%" cy="40%" r="60%"><stop offset="0" stop-color="#ffe08a"/><stop offset=".6" stop-color="#dc9a1e"/><stop offset="1" stop-color="#7a4a0c"/></radialGradient>
    <linearGradient id="saco" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b4066"/><stop offset="1" stop-color="#0f1726"/></linearGradient>
    <linearGradient id="blanco" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf1"/><stop offset="1" stop-color="#e6d8c2"/></linearGradient>
    <filter id="pelaje" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".9 .05" numOctaves="2" seed="3" result="r"/><feDisplacementMap in="SourceGraphic" in2="r" scale="9"/></filter>
    <filter id="sombraT"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-opacity=".35"/></filter>
   </defs>
   <g id="cuerpo">
    <path d="M70 760 C80 640 160 585 300 578 C440 585 520 640 530 760 Z" fill="url(#pelo)" filter="url(#pelaje)"/>
    <path d="M225 585 C250 660 350 660 375 585 C365 700 235 700 225 585 Z" fill="url(#blanco)" filter="url(#pelaje)"/>
    <path d="M40 760 C55 660 130 610 215 598 L300 730 L385 598 C470 610 545 660 560 760 Z" fill="url(#saco)"/>
    <path d="M215 598 L262 690 L240 700 L300 730 Z M385 598 L338 690 L360 700 L300 730 Z" fill="#0b1220" opacity=".7"/>
    <path d="M286 640 L314 640 L322 760 L278 760 Z" fill="#a8261c"/><path d="M280 618 L320 618 L314 642 L286 642 Z" fill="#8e1f17"/>
    <circle cx="452" cy="668" r="15" fill="#d8c27a" stroke="#6b5a20" stroke-width="3"/>
   </g>
   <g id="cabeza" filter="url(#sombraT)">
    <g id="orejaI">${OREJA}</g>
    <g id="orejaD"><g transform="translate(600 0) scale(-1 1)">${OREJA}</g></g>
    <path d="M300 95 C390 95 455 135 480 200 C495 240 500 280 515 300 L548 330 L512 346 L556 380 L506 393 L538 432 L488 433 L506 472 L455 462 C420 505 360 525 300 528 C240 525 180 505 145 462 L94 472 L112 433 L62 432 L94 393 L44 380 L88 346 L52 330 L85 300 C100 280 105 240 120 200 C145 135 210 95 300 95 Z" fill="url(#pelo)" filter="url(#pelaje)"/>
    <path d="M175 330 C200 360 240 380 300 382 C360 380 400 360 425 330 C470 360 492 420 456 462 C420 505 360 522 300 524 C240 522 180 505 144 462 C108 420 130 360 175 330 Z" fill="url(#blanco)" filter="url(#pelaje)"/>
    <ellipse cx="226" cy="226" rx="34" ry="15" transform="rotate(-14 226 226)" fill="#fbf3e6" filter="url(#pelaje)"/>
    <ellipse cx="374" cy="226" rx="34" ry="15" transform="rotate(14 374 226)" fill="#fbf3e6" filter="url(#pelaje)"/>
    <path d="M272 245 C282 300 282 340 270 372 L330 372 C318 340 318 300 328 245 Z" fill="#f2a95a" opacity=".75"/>
    <g fill="#150d09" filter="url(#pelaje)">
     <path d="M300 104 C290 140 294 168 300 192 C306 168 310 140 300 104 Z"/>
     <path d="M260 114 C248 145 256 172 270 194 C268 168 272 140 260 114 Z"/><path d="M340 114 C352 145 344 172 330 194 C332 168 328 140 340 114 Z"/>
     <path d="M222 132 C206 158 212 182 232 198 C226 176 228 154 222 132 Z"/><path d="M378 132 C394 158 388 182 368 198 C374 176 372 154 378 132 Z"/>
     <path d="M190 150 C178 165 180 180 192 192 C190 178 192 164 190 150 Z"/><path d="M410 150 C422 165 420 180 408 192 C410 178 408 164 410 150 Z"/>
     <path d="M118 236 C160 246 182 260 198 282 C172 272 146 268 114 268 Z"/><path d="M482 236 C440 246 418 260 402 282 C428 272 454 268 486 268 Z"/>
     <path d="M116 290 C150 296 174 308 188 324 C162 318 140 314 108 316 Z"/><path d="M484 290 C450 296 426 308 412 324 C438 318 460 314 492 316 Z"/>
     <path d="M88 360 C120 365 142 376 152 398 C130 390 110 386 82 390 Z"/><path d="M512 360 C480 365 458 376 448 398 C470 390 490 386 518 390 Z"/>
     <path d="M100 420 C125 425 140 434 148 450 C130 444 115 442 96 444 Z"/><path d="M500 420 C475 425 460 434 452 450 C470 444 485 442 504 444 Z"/>
    </g>
    ${ojo("I")}${ojo("D")}
    <path d="M190 268 C178 262 172 254 168 246 M410 268 C422 262 428 254 432 246" stroke="#150d09" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M238 426 C270 440 330 440 362 426 C364 456 340 478 300 480 C260 478 236 456 238 426 Z" fill="#3b0b0e"/>
    <ellipse cx="300" cy="468" rx="30" ry="12" fill="#c75468"/>
    <path d="M256 428 L268 428 L262 462 Z M332 428 L344 428 L338 462 Z" fill="#fbf6ea" stroke="#3b0b0e" stroke-width="1.5"/>
    <g id="mandibula">
     <path d="M244 430 C266 444 334 444 356 430 C366 456 346 486 300 490 C254 486 234 456 244 430 Z" fill="url(#blanco)" filter="url(#pelaje)"/>
     <path d="M248 433 C272 446 328 446 352 433" stroke="#150d09" stroke-width="5" fill="none" stroke-linecap="round"/>
     <path d="M270 436 L278 436 L274 422 Z M322 436 L330 436 L326 422 Z" fill="#fbf6ea"/>
    </g>
    <path d="M300 394 C280 378 238 384 230 412 C226 440 262 452 300 434 C338 452 374 440 370 412 C362 384 320 378 300 394 Z" fill="#fbf6ec" filter="url(#pelaje)"/>
    <g fill="#2a1a12"><circle cx="254" cy="408" r="3.2"/><circle cx="266" cy="420" r="3.2"/><circle cx="248" cy="424" r="3.2"/><circle cx="346" cy="408" r="3.2"/><circle cx="334" cy="420" r="3.2"/><circle cx="352" cy="424" r="3.2"/></g>
    <path d="M300 392 L300 424 M300 424 C285 440 262 442 244 432 M300 424 C315 440 338 442 356 432" stroke="#150d09" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="M266 352 C284 343 316 343 334 352 C332 372 313 388 300 393 C287 388 268 372 266 352 Z" fill="#c4766c" stroke="#150d09" stroke-width="4"/>
    <path d="M282 356 C290 352 310 352 318 356" stroke="#e7a49a" stroke-width="4" fill="none" stroke-linecap="round"/>
    <g id="bigotes" stroke="#fffdf6" stroke-width="2.4" stroke-linecap="round" opacity=".95">
     <path d="M232 408 Q170 392 96 384"/><path d="M230 418 Q160 418 88 424"/><path d="M234 428 Q170 444 104 466"/>
     <path d="M368 408 Q430 392 504 384"/><path d="M370 418 Q440 418 512 424"/><path d="M366 428 Q430 444 496 466"/>
    </g>
   </g>
  </svg>`;

const MICRO = `<svg class="micro" viewBox="0 0 60 160"><rect x="27" y="60" width="6" height="90" fill="#222"/><rect x="10" y="148" width="40" height="10" rx="4" fill="#111"/><rect x="14" y="4" width="32" height="62" rx="16" fill="#3a3a3a" stroke="#111" stroke-width="3"/><path d="M18 20 H42 M18 30 H42 M18 40 H42 M18 50 H42" stroke="#666" stroke-width="2"/></svg>`;

/** Marcado del tigre y su escritorio (va dentro de un clip de la plantilla). */
export const htmlTigre = (estilo: Estilo) =>
  `<div id="tigre">${SVG}</div><div id="escritorio"><div class="linea"></div><b>${PAPEL.presentador_nombre}</b><span>${LUGAR[estilo].lema}</span>${MICRO}</div>`;

/** CSS del tigre para un estilo: la tarjeta se reduce y el tigre ocupa la parte de abajo. */
export const cssTigre = (estilo: Estilo) => `
  #root .escena { zoom: ${PAPEL.presentador_zoom_escena}; top: ${LUGAR[estilo].escena_top}px !important; left: 89px; right: 89px; }
  #root #subs { width: auto; z-index: 22; }
  #c-subs { z-index: 22; }
  #tigre { position: absolute; left: 540px; bottom: 250px; width: 530px; height: 671px; z-index: 19; }
  #escritorio { position: absolute; left: -20px; right: -20px; bottom: -10px; height: 300px; z-index: 21;
    background: linear-gradient(180deg, #2a3550 0%, #121a2b 60%, #0a0f1a 100%); border-top: 6px solid #d4a017;
    box-shadow: 0 -18px 40px rgba(0,0,0,.35); padding: 46px 70px; color: #fff; font-family: Inter, sans-serif; }
  #escritorio .linea { position: absolute; left: 0; right: 0; top: 0; height: 14px; background: linear-gradient(90deg, #c4271d, #e2781f); }
  #escritorio b { display: block; font-size: 72px; font-weight: 900; text-transform: uppercase; letter-spacing: .02em; line-height: 1; }
  #escritorio span { font-size: 32px; font-weight: 800; color: #ffd83d; }
  #escritorio .micro { position: absolute; right: 70px; top: -150px; width: 54px; height: 150px; }
  ${LUGAR[estilo].css}
`;

const ABRE: Record<string, number> = { a: 1, á: 1, o: 0.9, ó: 0.9, e: 0.75, é: 0.75, i: 0.5, í: 0.5, u: 0.5, ú: 0.5, ü: 0.5 };

/** Boca desde los tiempos por carácter: abre en vocales, casi cierra en consonantes, cierra en espacios y signos. */
export function bocaDesdeTiempos(t: Tiempos): Boca {
  return t.caracteres.map((c, i): [number, number] => {
    const k = c.toLowerCase();
    return [t.inicio[i], ABRE[k] ?? (/[a-zñ]/.test(k) ? 0.2 : 0)];
  });
}

/** Boca desde la salida de ffmpeg `astats` + `ametadata=print` (RMS en dB por ventana): −40 dB cerrada, −18 dB abierta. */
export function bocaDesdeAstats(texto: string): Boca {
  return [...texto.matchAll(/pts_time:([\d.]+)\s+lavfi\.astats\.Overall\.RMS_level=(-?[\d.]+|-?inf)/g)]
    .map(([, s, db]) => [Number(s), db.includes("inf") ? 0 : Math.max(0, Math.min(1, (Number(db) + 40) / 22))]);
}

/** Sin tiempos ni envolvente: vaivén de habla genérico mientras dura la voz. */
export function bocaGenerica(voz_s: number): Boca {
  const b: Boca = [];
  for (let s = 0, k = 0; s < voz_s; s += 0.13, k++) b.push([Math.round(s * 100) / 100, k % 2 ? 0.1 : 0.45 + ((k * 37) % 50) / 100]);
  b.push([voz_s, 0]);
  return b;
}

const r = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Líneas de GSAP del tigre: entrada, respiración, parpadeo, orejas, mirada a la tarjeta en cada escena y la mandíbula. */
export function jsTigre(estilo: Estilo, D: number, inicios: number[], boca: Boca): string[] {
  const js: string[] = [
    `tl.fromTo("#escritorio", { y: 320 }, { y: 0, duration: 0.4, ease: "power3.out" }, 0);`,
    `tl.fromTo("#tigre", { y: 700 }, { y: 0, duration: 0.55, ease: "back.out(1.3)" }, 0.12);`,
    `tl.to("#cuerpo", { scaleY: 1.018, svgOrigin: "300 760", duration: 1.5, ease: "sine.inOut", yoyo: true, repeat: ${Math.max(0, Math.floor(D / 1.5) - 1)} }, 0);`,
    `tl.to("#bigotes", { y: -2, duration: 0.25, yoyo: true, repeat: ${Math.max(0, Math.floor(D / 0.25) - 4)}, ease: "sine.inOut" }, 0.5);`,
    `tl.set("#cabeza", { svgOrigin: "300 520" }, 0);`,
  ];
  // Mandíbula: suavizada, de 0 a 34 px.
  let suave = 0;
  boca.forEach(([s, a], i) => {
    suave = suave * 0.35 + a * 0.65;
    const dur = Math.max(0.04, Math.min(0.09, (boca[i + 1]?.[0] ?? s + 0.09) - s));
    js.push(`tl.to("#mandibula", { y: ${r(suave * 34, 1)}, duration: ${r(dur, 3)}, ease: "none" }, ${r(s, 3)});`);
  });
  js.push(`tl.to("#mandibula", { y: 0, duration: 0.12 }, ${r(Math.min(D - 0.15, (boca.at(-1)?.[0] ?? 0) + 0.1), 3)});`);
  // Cabeza: giros y asentimientos que siguen la energía de la frase.
  let semilla = 7;
  const azar = () => (semilla = (semilla * 9301 + 49297) % 233280) / 233280;
  for (let s = 0.6; s < D - 0.4; s += 0.45) {
    const tramo = boca.filter(([t]) => t >= s && t < s + 0.45);
    const e = tramo.reduce((m, [, a]) => m + a, 0) / Math.max(1, tramo.length);
    js.push(`tl.to("#cabeza", { rotation: ${r((azar() - 0.5) * 7)}, y: ${r(e * 10 - 2, 1)}, x: ${r((azar() - 0.5) * 8, 1)}, duration: 0.42, ease: "sine.inOut" }, ${r(s)});`);
  }
  for (let s = 1.9; s < D - 0.3; s += 2.9) {
    js.push(`tl.to(".parpado", { y: 70, duration: 0.07, ease: "none" }, ${r(s)}); tl.to(".parpado", { y: 0, duration: 0.09, ease: "none" }, ${r(s + 0.1)});`);
  }
  for (let s = 3.2; s < D - 0.3; s += 4.6) {
    js.push(`tl.to("#orejaI", { rotation: -12, svgOrigin: "190 200", duration: 0.08, yoyo: true, repeat: 1 }, ${r(s)});`,
      `tl.to("#orejaD", { rotation: 12, svgOrigin: "410 200", duration: 0.08, yoyo: true, repeat: 1 }, ${r(s + 0.12)});`);
  }
  // En cada escena mira la tarjeta y la cámara se le acerca un poco.
  for (const s of [0.9, ...inicios.slice(1).map((x) => x + 0.06)]) {
    js.push(`tl.to(".pupila", { x: ${LUGAR[estilo].mira}, y: -3, duration: 0.15 }, ${r(s)}); tl.to(".pupila", { x: 0, y: 0, duration: 0.2 }, ${r(s + 1.1)});`,
      `tl.to("#tigre", { scale: 1.04, transformOrigin: "50% 100%", duration: 0.25, ease: "power2.out" }, ${r(s)}); tl.to("#tigre", { scale: 1, duration: 0.6, ease: "sine.inOut" }, ${r(s + 0.4)});`);
  }
  return js;
}
