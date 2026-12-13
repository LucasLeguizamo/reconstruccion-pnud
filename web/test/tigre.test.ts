import { test } from "node:test";
import assert from "node:assert/strict";
import { bocaDesdeAstats, bocaDesdeTiempos, bocaGenerica, cssTigre, htmlTigre, jsTigre, LUGAR } from "../lib/pildoras/tigre.ts";
import { htmlPapel } from "../lib/pildoras/plantilla-papel.ts";
import { PAPEL } from "../lib/pildoras/config.ts";

const ESTILOS = ["periodico", "cartel", "tabloide", "expediente", "pizarra", "noticiero"] as const;

test("tigre: cada estilo tiene su lugar y no hay dos estilos de noticia SECOP con el mismo CSS", () => {
  for (const e of ESTILOS) {
    assert.ok(LUGAR[e].lema.length > 5, e);
    assert.match(htmlTigre(e), /id="mandibula"/);
    assert.match(cssTigre(e), /#root \.escena \{ zoom/);
  }
  const css = ["cartel", "tabloide", "expediente", "pizarra", "noticiero"].map((e) => LUGAR[e as never as "cartel"].css);
  assert.equal(new Set(css).size, css.length);
});

test("tigre: la boca abre en vocales y cierra en espacios", () => {
  const b = bocaDesdeTiempos({ caracteres: ["h", "o", "l", "a", " "], inicio: [0, 0.1, 0.2, 0.3, 0.4], fin: [0.1, 0.2, 0.3, 0.4, 0.5] });
  assert.deepEqual(b.map(([, a]) => a), [0.2, 0.9, 0.2, 1, 0]);
});

test("tigre: la envolvente de ffmpeg se lee entre 0 y 1", () => {
  const b = bocaDesdeAstats("frame:0 pts:0 pts_time:0\nlavfi.astats.Overall.RMS_level=-inf\nframe:1 pts:533 pts_time:0.0666\nlavfi.astats.Overall.RMS_level=-10\nframe:2 pts:1 pts_time:0.13\nlavfi.astats.Overall.RMS_level=-29\n");
  assert.deepEqual(b, [[0, 0], [0.0666, 1], [0.13, 0.5]]);
});

test("tigre: sin voz no habla; con voz la mandíbula se mueve y termina cerrada", () => {
  const mudo = jsTigre("cartel", 11, [0, 2.2, 5.2, 8.2], []);
  assert.equal(mudo.filter((l) => l.includes("#mandibula")).length, 1);
  const habla = jsTigre("cartel", 11, [0, 2.2, 5.2, 8.2], bocaGenerica(10));
  assert.ok(habla.filter((l) => l.includes("#mandibula")).length > 50);
  assert.match(habla.filter((l) => l.includes("#mandibula")).at(-1)!, /y: 0,/);
});

test("tigre: la plantilla lo incluye cuando PAPEL.presentador está activo", () => {
  const datos = { tipo: "RECHAZO", regla: "D1", rubro: "AGUA", cifra: "$1", etiqueta_cifra: "x", lineas: [], fecha: "2026-06-04", nombre_regla: "Cupo" } as never;
  const texto = { titular: "Titular", frase: "Frase", regla_en_claro: "Regla" } as never;
  assert.equal(htmlPapel(datos, texto).includes('id="tigre"'), PAPEL.presentador);
});
