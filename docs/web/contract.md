# Веб-версия «Хроник Эльтара»: общий договор

Одна игра, один герой: браузер и бот ВК работают с той же базой и теми же правилами (`engine.ts`). Веб ничего не считает сам, только показывает и отправляет действия.
Приоритет - телефон (360×640 и больше, вертикально), затем компьютер. Слабые телефоны: без фреймворков, без сборки, без внешних CDN и шрифтов по сети. ES-модули, CSS, canvas.

## Где что лежит
- `web/` - статический сайт (GitHub Pages, адрес https://vitalya2078-cloud.github.io/vk-game-bot/, все пути относительные).
  `web/img/` - копии `assets/media/*.jpg` при публикации (в git не дублировать; локальный сервер отдаёт из `assets/media`).
- `supabase/functions/eltar/web.ts` - серверная часть, `tests/web.test.ts` - её тесты, `server/webdev.ts` - локальный стенд (PGlite + поддельный ВК + раздача `web/`).
- Адрес API: `https://borubfgvjhntepnijxxo.supabase.co/functions/v1/eltar/api`; на localhost - `/api` того же сервера.

## Вход
Кнопка в боте «🌐 Играть в браузере» выдаёт личную ссылку `…/#k=<разовый ключ>`: живёт 10 минут, срабатывает один раз. Сайт меняет ключ на сессию (30 дней) и сразу убирает его из адреса. В базе только хеши.
Без сессии сайт показывает ворота: вступление и кнопку в бота `https://vk.me/club244347792?ref=web`.

## API: POST, JSON, ответ всегда JSON
Заголовок `Authorization: Bearer <сессия>` (кроме login). Ошибка: `{ "error": "текст для игрока", "code": "auth|slow|bad|busy" }`, статус 401/429/400/503.
- `{op:"login", k}` → `{session}` 
- `{op:"state"}` → `{state}`
- `{op:"press", p:<payload кнопки>}` → `{view, snack?, notes?, state}`; `notes:[текст]` - вести отдельной карточкой (титул первопроходца, приветствие героя)
- `{op:"say", text}` → то же (ввод имени, поиск, числа)
- `{op:"logout"}` → `{ok:true}`

`view` = `{ at, text, pic?, who?, turn?, rows:[[{l, c, p?, url?}]], cards?:[{title,text,pic?,buttons}] }` или null, если сменилась только всплывашка (например, ошибка игры «мало золота»: статус 200, `view:null`, текст в `snack`).
- `at` - действие экрана: `a` нажатой кнопки; если слово из `say` открыло раздел - его действие, иначе `say`.
- `pic` - ключ картинки (`loc_3`, `boss_chief`, `cls_mage`, `pet_wolf`), файл `img/<ключ>.jpg`. `c`: `primary|positive|negative|secondary`.
- `who` - кто говорит: `zhdan|mirra|kip|orren`, только у сцен дороги и решений (`rd`, `rdX`, `fate`, `fateX`), где он есть.
- `turn` - строки последнего хода боя. Есть и в экране конца боя, когда `state.battle` уже null.
- `cards` - карусель; `rows` тогда пустые. Сейчас бот каруселей не шлёт, поле на будущее. Кнопок, закрытых на сайте, в `rows` нет, строк меню о них - тоже.
Любой экран бота доступен так сразу. Самые частые экраны рисуются своими из `state`, остальные - общим красивым рендером `view`.

`state` = {
  hero: null | { num, name, cls, clsName, emoji, skill:{name,about}, level, xp, xpNeed, gold, gems, energy, energyMax, energyIn (минут до следующей, 0 - полная), hp, maxHp, hpIn (минут до полного, 0 - полное или идёт бой), power, stats:{atk,matk,def,mdef,crit,critK,dodge,haste}, potions:{small,big}, mats:{ore,herb,stone}, title?, guild?, askName:bool,
    tut: null | { i (с нуля), n, ready:bool, title, hint, gift, b:<подпись кнопки>, p } },   // первые шаги; ready - `p` забирает подарок
  battle: null | { loc, locName, turn, mob:{key,name,emoji,lvl,hp,maxHp,boss,elite,type:"p" оружие|"m" чары|"x" и то и другое}, cd, skillCd, wind:null|{k,t,hint}, counter:bool, chain, rage:bool, log:[до 6 строк], fresh:[строки только что сделанного хода; пусто у op state], potions:{left,limit,have}, cons:[{k,e,name,n}], canAuto:bool, canFlee:bool, hunt:bool, rift:<строка правила перелома или "">, tower:null|{wave,xp,gold,boons:[{id,e,n,about}],offer:null|[{id,e,n,about}]}, first:bool, pic },
  gear: { slots:[{slot,name,emoji,item:null|Item}], inv:[Item, сильные сверху], invMax },
    Item = { i (= item.id, его ждут кнопки it/eq/sell/sl; номер места не нужен), name, emoji, slot, rar (0..6, семь ступеней), rarName, lvl, up, power, stats:[{n,v,pct?}], diff:[{n,v,pct?}] (что изменится, если надеть; у надетой пусто), need (уровень вещи), sell (цена скупки), foreign:bool, better:bool (войдёт в «Надеть лучшее»; в бою всегда false) }
  map: [{ id, name, emoji, minLevel, open, current, mobs?:[от,до], bossReady, bossDone, boss:null|{name,emoji,done,need,p} (null у закрытой земли), pic, about ("" у закрытой) }],
  places: [{ key (= p.a), name, emoji, p:<payload>, dot:bool, locked?:<уровень> }],   // все разделы игры, dot - там есть что забрать или сделать; `ev` есть только во время ярмарки
  next: [{ b:<подпись>, p, why }],   // «что дальше», без первых шагов: они в hero.tut
  daily: { ready:bool }, pet: null|{name,emoji,level,pic},
  clues: null | { have, need:3 },   // улики текущей главы; null - глава ещё закрыта или всё пройдено
  auto: null | { unit:"fights"|"min", left },   // идёт автобой
  tower: null | { best, left (попыток сегодня), energy },
  away?: <полных часов с прошлого сохранения героя>,   // верно в первом `state` после входа; после нажатия снова 0
  classes?: [{ id, name, emoji, about, role, diff, skill:{name,about}, pros, cons, pic, p }]   // только когда hero = null
}
Без героя: hero, battle, gear, pet, clues, auto, tower = null, списки пустые. Поля, которых не хватает, добавлять в этот файл, а не выдумывать молча.

## Что сервер не пускает
- Работает белый список действий (`ALLOWED` в `web.ts`): остальное - 400 `bad`. Закрыты админские и владельческие экраны, всё о беседах, дуэли по кнопкам беседы, `card` и `brg` (грузят картинку в ВК), `web`. Кнопки с `o` и `cp` тоже.
- Тело до 4 КБ, кнопка до 255 знаков и плоская. Чужой Origin - 403. Игрок всегда берётся из сессии.
- `sell` вещи с `rar >= 2` или `up > 0` без `ok:1` вернёт `view` с вопросом; если сайт спросил сам, шлёт `{a:"sell",i,ok:1}`.
- `drink` понимает, куда вернуться: `r` = `hero|map|hunt|gear`.
- Сразу после `/#k=` старые ссылки игрока не действуют; живут не больше 5 сессий, шестая вытесняет самую давнюю.

## Правила
- Все тексты по-русски, игроку на «вы», без длинных тире (только «-»), без техники и служебных слов. Мир, имена и тексты свои.
- Управление беседами, админские и владельческие экраны (фонд, рассылки, adm) в веб не попадают.
- Казино только на игровое золото. Кристаллы за деньги - только ссылкой в сообщество.
- Доступность: кнопки не меньше 44px, контраст, `prefers-reduced-motion`, звук выключен по умолчанию.
- Ничего игрового не исполнять как HTML: имена и тексты игроков только через textContent.
