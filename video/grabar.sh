#!/usr/bin/env bash
# Video de la demo (60-90 s), todo desde cero y reproducible:
#   1) escena nueva de ClickHouse (db/escena.sh)  2) app web en un puerto libre  3) captura REAL con Playwright (capturar.ts)
#   4) composición HyperFrames desde los hechos capturados (componer.ts)  5) render a video/out/demo.mp4
# Requisitos: Node 22+, Google Chrome, ffmpeg y el .env del repo (o ENV_FILE=...). La narración usa `say` (macOS);
# sin él, o con SIN_VOZ=1, el video sale con subtítulos y sin voz. Uso: video/grabar.sh
set -euo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAIZ="$(cd "$AQUI/.." && pwd)"
export ENV_FILE="${ENV_FILE:-$RAIZ/.env}"
[ -f "$ENV_FILE" ] || { echo "falta $ENV_FILE (copiá .env.example y completalo, o pasá ENV_FILE=)" >&2; exit 1; }
set -a; . "$ENV_FILE"; set +a

echo "== dependencias"
(cd "$RAIZ/web" && npm ci --no-audit --no-fund >/dev/null)
(cd "$AQUI" && npm ci --no-audit --no-fund >/dev/null)

echo "== escena nueva"
E="$("$RAIZ/db/escena.sh" | tee /dev/stderr | sed -n 's/^Escena creada: \([^ ]*\) .*/\1/p')"
[ -n "$E" ] || { echo "db/escena.sh no devolvió el id de la escena" >&2; exit 1; }

echo "== app web (build de producción, puerto libre)"
PUERTO="${PUERTO:-$(node -e 'const s=require("net").createServer().listen(0,()=>{console.log(s.address().port);s.close()})')}"
(cd "$RAIZ/web" && npx next build >/dev/null)
(cd "$RAIZ/web" && exec npx next start -p "$PUERTO" >"$AQUI/web.log" 2>&1) &
WEB_PID=$!
trap 'kill $WEB_PID 2>/dev/null || true; pkill -P $WEB_PID 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -fs -o /dev/null "http://localhost:$PUERTO/login" && break; sleep 1; done
curl -fs -o /dev/null "http://localhost:$PUERTO/login" || { echo "la app no levantó, ver video/web.log" >&2; exit 1; }

echo "== captura real del guion (usuarios demo, PIN 1234)"
(cd "$AQUI" && BASE="http://localhost:$PUERTO" E="$E" node capturar.ts)

echo "== composición"
(cd "$AQUI" && node componer.ts)

echo "== render"
mkdir -p "$AQUI/out"
(cd "$AQUI/proyecto" && npx --prefix "$AQUI" hyperframes check --json >"$AQUI/out/check.json" || true)
(cd "$AQUI/proyecto" && npx --prefix "$AQUI" hyperframes render --quality "${CALIDAD:-delivery}" -o "$AQUI/out/demo.mp4")
git -C "$RAIZ" rev-parse HEAD > "$AQUI/out/commit.txt"
echo "listo: $AQUI/out/demo.mp4 (escena $E, commit $(cat "$AQUI/out/commit.txt" | cut -c1-7))"
ffprobe -v error -show_entries format=duration,size -of default=nw=1 "$AQUI/out/demo.mp4"
