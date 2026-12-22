#!/usr/bin/env bash
# Управление ботом на сервере: eltar move | back | update | status | logs | backup | restore ФАЙЛ | db ...
set -euo pipefail
DIR=/opt/eltar ENVF=/etc/eltar.env BK=/var/backups/eltar
OLD=${ELTAR_OLD_URL:-https://borubfgvjhntepnijxxo.supabase.co/functions/v1/eltar}
[ "$(id -u)" = 0 ] || { echo "Запустите от имени root"; exit 1; }
as() { ( set -a; . $ENVF; set +a; export DENO_DIR=/var/lib/eltar/deno; cd $DIR; runuser -u eltar -- "$@" ); }
db() { as /usr/local/bin/deno run -A --no-prompt server/db.ts "$@"; }
case "${1:-}" in
  move)
    if systemctl is-active -q eltar; then echo "Бот уже работает здесь. Повторный перенос затёр бы новые данные старыми."; exit 1; fi
    if [ -f /var/lib/eltar/moved ] && [ "${2:-}" != --again ]; then echo "Данные уже переносили. Запустить бота: systemctl start eltar. Перенести заново, потеряв здешние данные: eltar move --again"; exit 1; fi
    db migrate; db move "$OLD"; touch /var/lib/eltar/moved
    systemctl enable --now eltar; sleep 8; systemctl --no-pager -n 5 status eltar || true ;;
  back)
    systemctl disable --now eltar; db back "$OLD"; curl -fsS "$OLD?setup=1"; echo
    echo "Бот снова работает в Supabase с данными на момент переезда." ;;
  update)
    git -C $DIR pull --ff-only; install -m 755 $DIR/server/eltar.sh /usr/local/bin/eltar
    "$0" backup; db migrate; systemctl restart eltar; sleep 5; systemctl is-active eltar ;;
  status) systemctl --no-pager -n 10 status eltar || true; curl -fsS http://127.0.0.1:8787/ || true; echo; free -m; df -h / ;;
  logs) journalctl -u eltar -n "${2:-100}" --no-pager ;;
  backup)
    install -d -m 700 $BK; F=$BK/eltar-$(date +%F-%H%M).dump
    ( set -a; . $ENVF; pg_dump -Fc -n eltar -n public "$ELTAR_DB_URL" >"$F.part" ); mv "$F.part" "$F"; chmod 600 "$F"
    ls -1t $BK/*.dump | tail -n +15 | xargs -r rm -f; echo "копия: $F ($(du -h "$F" | cut -f1))" ;;
  restore)
    [ -f "${2:-}" ] || { ls -lh $BK; echo "Укажите файл: eltar restore $BK/имя.dump"; exit 1; }
    systemctl stop eltar; "$0" backup
    ( set -a; . $ENVF; pg_restore --clean --if-exists --no-owner -d "$ELTAR_DB_URL" "$2" ); systemctl start eltar ;;
  db) shift; db "$@" ;;
  *) echo "eltar move - перенести игроков и запустить; back - вернуть в Supabase; update - обновить; status; logs; backup; restore ФАЙЛ" ;;
esac
