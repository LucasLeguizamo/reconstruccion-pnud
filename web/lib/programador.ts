// Programador de la sincronización (PARAMETROS §25): arranca con el servidor (instrumentation.ts) y cada
// REVISION_MIN minutos corre las emergencias cuya última corrida tiene más de SYNC_INTERVALO_HORAS. Una pasada a la vez
// por proceso; varias instancias comparten la base y la última corrida, así que una emergencia recién sincronizada
// por otra no se repite. En un despliegue sin proceso persistente, el mismo trabajo lo dispara un cron externo con
// POST /api/sync.
const REVISION_MIN = 15;
const PRIMERA_MS = 60_000;

type Estado = { corriendo: boolean; ultima: string; resultado: string; vigia?: string };
const g = globalThis as typeof globalThis & { __controlPrevioSync?: Estado };

export function estadoProgramador(): Estado | null {
  return g.__controlPrevioSync ?? null;
}

export function iniciarProgramador() {
  if (g.__controlPrevioSync || process.env.SYNC_PROGRAMADOR === "0") return;
  const estado: Estado = { corriendo: false, ultima: "", resultado: "" };
  g.__controlPrevioSync = estado;
  const tick = async () => {
    if (estado.corriendo) return;
    estado.corriendo = true;
    try {
      const { pasada } = await import("./sync.ts");
      const r = await pasada();
      estado.resultado = r.length ? r.map((x) => `${x.emergencia_id}: ${x.ok ? "ok" : x.motivo}`).join(" · ") : "sin emergencias vencidas";
      if (r.length) console.log(`[sincronización] ${estado.resultado}`);
    } catch (err) {
      estado.resultado = `error: ${err instanceof Error ? err.message : String(err)}`;
      console.error("[sincronización]", err);
    }
    // Vigía de prensa (§27): una vez al día por emergencia, después de vigia_hora. Sin ANTHROPIC_API_KEY solo avisa.
    try {
      const { pasadaVigia } = await import("./vigia/vigia.ts");
      const r = await pasadaVigia();
      estado.vigia = typeof r === "string" ? r
        : r.map((x) => `${x.emergencia_id}: ${x.hallazgos} hallazgos, ${x.con_noticias} con prensa, ${x.denuncias} PQR, ${x.pildoras} píldoras${x.notas.length ? ` (${x.notas.join("; ")})` : ""}`).join(" · ");
      if (typeof r !== "string") console.log(`[vigía de prensa] ${estado.vigia}`);
    } catch (err) {
      const m = err instanceof Error ? err.message : String(err);
      if (estado.vigia !== m) console.error(`[vigía de prensa] ${m}`);
      estado.vigia = m;
    } finally {
      estado.ultima = new Date().toISOString();
      estado.corriendo = false;
    }
  };
  setTimeout(tick, PRIMERA_MS);
  setInterval(tick, REVISION_MIN * 60_000);
}
