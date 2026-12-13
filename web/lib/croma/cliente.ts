// Cliente de Croma que cuida los créditos, copiado tal cual de la skill `croma` (client/croma.ts; SPEC §1.1 regla 1).
// costs.json: solo los endpoints /co/ del OpenAPI de Croma (dataset = 1, live = 10). No editar a mano: regenerar.
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import costs from "./costs.json" with { type: "json" };

export type CacheEntry = { path: string; body: unknown; data: unknown; stored_at: number; ttl_ms: number };
export type Store = {
  get(key: string): Promise<CacheEntry | undefined>;
  set(key: string, entry: CacheEntry): Promise<void>;
};
export type LedgerEntry = {
  ts: string;
  path: string;
  body: unknown;
  /** local = caché propia; coalesced = otra llamada idéntica en vuelo; server-cache = X-Cache: HIT; network = se cobró */
  source: "local" | "coalesced" | "server-cache" | "network" | "error";
  credits: number;
  status?: number;
  remaining?: number;
  error?: string;
};

export class CromaError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(`${status} ${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

const COSTS = costs as Record<string, number>;

/** Créditos que cuesta una llamada: dataset 1, live 10 (desconocido = 10, conservador); batch = items × costo. */
export function cost(path: string, body?: unknown): number {
  const base = COSTS[path.replace(/\/batch$/, "")] ?? 10;
  const items = (body as { items?: unknown[] } | undefined)?.items;
  return path.endsWith("/batch") && Array.isArray(items) ? base * new Set(items.map(stable)).size : base;
}

export function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(",")}}`;
}

export const keyOf = (path: string, body: unknown) => createHash("sha256").update(`${path}|${stable(body)}`).digest("hex");

