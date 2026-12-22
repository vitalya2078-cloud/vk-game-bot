# Стиль веб-версии: шпаргалка верстальщика

Образ: тёплые сливовые сумерки, мёд, персик и роза. Округлые шрифты, мягкие плашки, медовая кнопка с бортиком - главное действие; реплики - светлым облачком; герой в лагере и картина на входе - в живой капле (`paintScene(…, { blob: true })`).
Всё вживую: `web/art.html` (`?v=home|map|fight|bag|kit` - один раздел). Разметку проще всего копировать оттуда.

Подключение: `css/base.css`, затем `css/ui.css`. В `<head>`: `viewport-fit=cover`, `theme-color` `#241f33`.
CSP: шрифты и картинки только свои (`font-src 'self'`, `img-src 'self' data:`).

## Правила
- Главная кнопка `.btn--main` - одна на экран. Праздничная панель `.panel--rich` - не чаще одной.
- Плашка `.paper` - для речи, заданий и карты; числа и списки вещей - на `.panel`. Панель в панель не класть.
- Доли полос и опыта - через `el.style.setProperty("--v", 0..1)`. Ширину не трогать.
- Анимировать только `transform` и `opacity`. Движение само гаснет при `prefers-reduced-motion` и при классе `is-calm` на `<html>`; в canvas проверять отдельно.
- Кнопка-значок без подписи обязана иметь `aria-label`; значки - `aria-hidden="true"`.
- Тексты игроков - только `textContent`. Мельче 13px текста нет.
- Своих цветов в разметке не заводить, брать переменные.

## Переменные (base.css)
| Что | Имена |
|---|---|
| Фон | `--night-0..2` страница, `--hide-0..2`, `--card` плашка, `--line`, `--line-2` линии |
| Краски | `--acc` мёд (главное, выбор, ссылка), `--acc-d` бортик, `--acc-0` подложка значка, `--rose`, `--coin`, `--hp`, `--energy`, `--xp`, `--skill` |
| Текст | `--text`, `--text-2`, `--text-3`, `--on` (на медовой кнопке), `--cream` и `--cream-ink` (облачко реплики), `--text-good`, `--text-bad`, `--text-warn` |
| Редкости | `--r0`..`--r6`; внутри `[data-r]` - просто `--r` |
| Земля | `--land`, ставится атрибутом `data-land="1..10, 99"` |
| Отступы | `--s1` 4, `--s2` 8, `--s3` 12, `--s4` 16, `--s5` 24, `--s6` 36, `--s7` 56 |
| Шрифты | `--f-title` Balsamiq Sans (заголовки, кнопки, вкладки), `--f-text` M PLUS Rounded 1c (текст), лицензии в `web/fonts/OFL.txt`; `--t-xs` 13 … `--t-xxl` 30 |
| Скругления | `--rad` 10, `--rad-2` 16, `--rad-3` 22 |
| Движение | `--d1` 120, `--d2` 240, `--d3` 480 мс, `--ease` |
| Каркас | `--top-h`, `--tabs-h`, `--col` (ширина колонки), `--edge` (поле), `--safe-t/b/l/r` |
| Слои | `--z-top` 20, `--z-tabs` 30, `--z-sheet` 50, `--z-toast` 70 |

Текст: `.h-title`, `.h1`, `.h2`, `.small`, `.muted`, `.good`, `.bad`, `.warn`. Раскладка: `.stack` (столбик), `.line` + `.grow` (строка), `.wrap`, `.sr` (только для чтеца).

## Значок
`<svg class="ico" aria-hidden="true"><use href="icons.svg#i-map"/></svg>` - цвет от текста, размер 1.5em.
В JS создавать через `createElementNS`. Имена:
- вкладки: `book map hunt bag town hero`
- слоты (совпадают со `slot` из state): `weapon offhand armor gloves boots amulet`
- ресурсы: `gold gem energy hp xp power`
- бой: `strike skill guard potion flee windup counter auto bomb`
- характеристики: `atk matk def mdef crit dodge haste` (здоровье - `hp`, сила крита - `crit`)
- места: `quest guild arena shop forge tavern pet boss tower chest fish crown`
- говорящие: `antler compass goblin lantern dice key`
- служебные: `up lock check close back next clock gear sound mute search`

## Один экран, без прокрутки (stage.css, book.js)
Это игра, а не страница: ни один экран не прокручивается.
- **Сцена и пульт** (`screen.stage`, класс `is-stage`): сверху картина земли, снизу пульт с кнопками. Лагерь, карта, город, люди, вход, выбор класса.
- **Медальоны** `rails(ctx, tab, left, right)` в places.js: круглые кнопки по краям сцены. Что не влезло, уходит в «Ещё».
- **Книга** `book(node, { fill, key, room })`: длинное содержимое режется на страницы `.leaf` (стрелки, точки, свайп, колесо, клавиши). `.view__main` и `.is-pin` прижаты к низу, `.signs` и `.is-top` к верху. Листы (`sheet()`) листаются так же.
- Лёжа вкладки встают столбиком слева, за ними сцена и пульт. Экран ниже 700px ужимает отступы и плитки.
- Новый экран проверять `tests/web-e2e.mjs` на 360x740, 360x600, 667x375 и `--wide`.

