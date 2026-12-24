#!/usr/bin/env bash
# Выкладка сайта: собрать, проверить, положить в копию репозитория GitVerse, показать разницу.
#
#   docs/gaid/vykladka.sh --repo <копия репозитория сайта> --proverka <скрипт QA> [--commit ["Описание"]]
#
# Без --commit файлы кладутся в копию, но коммита нет: можно посмотреть глазами и запустить ещё раз с --commit.
# Проверка получает одним доводом папку со сборкой (.py, .mjs/.cjs/.js, .sh или исполняемый файл); код не 0 - стоп,
# копия репозитория остаётся как была. Без проверки: --bez-proverki, но тогда коммита не будет.
# Лишние страницы удаляются, .git и .gitverse не трогаются. Push скрипт не делает, токенов не знает.
#
# Порядок: git -C <копия> pull --ff-only; vykladka.sh ... ; vykladka.sh ... --commit "Что нового"; git -C <копия> push
#
# ОТКАТ
#   Положили, но не закоммитили:   git -C <копия> restore . && git -C <копия> clean -fd
#   Последняя выкладка плохая:     git -C <копия> revert --no-edit HEAD
#   Вернуться к версии <коммит>:   git -C <копия> restore --source=<коммит> --staged --worktree . ':!.gitverse'
#                                  git -C <копия> commit -m "Откат на <коммит>"      (список: git log --oneline)
#   После любого коммита отката - обычный push, история не переписывается. Сайт обновляется через минуту-другую.
#   Потом поправить исходники в docs/gaid, иначе следующая выкладка вернёт ошибку.
set -euo pipefail
H=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
die(){ echo "Стоп: $*" >&2; exit 1; }
REPO='' PROV='' BEZ='' COMMIT='' MSG='Обновление сайта'
while [ $# -gt 0 ]; do case $1 in
  --repo) [ $# -gt 1 ] || die 'после --repo нужна папка'; REPO=$2; shift 2;;
  --proverka) [ $# -gt 1 ] || die 'после --proverka нужен скрипт'; PROV=$2; shift 2;;
  --bez-proverki) BEZ=1; shift;;
  --commit) COMMIT=1; shift; if [ $# -gt 0 ] && [ "${1#--}" = "$1" ]; then MSG=$1; shift; fi;;
  -h|--help) sed -n '2,/^set /{/^set /d;s/^# \{0,1\}//;p}' "$0"; exit 0;;
  *) die "не знаю ключ $1 (см. --help)";;
esac; done
[ -n "$REPO" ] || die 'укажите --repo <копия репозитория сайта>'
[ -n "$PROV" ] || [ -n "$BEZ" ] || die 'укажите --proverka <скрипт> или --bez-proverki'
[ -z "$PROV" ] || [ -f "$PROV" ] || die "нет скрипта проверки: $PROV"
[ -z "$COMMIT" ] || [ -n "$PROV" ] || die 'коммит только после проверки: нужен --proverka'
[ -d "$REPO" ] || die "нет папки $REPO"
REPO=$(cd "$REPO" && pwd -P)
# только корень репозитория сайта: иначе можно стереть чужое
[ "$(git -C "$REPO" rev-parse --show-toplevel 2>/dev/null)" = "$REPO" ] || die "$REPO: не корень репозитория"
[ -d "$REPO/.gitverse" ] && [ -f "$REPO/.nojekyll" ] || die "$REPO: не похоже на репозиторий сайта (нет .gitverse или .nojekyll)"
git -C "$REPO" rev-parse -q --verify HEAD >/dev/null || die "$REPO: нет ни одного коммита"

T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
# слепок рабочих файлов через отдельный индекс: настоящий индекс не меняется
slepok(){ rm -f "$T/index"; GIT_INDEX_FILE=$T/index git -C "$REPO" add -A && GIT_INDEX_FILE=$T/index git -C "$REPO" write-tree; }
METKA=$(git -C "$REPO" rev-parse --absolute-git-dir)/vykladka
SEYCHAS=$(slepok)
if [ "$SEYCHAS" != "$(git -C "$REPO" rev-parse 'HEAD^{tree}')" ] && [ "$SEYCHAS" != "$(cat "$METKA" 2>/dev/null || true)" ]; then
  git -C "$REPO" status --short >&2; die 'в копии чужие незакоммиченные правки, они бы пропали'
fi

echo '== Сборка'; python3 "$H/build.py" "$T/sait"
if [ -n "$PROV" ]; then
  PROV=$(cd "$(dirname "$PROV")" && pwd)/$(basename "$PROV"); echo "== Проверка: $PROV"
  case $PROV in *.py) R=(python3);; *.mjs|*.cjs|*.js) R=(node);; *.sh) R=(bash);; *) R=();; esac
  ${R[@]+"${R[@]}"} "$PROV" "$T/sait" || die 'проверка не прошла, копия репозитория не тронута'
else echo '== Проверка пропущена (--bez-proverki)'; fi

echo "== Кладу в $REPO"
find "$REPO" -mindepth 1 -maxdepth 1 ! -name .git ! -name .gitverse -exec rm -rf -- {} +
cp -R "$T/sait/." "$REPO/"
NOVOE=$(slepok); echo "$NOVOE" > "$METKA"
if git -C "$REPO" diff --quiet HEAD "$NOVOE"; then echo '== Разницы нет, коммитить нечего'; exit 0; fi
echo '== Разница с последним коммитом (A новое, M изменено, D удалено)'
git --no-pager -C "$REPO" diff --no-renames --name-status HEAD "$NOVOE"
git --no-pager -C "$REPO" diff --no-renames --shortstat HEAD "$NOVOE"
if [ -n "$COMMIT" ]; then
  git -C "$REPO" add -A; git -C "$REPO" commit -q -m "$MSG"; rm -f "$METKA"
  echo "== Коммит: $(git -C "$REPO" log -1 --oneline). Push вручную: git -C $REPO push"
else echo '== Коммита нет. Посмотрите и запустите ещё раз с --commit "Что нового"'; fi
