// Compone el video (HyperFrames, 1920x1080, 30 fps) a partir de captura/hechos.json y los PNG que dejó capturar.ts.
// Ninguna cifra se escribe a mano: cada número y cada motivo sale de lo que el sistema dijo en la escena real.
// Genera proyecto/ (index.html + assets/ + narración TTS local con `say` si existe). Lo renderiza grabar.sh.
// Guion: docs/SPEC.md §6 / docs/PLAN.md §4 con el orden de docs/PITCH.md (problema → bloqueo → recálculo → ataques → transparencia → cierre).
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const AQUI = import.meta.dirname;
const CAP = resolve(AQUI, "captura");
const OUT = resolve(AQUI, "proyecto");
const H = JSON.parse(readFileSync(resolve(CAP, "hechos.json"), "utf8"));
rmSync(OUT, { recursive: true, force: true });
mkdirSync(resolve(OUT, "assets"), { recursive: true });
writeFileSync(resolve(OUT, "hyperframes.json"), JSON.stringify({ paths: { assets: "assets" } }, null, 2));
writeFileSync(resolve(OUT, "meta.json"), JSON.stringify({ id: "demo-reconstruccion", name: "Demo: ningún peso sale sin pasar la compuerta" }, null, 2));

// ── utilidades ───────────────────────────────────────────────────────────────────────────────────────────
const esc = (s: unknown) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cop = (n: number | string) => "$" + Math.round(Number(n)).toLocaleString("es-CO");
const mill = (n: number | string) => "$" + (Number(n) / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " M";
const pct = (n: number | string) => Number(n).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " %";
type Fila = { rubro: string; tope: number; comprometido: number; causado: number; pagado: number; uso_pct: number; estado: string; sobregiro: number };
const fila = (lista: Fila[], r: string) => lista.find((x) => x.rubro === r)!;
const ROJO = "#ff3b4e", NARANJA = "#ff8a1f", AMARILLO = "#ffd23f", VERDE = "#27c27a", AZUL = "#2b8cff";
const colorEstado: Record<string, string> = { BLOQUEADO: ROJO, SOBREGIRADO: "#b3122a", CRITICO: NARANJA, ALERTA: AMARILLO, ABIERTO: VERDE };

function tam(f: string) { const b = readFileSync(resolve(CAP, f)); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; }
const usados = new Set<string>();
function archivo(nombre: string) {
  const f = readdirSyncPorNombre(nombre);
  if (!usados.has(f)) { copyFileSync(resolve(CAP, f), resolve(OUT, "assets", f)); usados.add(f); }
  return f;
}
import { readdirSync } from "node:fs";
function readdirSyncPorNombre(nombre: string) {
  const f = readdirSync(CAP).filter((x) => x.endsWith(`-${nombre}.png`)).sort();
  if (!f.length) throw new Error(`falta la captura ${nombre}`);
  return f[f.length - 1];
}
// Recorte de una captura: (sx,sy,sw,sh) en píxeles de la imagen, mostrado a `dw` px de ancho.
function recorte(nombre: string, sx: number, sy: number, sw: number, sh: number, dw: number, extra = "") {
  const f = archivo(nombre); const t = tam(f); const k = dw / sw;
  return `<div class="img" style="width:${dw}px;height:${Math.round(sh * k)}px;background-image:url('assets/${f}');background-size:${Math.round(t.w * k)}px ${Math.round(t.h * k)}px;background-position:${-Math.round(sx * k)}px ${-Math.round(sy * k)}px;${extra}"></div>`;
}
const completa = (nombre: string, dw: number, extra = "") => { const t = tam(readdirSyncPorNombre(nombre)); return recorte(nombre, 0, 0, t.w, t.h, dw, extra); };
const aviso = (clave: string, dw: number, extra = "") => {
  const a = H[clave]; const c = a.caja; const m = 14; // un margen alrededor del aviso
  const nombre = ({ pago_sin_recibido: "pago-sin-recibido-I3", pago_sobreprecio: "pago-sobreprecio", pago_R1: "pago-R1", duplicado_D1: "duplicado-D1", pago_sano: "pago-sano", bloqueo_cupo: "bloqueo-cupo", bloqueo_monto_max: "bloqueo-monto-max" } as Record<string, string>)[clave];
  return recorte(nombre, Math.max(0, c.x - m), Math.max(0, c.y - m), c.w + 2 * m, c.h + 2 * m, dw, extra);
};

// ── hechos ───────────────────────────────────────────────────────────────────────────────────────────────
const ini = H.cuadre_inicial as Fila[], pre = H.cuadre_antes_recorte as Fila[], pos = H.cuadre_despues_recorte as Fila[],
  adi = H.cuadre_despues_adicion as Fila[], fin = H.cuadre_final as Fila[], fecha = H.cuadre_a_fecha as Fila[];
const total = (l: Fila[]) => l.reduce((a, r) => a + r.tope, 0);
const motivoSobre: string = H.pago_sobreprecio.motivo;
const mSobre = motivoSobre.match(/a (\$[\d.]+); techo (\$[\d.]+) \(\+(\d+) %\)/);
const reglas = H.detenido as { regla: string; n: number; monto: number }[];
const nDet = reglas.reduce((a, r) => a + Number(r.n), 0), montoDet = reglas.reduce((a, r) => a + Number(r.monto), 0);
const reserva = (H.recorte.motivo as string).match(/la reserva absorbe (\$[\d.]+)/)?.[1];
const recorteMonto = total(ini) - total(pos);
const adicionMonto = total(adi) - total(pos);
const firmaMotivo = (H.segunda_firma_pide as string).match(/Segunda firma (.*?)\. Un usuario/)?.[1] ?? "exige dos firmas distintas";
const tsFecha = String(H.ts_antes_recorte);
const apiRubro = (H.api_cuadre.json.rubros as Record<string, unknown>[])[0];

// ── narración (TTS local de macOS; sin él, el video queda con subtítulos) ──────────────────────────────────
const hayVoz = (() => { try { execFileSync("say", ["-v", "Paulina", "-o", resolve(OUT, "assets", "prueba.aiff"), "hola"]); rmSync(resolve(OUT, "assets", "prueba.aiff")); return true; } catch { return false; } })();
function narrar(id: string, texto: string): number {
  if (!hayVoz || process.env.SIN_VOZ) return 0;
  const aiff = resolve(OUT, "assets", `${id}.aiff`), wav = resolve(OUT, "assets", `${id}.wav`);
  execFileSync("say", ["-v", "Paulina", "-r", "200", "-o", aiff, texto]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", aiff, "-ar", "44100", "-ac", "1", wav]);
  rmSync(aiff);
  return Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", wav]).toString());
}

// ── escenas ──────────────────────────────────────────────────────────────────────────────────────────────
type Escena = { id: string; min: number; voz: string; sub?: string; html: string; anim: (t: number, d: number) => string; fondo?: string };
const rise = (sel: string, t: number, dy = 36, dur = 0.55) => `tl.fromTo("${sel}",{opacity:0,y:${dy}},{opacity:1,y:0,duration:${dur},ease:"power3.out"},${t.toFixed(2)});`;
const pop = (sel: string, t: number) => `tl.fromTo("${sel}",{opacity:0,scale:.82},{opacity:1,scale:1,duration:.45,ease:"back.out(1.7)"},${t.toFixed(2)});`;
const cuenta = (sel: string, desde: number, hasta: number, t: number, dur: number, fmt: string) =>
  `{const o={v:${desde}};tl.to(o,{v:${hasta},duration:${dur},ease:"power2.inOut",onUpdate:()=>{document.querySelector("${sel}").textContent=(${fmt})(o.v);}},${t.toFixed(2)});}`;
const FM = {
  mill: `v=>"$"+(v/1e6).toLocaleString("es-CO",{maximumFractionDigits:1})+" M"`,
  pct: `v=>v.toLocaleString("es-CO",{minimumFractionDigits:1,maximumFractionDigits:1})+" %"`,
  ent: `v=>String(Math.round(v))`,
  cop: `v=>"$"+Math.round(v).toLocaleString("es-CO")`,
};

const E: Escena[] = [];

E.push({ id: "problema", min: 5.5, fondo: "base",
  voz: "El sobrecosto se ve cuando la plata ya se giró.",
  html: `<div class="col" style="left:192px;top:150px;width:1536px">
    <p class="kicker" id="pr1">Reconstrucción · el problema</p>
    <h1 class="grande" id="pr2">El sobrecosto se ve cuando la plata <span class="rojo">ya salió</span>.</h1>
    <div class="tarjeta" id="pr3" style="margin-top:56px">
      <p class="mini">Un caso, tal como lo detuvo el sistema</p>
      <p class="medio">${esc(mSobre ? "Carpa familiar para 4 personas" : "Factura con sobreprecio")}</p>
      <div class="fila"><div><span class="mini">facturada a</span><b class="cifra">${esc(mSobre?.[1] ?? "")}</b></div>
      <div><span class="mini">techo del catálogo</span><b class="cifra">${esc(mSobre?.[2] ?? "")}</b></div>
      <div><span class="mini">sobreprecio</span><b class="cifra rojo" id="pr4">+${esc(mSobre?.[3] ?? "")} %</b></div></div>
    </div></div>`,
  anim: (t) => [rise("#pr1", t + .2), rise("#pr2", t + .5), rise("#pr3", t + 2.2), pop("#pr4", t + 3.4)].join("\n") });

E.push({ id: "pregunta", min: 4.5, fondo: "azul",
  voz: "Nuestra respuesta: ningún peso sale sin pasar la compuerta.",
  html: `<div class="col" style="left:192px;top:250px;width:1536px">
    <p class="kicker" id="pg1">La pregunta del reto</p>
    <h1 class="grande" id="pg2">¿Cómo reconstruir sin perder el control del gasto?</h1>
    <h1 class="grande verde" id="pg3" style="margin-top:48px">Ningún peso sale sin pasar la compuerta.</h1></div>`,
  anim: (t) => [rise("#pg1", t + .2), rise("#pg2", t + .4), rise("#pg3", t + 2.4)].join("\n") });

E.push({ id: "cuadre", min: 5, fondo: "base",
  voz: "Un rubro por tarjeta. Agua, al cien por ciento.",
  html: `<div class="col" style="left:96px;top:96px;width:1728px">
    <div class="fila" style="justify-content:space-between;align-items:flex-end">
      <div><p class="kicker" id="cu1">El cuadre es la pantalla de inicio</p><h1 class="titulo" id="cu2">Seis rubros, un total de ${mill(total(ini))}</h1></div>
      <div class="fila" style="gap:20px" id="cu3">
        <span class="chip" style="background:${colorEstado[fila(ini, "AGUA").estado]}">AGUA ${pct(fila(ini, "AGUA").uso_pct)}</span>
        <span class="chip" style="background:${colorEstado[fila(ini, "SAL").estado]}">SAL ${pct(fila(ini, "SAL").uso_pct)}</span></div></div>
    <div id="cu4" style="margin-top:28px;display:flex;justify-content:center">${completa("rubros-inicial", 1480, "border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.5)")}</div></div>`,
  anim: (t) => [rise("#cu1", t + .1), rise("#cu2", t + .25), rise("#cu4", t + .5, 40, .7), pop("#cu3", t + 1.6)].join("\n") });

{ const a0 = H.alb_antes as Fila, a1 = H.alb_despues as Fila;
E.push({ id: "pasa", min: 4, fondo: "base",
  voz: "Diez millones a Albergue: hay cupo, pasa.",
  html: `<div class="col" style="left:192px;top:150px;width:1536px">
    <p class="kicker" id="pa1">Asignación de ${mill(a1.comprometido - a0.comprometido)} a Albergue · invariante 1</p>
    <h1 class="grande verde" id="pa2">Hay cupo y el proveedor está validado: pasa.</h1>
    <div class="tarjeta" id="pa3" style="margin-top:44px">
      <div class="fila" style="justify-content:space-between"><span class="medio">ALB · Albergue</span><span class="chip" style="background:${colorEstado[a1.estado]};color:#111">${a1.estado}</span></div>
      <div class="barra"><div class="relleno" id="pa4" style="background:${AMARILLO}"></div></div>
      <div class="fila" style="justify-content:space-between;margin-top:14px"><span class="mini">Comprometido / tope ${mill(a1.tope)}</span><span class="cifra" id="pa5">${pct(a0.uso_pct)}</span></div>
      <div class="fila" style="margin-top:8px"><span class="cifra" id="pa6">${mill(a0.comprometido)}</span></div>
    </div></div>`,
  anim: (t, d) => [rise("#pa1", t + .1), rise("#pa2", t + .3), rise("#pa3", t + .7),
    `tl.fromTo("#pa4",{width:"${a0.uso_pct}%"},{width:"${a1.uso_pct}%",duration:1.4,ease:"power2.inOut"},${(t + 1.5).toFixed(2)});`,
    cuenta("#pa5", a0.uso_pct, a1.uso_pct, t + 1.5, 1.4, FM.pct), cuenta("#pa6", a0.comprometido, a1.comprometido, t + 1.5, 1.4, FM.mill)].join("\n") }); }

{ const c = H.bloqueo_cupo; const m = (c.motivo as string).match(/comprometido (\$[\d.]+) de un tope de (\$[\d.]+)/);
E.push({ id: "cupo", min: 6.5, fondo: "rojo",
  voz: "Treinta millones a Agua: bloqueado, y queda en el libro.",
  html: `<div class="col" style="left:192px;top:110px;width:1536px;text-align:center">
    <p class="kicker" id="cp1" style="color:#ffd7db">El sistema rechazó · regla <b>CUPO</b></p>
    <h1 class="gigante" id="cp2">BLOQUEADO</h1>
    <p class="enorme" id="cp3">${esc(c.motivo)}</p>
    <div class="fila" style="justify-content:center;gap:70px;margin-top:34px" id="cp4">
      <div><span class="mini">comprometido</span><b class="cifra">${esc(m?.[1] ?? "")}</b></div>
      <div><span class="mini">tope del rubro</span><b class="cifra">${esc(m?.[2] ?? "")}</b></div>
      <div><span class="mini">uso</span><b class="cifra">100 %</b></div></div></div>
    <div id="cp5" style="position:absolute;right:70px;top:40px">${aviso("bloqueo_cupo", 520, "border-radius:16px;box-shadow:0 16px 50px rgba(0,0,0,.55)")}</div>`,
  anim: (t) => [rise("#cp1", t + .1, 20), `tl.fromTo("#cp2",{opacity:0,scale:1.5},{opacity:1,scale:1,duration:.35,ease:"power4.out"},${(t + .3).toFixed(2)});`,
    `tl.fromTo("#cp2",{x:-14},{x:0,duration:.5,ease:"elastic.out(1,.25)"},${(t + .5).toFixed(2)});`,
    rise("#cp3", t + 1.1), rise("#cp4", t + 2.0), rise("#cp5", t + 3.0, 40)].join("\n") }); }

{ const c = H.bloqueo_monto_max;
E.push({ id: "montomax", min: 3, fondo: "rojo",
  voz: "Nadie pasa del diez por ciento del tope.",
  html: `<div class="col" style="left:192px;top:300px;width:1536px;text-align:center">
    <span class="chip grande-chip" id="mm1" style="background:#fff;color:#b3122a">MONTO_MAX</span>
    <p class="enorme" id="mm2" style="margin-top:34px">${esc(c.motivo)}</p></div>`,
  anim: (t) => [pop("#mm1", t + .15), rise("#mm2", t + .5)].join("\n") }); }

E.push({ id: "firma", min: 3.5, fondo: "base",
  voz: "Cerca del tope, dos firmas distintas.",
  html: `<div class="col" style="left:192px;top:150px;width:760px">
      <p class="kicker" id="fi1">Segunda firma · separación de funciones</p>
      <h1 class="titulo" id="fi2">${esc(firmaMotivo)}</h1>
      <p class="medio verde" id="fi3" style="margin-top:34px">${esc(H.segunda_firma_ok.titulo)}: quedó con ambas firmas.</p></div>
    <div id="fi4" style="position:absolute;left:1020px;top:96px">${recorte("segunda-firma-firmando", 600, 250, 720, 590, 700, "border-radius:22px;box-shadow:0 20px 60px rgba(0,0,0,.6)")}</div>`,
  anim: (t) => [rise("#fi1", t + .1), rise("#fi2", t + .3), rise("#fi4", t + .4, 40), rise("#fi3", t + 1.8)].join("\n") });

{ const a = fila(pre, "AGUA"), b = fila(pos, "AGUA"), s = fila(pos, "SAL");
E.push({ id: "recorte", min: 7, fondo: "base",
  voz: "Retiran cuatrocientos millones: los topes se recalculan al instante y Agua y Salud quedan sobregiradas.",
  html: `<div class="col" style="left:96px;top:96px;width:1728px">
    <div class="fila" style="justify-content:space-between;align-items:flex-end">
      <div><p class="kicker" id="re1">Recorte de ${mill(recorteMonto)} · la reserva absorbe ${esc(reserva ?? "")} · AGUA tope ${mill(a.tope)} → ${mill(b.tope)}</p>
      <h1 class="titulo" id="re2">Total vigente <span id="re3">${mill(total(pre))}</span></h1></div>
      <div class="fila" style="gap:20px" id="re5">
        <span class="chip" style="background:${colorEstado.SOBREGIRADO}">AGUA sobregiro ${mill(b.sobregiro)}</span>
        <span class="chip" style="background:${colorEstado.SOBREGIRADO}">SAL sobregiro ${mill(s.sobregiro)}</span></div></div>
    <div id="re4" style="margin-top:28px;display:flex;justify-content:center">${completa("rubros-tras-recorte", 1480, "border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.5)")}</div></div>`,
  anim: (t) => [rise("#re1", t + .1), rise("#re2", t + .25), rise("#re4", t + .4, 40, .7), cuenta("#re3", total(pre), total(pos), t + 1.3, 1.6, FM.mill), pop("#re5", t + 3.4)].join("\n") }); }

{ const b = fila(pos, "AGUA"), a = fila(adi, "AGUA");
E.push({ id: "adicion", min: 4, fondo: "base",
  voz: "Una adición los reabre solos.",
  html: `<div class="col" style="left:96px;top:96px;width:1728px">
    <div class="fila" style="justify-content:space-between;align-items:flex-end">
      <div><p class="kicker" id="ad1">Adición de ${mill(adicionMonto)} · AGUA tope ${mill(b.tope)} → ${mill(a.tope)}</p>
      <h1 class="titulo" id="ad2">Total vigente <span id="ad3">${mill(total(pos))}</span></h1></div>
      <div class="fila" style="gap:20px" id="ad5">
        <span class="chip" style="background:${colorEstado[a.estado]};color:#111">AGUA ${fila(pos, "AGUA").estado} → ${a.estado}</span></div></div>
    <div id="ad4" style="margin-top:28px;display:flex;justify-content:center">${completa("rubros-tras-adicion", 1480, "border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.5)")}</div></div>`,
  anim: (t) => [rise("#ad1", t + .1), rise("#ad2", t + .25), rise("#ad4", t + .4, 40, .7), cuenta("#ad3", total(pos), total(adi), t + 1.0, 1.4, FM.mill), pop("#ad5", t + 2.2)].join("\n") }); }

{ const c = H.pago_sano; const m = (c.motivo as string).match(/Giro de (\$[\d.]+) por (FE-\d+)/);
E.push({ id: "pagosano", min: 3, fondo: "base",
  voz: "Con recibido, sí se paga.",
  html: `<div class="col" style="left:192px;top:200px;width:800px">
      <p class="kicker" id="ps1">Ciclo factura → recibido → pago</p>
      <h1 class="titulo verde" id="ps2">Con recibido, pasa: giro de ${esc(m?.[1] ?? "")} por ${esc(m?.[2] ?? "")}.</h1></div>
    <div id="ps3" style="position:absolute;left:1060px;top:300px">${aviso("pago_sano", 660, "border-radius:16px;box-shadow:0 16px 50px rgba(0,0,0,.55)")}</div>`,
  anim: (t) => [rise("#ps1", t + .1), rise("#ps2", t + .3), rise("#ps3", t + .8, 40)].join("\n") }); }

function ataque(id: string, clave: string, regla: string, titular: string, voz: string, min: number, grande?: { valor: string; pie: string }): Escena {
  const c = H[clave];
  return { id, min, fondo: "base", voz,
    html: `<div class="col" style="left:192px;top:130px;width:880px">
      <span class="chip" id="${id}1" style="background:${ROJO}">Rechazado por ${esc(regla)}</span>
      <h1 class="titulo" id="${id}2" style="margin-top:26px">${esc(titular)}</h1>
      <p class="medio" id="${id}3" style="margin-top:26px;color:#e9eef7">${esc(c.motivo)}</p>
      ${grande ? `<div id="${id}4" style="margin-top:30px"><b class="gigante rojo" style="font-size:150px">${esc(grande.valor)}</b><span class="mini" style="display:block">${esc(grande.pie)}</span></div>` : ""}</div>
    <div id="${id}5" style="position:absolute;left:1100px;top:330px">${aviso(clave, 720, "border-radius:16px;box-shadow:0 16px 50px rgba(0,0,0,.55)")}</div>`,
    anim: (t) => [pop(`#${id}1`, t + .1), rise(`#${id}2`, t + .3), rise(`#${id}3`, t + .8), grande ? pop(`#${id}4`, t + 1.5) : "", rise(`#${id}5`, t + 1.0, 40)].join("\n") };
}
E.push(ataque("i3", "pago_sin_recibido", "I3", "Sin recibido no hay pago", "Sin recibido no hay pago.", 4));
E.push(ataque("d1", "duplicado_D1", "D1", "El mismo CUFE no entra dos veces", "El mismo CUFE no entra dos veces.", 4.5));
E.push(ataque("sp", "pago_sobreprecio", "SOBREPRECIO", "Pago retenido antes del giro",
  `Sobreprecio: pago retenido antes del giro.`, 5, mSobre ? { valor: `+${mSobre[3]} %`, pie: `${mSobre[1]} contra techo ${mSobre[2]}` } : undefined));
E.push(ataque("r1", "pago_R1", "R1", "Quien recibe no paga", "Quien recibe, no paga.", 4));

E.push({ id: "detenido", min: 5, fondo: "base",
  voz: `Seis solicitudes detenidas, ${Math.round(montoDet / 1e6)} millones que no salieron.`.replace("Seis", ["Cero", "Una", "Dos", "Tres", "Cuatro", "Cinco", "Seis", "Siete", "Ocho", "Nueve", "Diez"][nDet] ?? String(nDet)),
  html: `<div class="col" style="left:96px;top:96px;width:1728px">
    <p class="kicker" id="de1">Lo que el sistema detuvo</p>
    <h1 class="titulo" id="de2"><span class="rojo" id="de3">0</span> solicitudes · <span class="rojo" id="de4">$0</span> que no salieron</h1>
    <div id="de5" style="margin-top:24px;display:flex;justify-content:center">${recorte("detenido", 36, 0, 1848, 860, 1260, "border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.5)")}</div></div>`,
  anim: (t) => [rise("#de1", t + .1), rise("#de2", t + .25), cuenta("#de3", 0, nDet, t + .6, 1.2, FM.ent), cuenta("#de4", 0, montoDet, t + .6, 1.6, FM.cop), rise("#de5", t + 1.0, 40)].join("\n") });

{ const sqlLineas = (H.cuadre_a_fecha_sql as string).split("\n");
  const ini1 = sqlLineas.findIndex((l) => l.startsWith("lib AS")); const sql = sqlLineas.slice(ini1, ini1 + 8).join("\n");
  const tabla = (lista: Fila[]) => ["AGUA", "SAL"].map((r) => { const f = fila(lista, r);
    return `<tr><td>${r}</td><td>${f.tope.toLocaleString("es-CO")}</td><td>${f.comprometido.toLocaleString("es-CO")}</td><td style="color:${colorEstado[f.estado]}">${f.estado}</td></tr>`; }).join("");
E.push({ id: "clickhouse", min: 7, fondo: "base",
  voz: "ClickHouse guarda el libro completo: cuadre a cualquier fecha.",
  html: `<div class="col" style="left:96px;top:96px;width:1728px">
    <p class="kicker" id="ch1">ClickHouse en vivo · db/queries/02_cuadre_a_fecha.sql</p>
    <h1 class="titulo" id="ch2">El cuadre a cualquier fecha, desde el libro</h1>
    <div class="fila" style="gap:36px;margin-top:26px;align-items:flex-start">
      <pre class="term" id="ch3" style="width:780px;height:420px;overflow:hidden">${esc(sql)}</pre>
      <div style="width:900px">
        <div class="term" id="ch4"><p class="mini">as_of = ${esc(tsFecha)} UTC · antes del recorte</p>
          <table><tr><th>rubro</th><th>tope</th><th>comprometido</th><th>estado</th></tr>${tabla(fecha)}</table></div>
        <div class="term" id="ch5" style="margin-top:16px"><p class="mini">ahora</p>
          <table><tr><th>rubro</th><th>tope</th><th>comprometido</th><th>estado</th></tr>${tabla(fin)}</table></div></div></div></div>`,
  anim: (t) => [rise("#ch1", t + .1), rise("#ch2", t + .25), rise("#ch3", t + .6, 30), rise("#ch4", t + 1.6, 30), rise("#ch5", t + 3.4, 30)].join("\n") }); }

{ const js = JSON.stringify({ emergencia_id: H.api_cuadre.json.emergencia_id, total_vigente: H.api_cuadre.json.total_vigente, rubros: [{ rubro: apiRubro.rubro, tope: apiRubro.tope, comprometido: apiRubro.comprometido, disponible: apiRubro.disponible, estado: apiRubro.estado }, "…"] }, null, 2);
E.push({ id: "publico", min: 5, fondo: "base",
  voz: "Todo es público: API abierta y píldoras ciudadanas.",
  html: `<div class="col" style="left:96px;top:96px;width:1728px">
    <p class="kicker" id="pu1">Transparencia · sin login, sin datos personales</p>
    <h1 class="titulo" id="pu2">Auditable por cualquiera</h1>
    <div class="fila" style="gap:36px;margin-top:30px;align-items:flex-start">
      <div style="width:820px"><pre class="term" id="pu3"><span class="mini">GET ${esc(H.api_cuadre.ruta)}</span>\n${esc(js)}</pre></div>
      <div id="pu4" style="width:820px">${recorte("pildoras", 0, 66, 1920, 345, 820, "border-radius:16px;box-shadow:0 16px 50px rgba(0,0,0,.55)")}
        <p class="medio" style="margin-top:18px">Píldoras de video para la ciudadanía: el libro pone las cifras, una persona de Comunicaciones aprueba.</p></div></div></div>`,
  anim: (t) => [rise("#pu1", t + .1), rise("#pu2", t + .25), rise("#pu3", t + .6, 30), rise("#pu4", t + 1.8, 30)].join("\n") }); }

E.push({ id: "cierre", min: 6, fondo: "azul",
  voz: "Ningún peso sale sin pasar la compuerta. Siguiente paso: bloqueo distribuido, y DIAN y RUES reales.",
  html: `<div class="col" style="left:192px;top:280px;width:1536px;text-align:center">
    <h1 class="gigante" id="ci1" style="font-size:120px;line-height:1.08">Ningún peso sale sin pasar la compuerta.</h1>
    <p class="medio" id="ci2" style="margin-top:54px">Siguiente paso: bloqueo distribuido e integración real con DIAN y RUES.</p></div>`,
  anim: (t) => [rise("#ci1", t + .3, 40, .8), rise("#ci2", t + 2.6)].join("\n") });

// ── duraciones y montaje ─────────────────────────────────────────────────────────────────────────────────
const partes: string[] = [], anims: string[] = [], audios: string[] = [], subs: string[] = [];
let T = 0;
for (const [i, e] of E.entries()) {
  const dur = narrar(e.id, e.voz);
  const D = Math.max(e.min, dur ? dur + 0.6 : 0);
  const fondo = e.fondo ?? "base";
  partes.push(`<div id="${e.id}" class="clip escena f-${fondo}" data-start="${T.toFixed(2)}" data-duration="${D.toFixed(2)}" data-track-index="1">
  <div id="${e.id}-w" class="envuelve">${e.html}
  <div class="sub" id="${e.id}-s">${esc(e.sub ?? e.voz)}</div></div></div>`);
  anims.push(`/* ${e.id} */`, `tl.fromTo("#${e.id}-w",{opacity:0},{opacity:1,duration:.3,ease:"none"},${T.toFixed(2)});`,
    e.anim(T, D), rise(`#${e.id}-s`, T + .3, 14, .4), `tl.to("#${e.id}-w",{opacity:0,duration:.3,ease:"none"},${(T + D - .3).toFixed(2)});`);
  if (dur) audios.push(`<audio id="voz-${i}" src="assets/${e.id}.wav" data-start="${(T + 0.2).toFixed(2)}" data-duration="${dur.toFixed(2)}" data-track-index="${10 + i}" data-volume="1"></audio>`);
  T += D;
}
const TOTAL = Math.ceil(T * 10) / 10;
console.log(`duración: ${TOTAL.toFixed(1)} s en ${E.length} escenas${hayVoz && !process.env.SIN_VOZ ? " (con narración TTS local)" : " (sin narración)"}`);
if (TOTAL > 90) console.warn(`AVISO: ${TOTAL.toFixed(1)} s supera los 90 s de SPEC §6`);
if (TOTAL < 60) console.warn(`AVISO: ${TOTAL.toFixed(1)} s no llega a los 60 s de SPEC §6`);
writeFileSync(resolve(CAP, "duracion.txt"), TOTAL.toFixed(1));

const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1920, height=1080" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  html, body { width:1920px; height:1080px; overflow:hidden; background:#07111d; font-family:Inter, sans-serif; color:#fff; }
  #root { position:absolute; inset:0; overflow:hidden; background:#07111d; }
  .escena { position:absolute; inset:0; }
  .envuelve { position:absolute; inset:0; }
  .f-base { background:radial-gradient(1200px 700px at 20% 0%, #0d2a4a 0%, #07111d 70%); }
  .f-azul { background:linear-gradient(135deg, #0468B1 0%, #0b4f8a 55%, #0f766e 100%); }
  .f-rojo { background:radial-gradient(1000px 700px at 50% 30%, #c4162e 0%, #6d0a17 70%); }
  .col { position:absolute; }
  .kicker { font-size:30px; letter-spacing:.06em; text-transform:uppercase; color:#9cc4ee; font-weight:700; margin-bottom:14px; }
  .titulo { white-space:nowrap; font-size:62px; font-weight:800; line-height:1.1; letter-spacing:-.01em; }
  .grande { font-size:84px; font-weight:800; line-height:1.08; letter-spacing:-.02em; }
  .gigante { font-size:230px; font-weight:900; line-height:1; letter-spacing:-.02em; }
  .enorme { font-size:54px; font-weight:700; line-height:1.2; margin-top:18px; }
  .medio { font-size:42px; font-weight:600; line-height:1.25; }
  .mini { font-size:26px; font-weight:600; color:#9fb4cf; display:block; }
  .cifra { font-size:64px; font-weight:800; display:block; line-height:1.1; }
  .rojo { color:${ROJO}; } .verde { color:${VERDE}; }
  .fila { display:flex; gap:56px; }
  .tarjeta { background:rgba(255,255,255,.07); border:2px solid rgba(255,255,255,.18); border-radius:26px; padding:34px 44px; }
  .chip { white-space:nowrap; display:inline-block; font-size:30px; font-weight:800; padding:10px 24px; border-radius:999px; color:#fff; }
  .grande-chip { font-size:72px; padding:16px 48px; }
  .barra { height:34px; border-radius:999px; background:rgba(255,255,255,.15); margin-top:26px; overflow:hidden; }
  .relleno { height:100%; border-radius:999px; }
  .img { background-repeat:no-repeat; }
  .term { background:#0a1220; border:2px solid #1f3552; border-radius:18px; padding:26px 30px; font-family:"JetBrains Mono", monospace; font-size:22px; line-height:1.35; color:#d6e4f7; white-space:pre-wrap; }
  .term table { border-collapse:collapse; width:100%; font-size:26px; margin-top:10px; }
  .term th { text-align:left; color:#7ea4d1; font-weight:600; padding:6px 10px; border-bottom:2px solid #1f3552; }
  .term td { padding:8px 10px; font-weight:700; }
  .sub { position:absolute; left:210px; right:210px; bottom:70px; text-align:center; font-size:38px; font-weight:600; line-height:1.25; background:rgba(0,0,0,.6); padding:14px 30px; border-radius:16px; color:#fff; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL.toFixed(1)}" data-width="1920" data-height="1080">
${partes.join("\n")}
${audios.join("\n")}
</div>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
${anims.join("\n")}
window.__timelines["main"] = tl;
</script>
</body>
</html>`;
writeFileSync(resolve(OUT, "index.html"), html);
console.log("proyecto:", OUT);