## Каркас
```html
<div class="app" data-land="3">            <!-- + is-battle в бою: вкладки прячутся -->
  <header class="top">…</header>
  <div class="scene">…</div>
  <main class="page">…</main>
  <nav class="tabs">…</nav>
  <div class="sheet">…</div>
  <div class="toasts" role="status"></div>
</div>
```
Порядок именно такой. До 960px - одна колонка; от 960px сцена слева на всю высоту, вкладки - закладками у края книги, содержимое в колонке справа. Разметка та же, ничего перестраивать не надо. `.scene` нужна всегда (на широком экране это левая половина).

**Сцена**
```html
<div class="scene">                         <!-- scene--low: низкая на телефоне, для карты, сумки, города -->
  <img class="scene__pic" src="img/loc_3.jpg" alt="Руины Эльтара">
  <svg class="scene__hills" …>              <!-- горы, видны только на широком; взять из art.html -->
  <div class="scene__cap"><h1 class="h-title">…</h1><p>…</p></div>   <!-- или .foe в бою -->
</div>
```
**Шапка**
```html
<header class="top">
  <button class="face" style="--v:.64" aria-label="Ваш герой, уровень 14">  <!-- кольцо = опыт -->
    <img src="img/cls_mage.jpg" alt=""><span class="face__lvl">14</span></button>
  <div class="top__bars">…две .bar.bar--num…</div>
  <div class="top__purse"><span class="coin">[gold]12 480</span><span class="coin coin--gem">[gem]36</span></div>
</header>
```
Здесь и ниже `[имя]` - значок `.ico`. Золото от миллиона сокращать: «1,2 млн».

**Вкладки**: `<nav class="tabs"><a|button class="tab" aria-current="page">[book]<span>Летопись</span><i class="dot"></i></button>…`. Активная - по `aria-current="page"`. До пяти штук.

## Компоненты
**Кнопки** `.btn`: `[значок]Текст`. Цвет из `view.rows[].c`: `primary` → `.btn--primary`, `positive` → `.btn--positive`, `negative` → `.btn--negative`, `secondary` → без добавки (`.btn--secondary` тоже можно).
Ещё: `.btn--main`, `.btn--wide`, `.btn--icon`; подпись в две строки - `<span>Улучшить<small>1 200 золота</small></span>`. Состояния: `disabled` или `aria-disabled="true"` (для ссылок и когда по нажатию надо объяснить причину; действует и на `.tile`, `.act`), `.is-busy` + `aria-busy`.
Ряды: `.rows > .row > .btn` (в ряду делят ширину поровну; на 360px для слов до 3 в ряд, для чисел до 5).

**Панели**: `.panel`, `.panel.panel--rich`, `.paper`. Шапка: `<div class="panel__head">[quest]<h3 class="h2">…</h3><span class="tag">3 из 5</span></div>`.
**Заголовок раздела**: `<h2 class="rule">Что дальше</h2>`. **Метка**: `.tag`, `.tag--hot`. **Награда**: `.coin`, `.coin--gem`, `.coin--energy`, `.coin--xp`.
**Слово Летописца**: `<div class="paper"><p class="saga saga--cap">…</p></div>`; `--cap` - красная буквица, только если текст начинается с буквы и занимает от 2 строк. `.saga` сохраняет переводы строк, годится для `view.text`.

**Полоса**
```html
<span class="bar bar--num bar--energy" style="--v:.4" role="meter" aria-label="Силы" aria-valuemin="0" aria-valuenow="8" aria-valuemax="20">
  <i class="bar__lag"></i>                  <!-- светлый след потери, для здоровья -->
  <span class="bar__num">[energy]8/20<span>+1 через 4 мин</span></span>
</span>
```
Цвет: без добавки - здоровье, `--energy`, `--xp`, `--skill`. Высота: 10px, `--num` 19px, `--big` 24px. `.is-low` - мерцает, когда здоровья мало. С подписью сверху: `<div class="meter"><p class="meter__cap"><span>Опыт</span><b>…</b></p><span class="bar bar--xp">…</div>`. На `.bar--xp` цифры внутрь не класть (светлое на светлом).

**Реплика персонажа**
```html
<figure class="say">                        <!-- say--right: медальон справа -->
  <span class="seal" data-who="zhdan">[antler]</span>   <!-- вместо значка можно <img> -->
  <blockquote class="say__box"><p class="say__who"><b>Ждан</b><span>егерь</span></p><p class="say__text">…</p></blockquote>
</figure>
```
`data-who` - ключ из `WHO` (`js/texts.js`), от него цвет эмали. Знаки: `chron` book, `zhdan` antler, `mirra` compass, `kip` goblin, `orren` lantern, `bran` forge, `grims` shop, `ivetta` potion, `born` dice, `torvald` key. `.seal--s` - 48px, отдельно от реплики.

