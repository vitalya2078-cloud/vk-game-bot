#!/usr/bin/env bash
# Выпуск при закрытом репозитории: код и картинки уходят на склад (функция eltar-kod), оттуда их берёт сборка Supabase.
#   bash scripts/vypusk.sh klyuch - новый разовый ключ на 20 минут; печатает SQL с его отпечатком: выполнить в базе
#   bash scripts/vypusk.sh kod    - код последнего коммита в базу (его читает нейросеть хозяина)
#   bash scripts/vypusk.sh sborka - собрать HEAD в один файл, положить в ветку vypusk и напечатать адрес для import.
#                                   У закрытого репозитория в адресе ключ GitHub на несколько минут и на один этот файл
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
  ;;
sborka)
  D=$(mktemp -d); trap 'git worktree remove --force "$D/w" 2>/dev/null || true; rm -rf "$D"' EXIT
  SHA=$(git rev-parse HEAD); git worktree add -q --detach "$D/w" HEAD
  build() { # имя файла сборки, вход, порт проверки
    (cd "$D/w" && deno run -A npm:esbuild@0.25.5 "supabase/functions/eltar/$2" --bundle --format=esm --target=esnext --charset=utf8 --log-level=warning \
      '--external:https://*' '--external:npm:*' '--external:node:*' --outfile="$D/$1")
    # запускается ли файл сам по себе: Deno.serve стоит последней строкой, до неё должны загрузиться все модули
    (cd "$D" && ELTAR_VK_TOKEN=x ELTAR_TG_TOKEN=x SUPABASE_DB_URL=postgres://a:a@127.0.0.1:1/a SUPABASE_URL=https://x.supabase.co DENO_SERVE_ADDRESS=tcp:127.0.0.1:$3 timeout 6 deno run --no-lock -A "$1" >"$D/$1.log" 2>&1 || true) &
    OK=; for _ in $(seq 20); do sleep 0.5; grep -qi "listening on" "$D/$1.log" && OK=1 && break; done
    [ "$OK" ] || { echo "сборка $1 не запускается"; cat "$D/$1.log"; exit 1; }
  }
  build eltar.js index.ts 8791; build eltar-tg.js indextg.ts 8792
  T1=$(for f in eltar.js eltar-tg.js; do printf '100644 blob %s\t%s\n' "$(git hash-object -w "$D/$f")" $f; done | git mktree)
  C1=$(git commit-tree "$T1" -m "Сборка $SHA"); git push -q -f origin "$C1:refs/heads/vypusk"
  R=$(git remote get-url origin | sed -E 's#.*[/:]([^/]+/[^/]+)$#\1#; s#\.git$##')
  ls -la "$D/eltar.js" | awk '{print "сборка, байт:", $5}'
  for f in eltar-tg.js eltar.js; do gh api "repos/$R/contents/$f?ref=$C1" --jq .download_url; done ;;
media)
  export F B H
  find assets -type f -printf '%P\n' | sort | xargs -P 6 -I{} bash -c '
    p="$1"; m=$(md5sum < "assets/$p" | cut -d" " -f1)
    curl -sI -m 20 "$H/storage/v1/object/public/eltar-media/$p" | tr -d "\r\"" | grep -qi "^etag: *\(W/\)\?$m" && exit 0
    c=$(curl -s -o /dev/null -w "%{http_code}" -m 60 -X PUT --data-binary "@assets/$p" "$B/$(cat "$F")/media/$p"); echo "$c $p"' _ {} ;;
*) sed -n 2,7p "$0"; exit 1 ;;
esac
