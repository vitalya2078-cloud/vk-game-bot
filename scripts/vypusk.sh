#!/usr/bin/env bash
# Выпуск при закрытом репозитории: код и картинки уходят на склад (функция eltar-kod), оттуда их берёт сборка Supabase.
#   bash scripts/vypusk.sh klyuch - новый разовый ключ на 20 минут; печатает SQL с его отпечатком: выполнить в базе
#   bash scripts/vypusk.sh kod    - залить код последнего коммита (HEAD) и напечатать адрес для import
#   bash scripts/vypusk.sh media  - залить картинки и шрифты, которых в хранилище нет или они другие
# Ключ лежит только в файле $ELTAR_KOD_KEY (по умолчанию /tmp/eltar-kod.key), в репозиторий не попадает.
set -euo pipefail
cd "$(dirname "$0")/.."
F=${ELTAR_KOD_KEY:-/tmp/eltar-kod.key}
H=https://borubfgvjhntepnijxxo.supabase.co
B=$H/functions/v1/eltar-kod
case "${1:-}" in
klyuch)
  (umask 077; openssl rand -hex 24 | tr -d '\n' > "$F")
  echo "select eltar.g_kv_set('kod_key', '$(sha256sum < "$F" | cut -d' ' -f1) $(($(date +%s) + 1200))');" ;;
kod)
  T=$(mktemp); trap 'rm -f "$T"' EXIT
  python3 - > "$T" <<'P'
import subprocess, json
g = lambda *a: subprocess.run(["git", *a], capture_output=True, check=True).stdout.decode()
f = [x for x in g("ls-tree", "-r", "--name-only", "HEAD").split("\n") if x in ("README.md", "CLAUDE.md") or x.startswith("supabase/functions/eltar/") and x.endswith(".ts")]
print(json.dumps({"sha": g("rev-parse", "HEAD").strip(), "files": {x: g("show", "HEAD:" + x) for x in f}}))
P
  curl -fsS -m 100 -X PUT -H 'content-type: application/json' --data-binary @"$T" "$B/$(cat "$F")/code"; echo
  echo "$B/$(cat "$F")/src/supabase/functions/eltar/index.ts" ;;
media)
  export F B H
  find assets -type f -printf '%P\n' | sort | xargs -P 6 -I{} bash -c '
    p="$1"; m=$(md5sum < "assets/$p" | cut -d" " -f1)
    curl -sI -m 20 "$H/storage/v1/object/public/eltar-media/$p" | tr -d "\r\"" | grep -qi "^etag: *\(W/\)\?$m" && exit 0
    c=$(curl -s -o /dev/null -w "%{http_code}" -m 60 -X PUT --data-binary "@assets/$p" "$B/$(cat "$F")/media/$p"); echo "$c $p"' _ {} ;;
*) sed -n 2,7p "$0"; exit 1 ;;
esac
