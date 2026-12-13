"""Carga a croma_cache y croma_llamadas las respuestas de Croma guardadas en disco por un cliente externo
(un JSON por consulta con {path, body, data} y un ledger.jsonl con {ts, path, body, credits, status}).
No llama a Croma. Idempotente: croma_cache es ReplacingMergeTree por (endpoint, request_hash) y cada INSERT lleva
insert_deduplication_token (mismo archivo = mismo bloque, no se duplica en croma_llamadas).
request_hash = sha256("<path>|<body estable>"), igual que keyOf() de web/lib/croma/cliente.ts.
Uso: python3 -I db/auditoria/cargar_croma.py <dir con raw/api y ledger.jsonl> <dir de salida> [emergencia_id]
     escribe croma_cache.jsonl y croma_llamadas.jsonl; db/auditoria/cargar_croma.sh los manda con curl."""
import hashlib, json, os, sys, uuid, datetime

d = sys.argv[1]
out = sys.argv[2]
emergencia = sys.argv[3] if len(sys.argv) > 3 else "auditoria"
stable = lambda b: json.dumps(b, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
key = lambda path, body: hashlib.sha256(f"{path}|{stable(body)}".encode()).hexdigest()
endpoint = lambda path: path.strip("/").split("/", 1)[1].rsplit("/", 1)[0]  # /co/rues/entity-by-nit/v1 -> rues/entity-by-nit
ts = lambda t: datetime.datetime.fromtimestamp(t, datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]

cache = []
for f in sorted(os.listdir(os.path.join(d, "raw", "api"))):
    r = json.load(open(os.path.join(d, "raw", "api", f)))
    data = r["data"]
    if not isinstance(data, dict) or "_error" in data:
        continue
    as_of = (data.get("data") or {}).get("as_of") if isinstance(data.get("data"), dict) else data.get("as_of")
    cache.append({"endpoint": endpoint(r["path"]), "request_hash": key(r["path"], r["body"]), "request_json": stable(r["body"]),
                  "response_json": json.dumps(data, ensure_ascii=False), "status_code": 200,
                  "as_of": (as_of or "")[:23].replace("T", " ") or ts(os.path.getmtime(os.path.join(d, "raw", "api", f))), "creditos": 0})
llamadas = []
for i, l in enumerate(open(os.path.join(d, "ledger.jsonl"))):
    x = json.loads(l)
    h = key(x["path"], x["body"])
    llamadas.append({"id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{x['ts']}|{h}|{i}")), "ts": ts(x["ts"]), "emergencia_id": emergencia,
                     "endpoint": endpoint(x["path"]), "request_hash": h, "motivo": "auditoria: contratistas de la crisis (R1-R5)",
                     "cache_hit": 0, "creditos": x["credits"], "status_code": x["status"], "error": x.get("error", "")[:300]})
for nombre, filas in (("croma_cache", cache), ("croma_llamadas", llamadas)):
    with open(os.path.join(out, f"{nombre}.jsonl"), "w") as f:
        f.write("\n".join(json.dumps(x, ensure_ascii=False) for x in filas) + "\n")
    print(nombre, len(filas))
