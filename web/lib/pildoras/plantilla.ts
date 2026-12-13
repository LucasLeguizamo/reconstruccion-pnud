// Plantilla HyperFrames de una píldora: HTML que se renderiza a MP4 vertical. Pura (devuelve el HTML).
// Las cifras vienen de `Datos` y entran aquí directo; el texto de Claude entra escapado y ya verificado.
// Accesible sin sonido: todo es texto en pantalla, blanco sobre azul noche (contraste > 15:1), cifra en ámbar
// (> 10:1), nada debajo de 28 px, y todo dentro de la franja que no tapan las apps (168–1330 px de alto).
import { PILDORA, VOZ } from "./config.ts";
import type { Datos } from "./hechos.ts";
import type { TextoClaude } from "./verificar.ts";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const KICKER: Record<Datos["tipo"], string> = {
  RECHAZO: "El control actuó", SOBREGIRO: "Rubro bloqueado", DESBLOQUEO: "Rubro reabierto",
  ADICION: "Entraron recursos", REDUCCION: "Bajó el presupuesto", RESUMEN: "Resumen del día", SECOP: "Lupa a SECOP", PANORAMA: "Contratos de urgencia",
};

// Tamaño de la cifra para que quepa en una línea del ancho útil (90 % del cuadro).
export const tamCifra = (cifra: string) => Math.min(180, Math.floor((PILDORA.ancho * 0.78) / (Math.max(cifra.length, 1) * 0.6)));

// Voz en off (ADR 0009): archivo dentro del proyecto de render y su duración. Sin voz, el video dura PILDORA.duracion_s.
export type Audio = { src: string; duracion_s: number };

// Con voz, el video dura lo que la voz más un margen, nunca menos que la píldora muda ni más que el tope.
export const duracionVideo = (audio?: Audio) =>
  audio ? Math.min(VOZ.duracion_max_s, Math.max(PILDORA.duracion_s, Math.ceil(audio.duracion_s + VOZ.margen_final_s))) : PILDORA.duracion_s;

export function htmlPildora(d: Datos, t: TextoClaude, audio?: Audio): string {
  const { ancho: W, alto: H } = PILDORA;
  const D = duracionVideo(audio);
  const clip = (id: string, cuerpo: string) => `<div id="${id}" class="clip" data-start="0" data-duration="${D}"><div class="in">${cuerpo}</div></div>`;
  const lineas = d.lineas.length
    ? clip("b-lineas", `<dl class="lineas">${d.lineas.map((l) => `<div><dt>${esc(l.texto)}</dt><dd>${esc(l.cifra)}</dd></div>`).join("")}</dl>`)
    : "";
  const regla = d.regla ? `<span class="codigo">${esc(d.nombre_regla)}</span>` : "";
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${W}, height=${H}" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
  :root { --fondo: #0a1c33; --tinta: #ffffff; --suave: #c9d6e8; --cifra: #ffd24d; --borde: #4da3ff; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: var(--fondo); }
  #root { width: 100%; height: 100%; position: relative; font-family: Inter, sans-serif; color: var(--tinta);
    background: linear-gradient(170deg, #0b3a6b 0%, var(--fondo) 45%, var(--fondo) 100%); }
  #pila { position: absolute; left: 110px; right: 110px; top: 250px; display: flex; flex-direction: column; gap: 30px; }
  .kicker { font-size: 30px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--suave); }
  .titular { font-size: 64px; font-weight: 900; line-height: 1.08; letter-spacing: -0.02em; }
  .cifra { font-weight: 900; color: var(--cifra); line-height: 1; letter-spacing: -0.03em; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .etiqueta { font-size: 40px; font-weight: 700; margin-top: 12px; }
  .lineas { display: flex; flex-direction: column; gap: 8px; font-size: 32px; }
  .lineas div { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid rgba(255,255,255,0.18); padding-bottom: 8px; }
  .lineas dd { font-weight: 700; font-variant-numeric: tabular-nums; }
  .regla { border-left: 10px solid var(--borde); padding: 8px 0 8px 28px; }
  .regla .rotulo { font-size: 30px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--suave); }
  .regla .codigo { margin-left: 12px; color: var(--tinta); }
  .regla p { font-size: 38px; line-height: 1.2; margin-top: 8px; }
  .frase { font-size: 38px; line-height: 1.25; color: var(--tinta); }
  #b-sello { position: absolute; left: 110px; right: 110px; top: 1250px; }
  .sello { font-size: 30px; font-weight: 700; color: var(--suave); border-top: 2px solid rgba(255,255,255,0.3); padding-top: 18px;
    display: flex; justify-content: space-between; gap: 24px; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${D}" data-width="${W}" data-height="${H}">
  <div id="pila">
    ${clip("b-kicker", `<p class="kicker">${esc(KICKER[d.tipo])} · ${esc(d.fecha)}</p>`)}
    ${clip("b-titular", `<h1 class="titular">${esc(t.titular)}</h1>`)}
    ${clip("b-cifra", `<p class="cifra" style="font-size:${tamCifra(d.cifra)}px">${esc(d.cifra)}</p><p class="etiqueta">${esc(d.etiqueta_cifra)}</p>`)}
    ${lineas}
    ${clip("b-regla", `<div class="regla"><p class="rotulo">La regla${regla}</p><p>${esc(t.regla_en_claro)}</p></div>`)}
    ${clip("b-frase", `<p class="frase">${esc(t.frase)}</p>`)}
  </div>
  ${clip("b-sello", `<p class="sello"><span>${esc(PILDORA.sello)}</span><span>${esc(d.emergencia_id)}</span></p>`)}
  ${audio ? `<audio id="voz" src="${esc(audio.src)}" data-start="0" data-duration="${D}" data-volume="1"></audio>` : ""}
</div>
<script>
  const tl = gsap.timeline({ paused: true });
  const entra = (sel, t) => tl.fromTo(sel, { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.5, ease: "power3.out" }, t);
  tl.fromTo("#b-cifra .in", { opacity: 0, scale: 0.86, transformOrigin: "left center" }, { opacity: 1, scale: 1, duration: 0.6, ease: "back.out(1.6)" }, 0.5);
  ${d.lineas.length ? 'entra("#b-lineas .in", 1.3);' : ""}
  entra("#b-regla .in", ${d.lineas.length ? 2.1 : 1.5});
  entra("#b-frase .in", ${d.lineas.length ? 3.0 : 2.6});
  tl.set({}, {}, ${D});
  window.__timelines["main"] = tl;
  tl.seek(0);
</script>
</body>
</html>
`;
}