/** Caché en disco, un JSON por consulta. No commitear el directorio (términos de Croma). */
export function fsStore(dir = ".croma-cache/responses"): Store {
  return {
    async get(key) {
      try { return JSON.parse(await readFile(join(dir, `${key}.json`), "utf8")); } catch { return undefined; }
    },
    async set(key, entry) {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${key}.json`), JSON.stringify(entry));
    },
  };
}

export type CromaOptions = {
  apiKey?: string;
  baseUrl?: string;
  /** Tope duro de créditos para este proceso. Se verifica ANTES de llamar. */
  budget?: number;
  /** null desactiva la caché local. */
  store?: Store | null;
  /** null desactiva el ledger en disco (en memoria siempre queda). */
  ledgerPath?: string | null;
  datasetTtlMs?: number;
  liveTtlMs?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
};

export function createCroma(opts: CromaOptions = {}) {
  const apiKey = opts.apiKey ?? process.env.CROMA_API_KEY;
  const baseUrl = opts.baseUrl ?? "https://api.croma.run";
  const budget = opts.budget ?? (process.env.CROMA_BUDGET ? Number(process.env.CROMA_BUDGET) : Infinity);
  const store = opts.store === undefined ? fsStore() : opts.store;
  const ledgerPath = opts.ledgerPath === undefined ? ".croma-cache/ledger.jsonl" : opts.ledgerPath;
  const datasetTtl = opts.datasetTtlMs ?? 7 * 864e5; // ponytail: los datasets se refrescan por fuente; 7 días alcanza para un hackathon
  const liveTtl = opts.liveTtlMs ?? 864e5;
  const doFetch = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  const ledger: LedgerEntry[] = [];
  const inflight = new Map<string, Promise<unknown>>();
  let spent = 0;
  let remaining: number | undefined;
  let billing: CromaError | undefined;

  async function log(e: Omit<LedgerEntry, "ts">) {
    const entry = { ts: new Date().toISOString(), ...e };
    ledger.push(entry);
    if (ledgerPath) {
      await mkdir(join(ledgerPath, ".."), { recursive: true });
      await appendFile(ledgerPath, `${JSON.stringify(entry)}\n`);
    }
  }

  async function network<T>(path: string, body: unknown, key: string): Promise<T> {
    if (billing) throw billing; // 402 es terminal: no se reintenta en todo el proceso
    if (!apiKey) throw new CromaError(401, "missing_api_key", "falta CROMA_API_KEY (llave de organización)");
    const price = cost(path, body);
    if (spent + price > budget) throw new CromaError(0, "budget_exceeded", `gastaría ${spent + price} de ${budget} créditos`);

    for (let attempt = 0; ; attempt++) {
      const res = await doFetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": key, // determinista: los reintentos se correlacionan
          Prefer: "wait=30", // ponytail: espera inline a los jobs lentos en vez de hacer polling
        },
        body: JSON.stringify(body),
      });
      const rem = Number(res.headers.get("x-ratelimit-remaining"));
      if (Number.isFinite(rem) && res.headers.has("x-ratelimit-remaining")) remaining = rem;
      let json = (await res.json().catch(() => ({}))) as { data?: T; error?: { code?: string; message?: string }; job?: { status?: string; status_url?: string } };

      // 202: la fuente es lenta y Croma devolvió un job (Procuraduría, Contraloría…). Se consulta GET job.status_url hasta
      // un estado terminal; el polling no cobra. completed → data; failed/canceled/expired → error, que no se reintenta aquí.
      if (res.status === 202 && json.job?.status_url) {
        for (let n = 0; n < 60 && !["completed", "failed", "canceled", "expired"].includes(String(json.job?.status)); n++) {
          await sleep(5_000);
          const r = await doFetch(json.job!.status_url!, { method: "GET", headers: { Authorization: `Bearer ${apiKey}`, Prefer: "wait=30" } });
          json = (await r.json().catch(() => ({}))) as typeof json;
        }
        if (json.job?.status === "completed") {
          const credits = res.headers.get("x-cache") === "HIT" ? 0 : price;
          spent += credits;
          if (store) await store.set(key, { path, body, data: json.data, stored_at: Date.now(), ttl_ms: COSTS[path] === 1 ? datasetTtl : liveTtl });
          await log({ path, body, source: credits ? "network" : "server-cache", credits, status: 200, remaining });
          return json.data as T;
        }
        const err = new CromaError(202, json.error?.code ?? `job_${json.job?.status ?? "sin_estado"}`, json.error?.message ?? `job ${json.job?.status ?? "sin terminar"}`);
        await log({ path, body, source: "error", credits: 0, status: 202, remaining, error: err.message });
        throw err;
      }

      if (res.ok && res.status !== 202) {
        const credits = res.headers.get("x-cache") === "HIT" ? 0 : price;
        spent += credits;
        if (store) await store.set(key, { path, body, data: json.data, stored_at: Date.now(), ttl_ms: COSTS[path] === 1 ? datasetTtl : liveTtl });
        await log({ path, body, source: credits ? "network" : "server-cache", credits, status: res.status, remaining });
        return json.data as T;
      }

      const err = new CromaError(res.status, json.error?.code ?? "unknown", json.error?.message ?? `HTTP ${res.status}`);
      await log({ path, body, source: "error", credits: 0, status: res.status, remaining, error: err.message });
      if (res.status === 402) throw (billing = err);
      const retryable = res.status === 429 || res.status >= 500; // las fallidas no cobran y todo es idempotente
      if (!retryable || attempt >= 3) throw err;
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && res.headers.has("retry-after") ? ra * 1000 : 500 * 2 ** attempt);
    }
  }

  return {
    /** POST a un endpoint de Croma. Devuelve `data`. Caché local → coalescencia → red. */
    async call<T = unknown>(path: string, body: Record<string, unknown> = {}): Promise<T> {
      const key = keyOf(path, body);
      const hit = store && body.cache !== false ? await store.get(key) : undefined;
      if (hit && Date.now() - hit.stored_at < hit.ttl_ms) {
        await log({ path, body, source: "local", credits: 0 });
        return hit.data as T;
      }
      const running = inflight.get(key);
      if (running) {
        await log({ path, body, source: "coalesced", credits: 0 });
        return running as Promise<T>;
      }
      const p = network<T>(path, body, key).finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p;
    },
    /** Créditos que costaría, sin llamar. */
    cost,
    spent: () => spent,
    /** Saldo de la organización según el último X-RateLimit-Remaining. */
    remaining: () => remaining,
    ledger: () => [...ledger],
    summary() {
      const by: Record<string, { calls: number; credits: number }> = {};
      for (const e of ledger) {
        const s = (by[e.path] ??= { calls: 0, credits: 0 });
        s.calls++;
        s.credits += e.credits;
      }
      const saved = ledger.filter((e) => e.source === "local" || e.source === "coalesced" || e.source === "server-cache").length;
      return { spent, remaining, calls: ledger.length, saved, by_endpoint: by };
    },
  };
}

export type Croma = ReturnType<typeof createCroma>;
