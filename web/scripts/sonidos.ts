// Sonidos de las píldoras (ADR 0009, «Música y efectos»): se SINTETIZAN aquí, sin muestras de terceros, así no hay
// licencias que revisar. Escribe lib/pildoras/sonidos/*.mp3 (necesita FFmpeg en el PATH). Determinista: el mismo
// script da los mismos archivos; si se cambia un sonido, se vuelve a correr y se suben los MP3.
//
//   node scripts/sonidos.ts
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const SR = 44_100;
const DIR = resolve(import.meta.dirname, "../lib/pildoras/sonidos");
const TAU = Math.PI * 2;

// Ruido determinista (xorshift): el mismo archivo en cada corrida.
let semilla = 0x9e3779b9;
const azar = () => { semilla ^= semilla << 13; semilla ^= semilla >>> 17; semilla ^= semilla << 5; return ((semilla >>> 0) / 0xffffffff) * 2 - 1; };

const buffer = (seg: number) => new Float32Array(Math.ceil(seg * SR));
const nota = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Filtro paso bajo de un polo, en el lugar. */
function pasoBajo(x: Float32Array, hz: number) {
  const a = 1 - Math.exp((-TAU * hz) / SR);
  let y = 0;
  for (let i = 0; i < x.length; i++) x[i] = y += a * (x[i] - y);
}
const pasoAlto = (x: Float32Array, hz: number) => {
  const b = Float32Array.from(x);
  pasoBajo(b, hz);
  for (let i = 0; i < x.length; i++) x[i] -= b[i];
};
function normalizar(x: Float32Array, pico = 0.89) {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= pico / m;
}

// Papel: soplo de ruido filtrado que sube y baja (≈ 0,4 s).
function papel() {
  const x = buffer(0.45);
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    x[i] = azar() * Math.sin(Math.PI * Math.min(1, t / 0.42)) ** 2;
  }
  pasoAlto(x, 900); pasoBajo(x, 6000);
  normalizar(x, 0.6);
  return x;
}

// Sello: golpe grave que cae de tono + chasquido corto de papel.
function sello() {
  const x = buffer(0.5);
  let fase = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    fase += (TAU * (55 + 110 * Math.exp(-28 * t))) / SR;
    x[i] = Math.sin(fase) * Math.exp(-10 * t) + 0.5 * azar() * Math.exp(-70 * t);
  }
  pasoBajo(x, 2500);
  normalizar(x, 0.95);
  return x;
}

// Ding: campanita de caja registradora (dos parciales con caída larga) para cuando aparece la cifra.
function ding() {
  const x = buffer(1.2);
  const f = nota(88); // mi agudo
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    x[i] = (Math.sin(TAU * f * t) + 0.45 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-6 * t) + 0.25 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-12 * t))
      * Math.exp(-3.2 * t) * Math.min(1, t / 0.004);
  }
  normalizar(x, 0.55);
  return x;
}

// Rotulador: raspado de ruido con vaivén (≈ 0,8 s), para el resaltado amarillo.
function rotulador() {
  const x = buffer(0.8);
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    x[i] = azar() * (0.6 + 0.4 * Math.sin(TAU * 7 * t)) * Math.min(1, t / 0.05) * Math.min(1, (0.8 - t) / 0.15);
  }
  pasoAlto(x, 2200); pasoBajo(x, 7000);
  normalizar(x, 0.35);
  return x;
}

// Música: base de «noticiero» a 100 BPM en do mayor (do – la menor – fa – sol), 32 s para cubrir el video más largo.
// Capas: acorde suave, arpegio pulsado, bombo en 1 y 3, y un shaker apenas audible en los contratiempos.
function musica() {
  const seg = 32, x = buffer(seg);
  const negra = 60 / 100, compas = 4 * negra;
  const acordes = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
  const triang = (f: number, t: number) => (2 / Math.PI) * Math.asin(Math.sin(TAU * f * t));
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    const c = Math.floor(t / compas) % 4, tc = t % compas;
    const acorde = acordes[c];
    // Acorde: senos con ataque lento y caída suave por compás.
    let v = 0;
    for (const m of acorde) v += 0.07 * Math.sin(TAU * nota(m) * t) * Math.min(1, tc / 0.25) * (0.7 + 0.3 * Math.exp(-tc));
    // Arpegio en corcheas, una octava arriba.
    const corchea = negra / 2, k = Math.floor(tc / corchea), tk = tc % corchea;
    const m = acorde[[0, 1, 2, 1][k % 4]] + 12;
    v += 0.16 * triang(nota(m), t) * Math.exp(-9 * tk) * Math.min(1, tk / 0.005);
    // Bajo en la fundamental, en 1 y 3.
    const tb = tc % (2 * negra);
    v += 0.22 * Math.sin(TAU * nota(acorde[0] - 24) * t) * Math.exp(-3 * tb) * Math.min(1, tb / 0.01);
    // Bombo suave en 1 y 3.
    v += 0.28 * Math.sin(TAU * (45 + 70 * Math.exp(-35 * tb)) * tb) * Math.exp(-14 * tb);
    // Shaker en los contratiempos.
    const ts = (tc + negra / 2) % negra;
    v += 0.035 * azar() * Math.exp(-40 * ts);
    x[i] = v;
  }
  // Entrada y salida suaves, para que el corte del video no suene brusco.
  for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] *= Math.min(1, t / 0.8) * Math.min(1, (seg - t) / 1.5); }
  normalizar(x, 0.7);
  return x;
}

function wav(x: Float32Array): Buffer {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return b;
}

mkdirSync(DIR, { recursive: true });
const tmp = join(tmpdir(), `sonidos-${process.pid}`);
mkdirSync(tmp, { recursive: true });
try {
  for (const [nombre, gen, kbps] of [["papel", papel, 96], ["sello", sello, 96], ["ding", ding, 96], ["rotulador", rotulador, 96], ["musica", musica, 128]] as const) {
    const w = join(tmp, `${nombre}.wav`);
    writeFileSync(w, wav(gen()));
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", w, "-codec:a", "libmp3lame", "-b:a", `${kbps}k`, "-map_metadata", "-1", join(DIR, `${nombre}.mp3`)]);
    console.log(`lib/pildoras/sonidos/${nombre}.mp3`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