**Вещь**: `data-r` = `rar` (0..6: обычный, необычный, редкий, эпический, легендарный, мифический, героический). Рамки отличаются и убором, не только цветом.
```html
<button class="cell" data-r="4" aria-label="Посох зари, легендарный">[weapon]
  <span class="cell__up">+7</span><span class="cell__lvl">15</span><span class="cell__mark">[up]</span></button>
```
`.cell__mark`: `better` → `[up]`; `foreign` → класс `.is-foreign` и `[close]`. Выбрана - `.is-on`. Пустая - без `data-r`, внутри значок слота или ничего.
Сетка сумки `.bagged`. Строка: `<div class="item" data-r="4"><span class="cell" data-r="4">…</span><div><p class="item__name">…</p><p class="item__sub">…</p></div><button class="btn">…</button></div>` (`item__sub` короткий, подробности в листе).
Кукла: `.doll` - сначала 3 ячейки левого столбца, затем `<div class="doll__hero"><img></div>`, затем 3 правого; ячейки одним тегом `button`.
Характеристики: `<dl class="stats"><div>[atk]<dt>Физ. атака</dt><dd>38</dd></div>…</dl>`.

**Лист снизу**
```html
<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh">   <!-- открыт: + is-open -->
  <button class="sheet__veil" tabindex="-1" aria-label="Закрыть"></button>
  <div class="sheet__body">
    <div class="sheet__head"><h2 class="h1" id="sh">…</h2><button class="btn btn--icon" aria-label="Закрыть">[close]</button></div>
    <div class="sheet__scroll stack">…</div>
    <div class="sheet__foot row">…кнопки…</div>
  </div>
</div>
```
Фокус, Esc и запрет прокрутки фона - на JS.
**Всплывашка**: в `.toasts` добавить `<div class="toast toast--gold|good|bad">[gold]<span>…</span></div>`; через 3 с `.is-out`, ещё через 260 мс удалить. Больше трёх сразу не держать.
**Метка-точка**: `<i class="dot"></i>` внутрь `.tab`, `.tile`, `.btn`, `.cell` (или любого `position: relative`); с числом `<i class="dot dot--num">3</i>`.

**Список дел**
```html
<ul class="deeds"><li class="deed is-ready">   <!-- is-ready: забрать, is-done: сделано -->
  <span class="deed__mark">[check]</span>
  <div><p class="deed__name">…</p><p class="deed__sub">1 из 2</p><span class="bar bar--xp" style="--v:.5"></span></div>
  <button class="btn btn--primary">Забрать</button></li></ul>
```
**«Что дальше»** (`state.next`): `<button class="go">[boss]<span><b>подпись</b><span>почему</span></span>[next]</button>`.

**Карта земель**
```html
<div class="paper"><ol class="route"><li>     <!-- is-end: дальше тропа закрыта (бледная) -->
  <button class="land is-here" data-land="3" aria-current="true">   <!-- is-here | is-shut + disabled -->
    <span class="land__pic"><img src="img/loc_3.jpg" alt="" loading="lazy"><span class="land__sign">[boss]</span></span>
    <span><span class="land__name">…</span><span class="land__sub">Уровни 10-16</span><span class="wrap"><span class="tag">…</span></span></span>
  </button></li>…</ol></div>
```
`land__sign`: `[check]` босс побеждён, `[boss]` босс ждёт, `[lock]` закрыто. Чередование сторон само. `is-end` ставить на `li` последней открытой земли и всех закрытых.

**Разделы** (`state.places`): `.tiles > button.tile`: `[arena]<span>Арена</span>` или с картинкой `.tile.tile--pic`: `<img><span>Таверна</span>`. Закрыто: `disabled`, `[lock]`, `<small>с 20 уровня</small>`.
**Карусель** (`view.cards`): `.cards > article.card`: `<img><div class="card__body"><h3 class="h2">…</h3><p class="small muted">…</p><button …></div>` (кнопок несколько - обернуть в `.rows`).

**Бой**: на `.app` класс `is-battle`. В сцене `.foe`: `<div class="foe__name"><b>имя</b><span class="tag tag--hot">[boss]16 ур.</span></div>` и `.bar.bar--big`. Замах: `<div class="windup" role="alert">[windup]<p><b>…</b>подсказка</p></div>`. Журнал: `<ul class="log">`, новое сверху.
Действия: `<div class="dock"><div class="acts">` и кнопки `.act.act--strike`, `.act.act--skill`, `.act` ([значок]подпись, счётчик `<span class="act__n">3</span>`). Совет при замахе - `.is-hint` на защиту. Умение на перезарядке - `disabled` и `.act__n` с числом ходов. `.dock` закреплена внизу вместо вкладок.

**Поле**: `<label class="field"><span>Имя</span><input class="input"></label>`, ошибка - `aria-invalid="true"`.
**Загрузка**: `.bone` (строка), `.bone--pic`, `.bone--round`, `.bone--btn`, обёртка с `aria-busy="true"`.
**Пусто**: `<div class="empty"><span class="empty__sign">[chest]</span><h3 class="h2">…</h3><p>…</p><button class="btn btn--primary">…</button></div>`.

Шрифты: `web/fonts/`, подмножества из `assets/fonts`, лицензия рядом (OFL.txt). Эмодзи и редкие знаки рисует система.
