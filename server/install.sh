#!/usr/bin/env bash
# Установка «Хроник Эльтара» на свой сервер (Ubuntu 22.04 / 24.04 или Debian 12, от имени root).
#   репозиторий закрыт: скопировать этот файл на сервер и запустить с ELTAR_REPO=адрес по ключу (README, «Свой сервер»)
# Можно запускать повторно: установленное не ломает, данные не трогает.
set -euo pipefail
REPO=${ELTAR_REPO:-https://github.com/vitalya2078-cloud/vk-game-bot.git}
DIR=/opt/eltar ENVF=/etc/eltar.env
say() { printf '\n\033[1;33m%s\033[0m\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Запустите от имени root"; exit 1; }

say "1/6 Программы"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq git curl unzip postgresql ca-certificates
if [ ! -x /usr/local/bin/deno ]; then
  case "$(uname -m)" in x86_64) A=x86_64 ;; aarch64) A=aarch64 ;; *) echo "Процессор $(uname -m) не поддерживается"; exit 1 ;; esac
  T=$(mktemp -d); V=v2.9.9
  curl -fL --retry 3 "https://github.com/denoland/deno/releases/download/$V/deno-$A-unknown-linux-gnu.zip" -o "$T/d.zip" ||
    curl -fL --retry 3 "https://dl.deno.land/release/$V/deno-$A-unknown-linux-gnu.zip" -o "$T/d.zip"
  unzip -oq "$T/d.zip" -d /usr/local/bin; chmod 755 /usr/local/bin/deno; rm -rf "$T"
fi
# на сервере с 1 ГБ памяти нужен запас
if [ "$(swapon --noheadings | wc -l)" = 0 ] && [ "$(free -m | awk '/^Mem/{print $2}')" -lt 3000 ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile && echo "/swapfile none swap sw 0 0" >>/etc/fstab || echo "без файла подкачки"
fi

say "2/6 Код бота"
id eltar >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/eltar --shell /usr/sbin/nologin eltar
if [ -d $DIR/.git ]; then git -C $DIR pull --ff-only -q; else git clone -q --depth 1 $REPO $DIR; fi

say "3/6 База"
systemctl enable --now postgresql
if [ ! -f $ENVF ]; then
  PASS=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  cd /
  runuser -u postgres -- psql -qtc "select 1 from pg_roles where rolname='eltar'" | grep -q 1 || runuser -u postgres -- psql -qc "create role eltar login"
  runuser -u postgres -- psql -qc "alter role eltar password '$PASS'"
  runuser -u postgres -- psql -qtc "select 1 from pg_database where datname='eltar'" | grep -q 1 || runuser -u postgres -- psql -qc "create database eltar owner eltar"
  say "4/6 Ключ сообщества ВК"
  echo "Вставьте ключ доступа сообщества и нажмите Enter. Символы на экране не появятся, так и нужно."
  read -rs VK </dev/tty; echo
  [ ${#VK} -gt 40 ] || { echo "Это не похоже на ключ: слишком короткий. Запустите ещё раз."; exit 1; }
  umask 077
  printf 'ELTAR_VK_TOKEN=%s\nELTAR_DB_URL=postgres://eltar:%s@127.0.0.1:5432/eltar\n' "$VK" "$PASS" >$ENVF
  umask 022
fi
chmod 600 $ENVF

say "5/6 Службы"
cat >/etc/systemd/system/eltar.service <<'U'
[Unit]
Description=Хроники Эльтара
After=network-online.target postgresql.service
Wants=network-online.target
[Service]
User=eltar
WorkingDirectory=/opt/eltar
EnvironmentFile=/etc/eltar.env
Environment=DENO_DIR=/var/lib/eltar/deno
ExecStart=/usr/local/bin/deno run --allow-net --allow-env --allow-read --no-prompt server/main.ts
Restart=always
RestartSec=5
TimeoutStopSec=35
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=/var/lib/eltar
PrivateTmp=true
[Install]
WantedBy=multi-user.target
U
cat >/etc/systemd/system/eltar-backup.service <<'U'
[Unit]
Description=Ночная копия базы Эльтара
[Service]
Type=oneshot
ExecStart=/usr/local/bin/eltar backup
U
cat >/etc/systemd/system/eltar-backup.timer <<'U'
[Unit]
Description=Копия базы Эльтара каждую ночь
[Timer]
OnCalendar=*-*-* 00:20:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
U
install -m 755 $DIR/server/eltar.sh /usr/local/bin/eltar
systemctl daemon-reload
systemctl enable --now eltar-backup.timer
eltar db migrate

say "6/6 Готово"
echo "Сервер готов, бот пока НЕ запущен: игроки играют на старом месте."
echo "Перенести игроков и запустить здесь: eltar move"
