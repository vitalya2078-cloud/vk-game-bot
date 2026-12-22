# Модули клиента (граница между программистами)

ES-модули без сборки. Все строки игрока и сервера только через textContent. Общий помощник `h()`.

- `js/core.js` (А): 
  - `h(tag, props|null, ...children)` - элемент (props: class, text, on:{click}, data, aria…, style-переменные); `icon(id)` - svg из `icons.svg`;
  - `store` = `{ state, prev, session }`, `subscribe(fn)`; 
  - `press(p, {from}={})`, `say(text)`, `refresh()` → Promise<{view, snack, state, prev}|null>; одно нажатие за раз, ошибки и всплывашки внутри;
  - `num(n)` - формат числа, `img(key)` - адрес картинки `./img/<key>.jpg`, `toast(text)`, `sheet(node, {title, onClose})` → `{close}`, `confirmBox({title,text,yes,no,danger})` → Promise<boolean>;
  - `settings` = `{ sound, vibro, calm }` (localStorage), `vibrate(ms|[…])`, `calm()` - меньше движения.
- `js/app.js` (А): вход, каркас, вкладки, история, выбор экрана после ответа (design §0). Экран = объект `{ id, tab?, render(root, ctx), update?(ctx), leave?() }`, где `ctx = { state, prev, view, press, go(tabId) , openView(view)}`. Экраны Б подключаются из `js/screens-b.js`: `export const screens = { map, battle, tower, hero, item, town }`.
- `js/view.js` (А): `renderView(view, ctx)` → элемент, общий рендер (design §5).
- `js/screens-a.js` (А): ворота, вступление, класс, имя, порог, лагерь, люди, настройки.
- `js/battle.js` (Б): сцена и ход; `js/fx.js` (Б): частицы на canvas, цифры урона; `js/sfx.js` (Б): звуки синтезом WebAudio, `play(name)`, по умолчанию выключены.
- `js/screens-b.js` (Б): карта, башня, герой и сумка, шторка вещи, город.
- `css/base.css`, `css/ui.css`, `icons.svg` - арт-директор. Недостающее: А пишет в `css/app.css`, Б в `css/game.css`.

## Уточнения (А, после написания ядра)
- `subscribe(fn)`: `fn({type:"answer", op, p, from, view, snack, notes, state, prev})` или `{type:"auth"}`. Экранам обычно не нужен: app.js сам зовёт `update`.
- `h()`: `style:{"--v":.5,"left":"3px"}` ставится через CSSOM (строгий CSP: атрибут `style` и `<style>` запрещены). `icon("map")` = `icon("i-map")`. `toast(text, "good|gold|bad")`. Есть `pick(list)`, `isBusy()`, `closeSheets()`.
  `sheet(node,{title,onClose,foot})` → `{close, body, el}`.
- **Разметка каркаса**: `.app > header.top + .scene + main.page + nav.tabs`. `render(root, ctx)`: `root` = `main.page` (уже пустой), сцена = `ctx.scene` (`div.scene`, сброшена к картине текущей земли; `.foe`, canvas кладите внутрь неё). `.dock` можно класть прямо в `root`.
- `ctx` ещё содержит: `scene`, `say`, `snack`, `p` (что нажали), `back()`. `ctx` всякий раз новый: не запоминайте старый, берите из `update(ctx)`.
- `update(ctx)` зовётся, когда после ответа остаёмся на том же экране; нет `update` - app.js очищает и зовёт `render`, прокрутку сохраняет. `leave()` - при уходе (снять таймеры, canvas).
- Всплывашку `snack` показывает app.js. Исключение - ответ, которым кончился бой: `ctx.snack` отдаётся экрану боя, он рисует итог сам. Экран может вернуть `true` из `snack(ctx)`, если показал её по-своему.
- **Конец боя**: `prev.battle` был, `state.battle` стал null после `act` → остаёмся на экране боя, `update(ctx)` с `ctx.view` (кнопки итога строить из `view.rows`). Уход - через `press` или `ctx.go(tab)`. Пока экран боя открыт, `notes` копятся. Первый бой: после победы кнопка «Открыть подарок» → `press({a:"tut",i:0})`, дальше шаги новичка рисует А.
- В бою `.app.is-battle`: шапку (свернуть ⌄, земля, ход или волна, кошелёк) рисует app.js, вкладок нет.
- `item`: app.js открывает `sheet()` и зовёт `render(root, ctx)` с `root` = содержимое листа, под ним остаётся прежний экран. Лист закрывается сам, когда ответ ведёт на другой экран. Открыть лист сразу из `Item`, до ответа, можно самим через `sheet()`.
- `at` → экран: `map`→map; `hero, bag`→hero; `it`→item; `shop`→town; `tri`→tower; `nx`→camp. Нет экрана или он упал с ошибкой - рисуется общий рендер.
- `js/forms.js` (А): `openForm("pm|gift|send|find|nick|promo", {id})`, `openCommand("дуэль 12 100")`, `field({k,name,max,test,bad}, value)`, `searchBox()`.
- `js/places.js` (А): `placeGroups(ctx, tab, {only, skip})` → готовые секции с плитками вкладки (`map: trials, heroes`; `hero: growth`; `town: shop, craft, trade, tavern`), `placeTile(place, press)`, `placesOf(state, tab, group)`, `paintScene(ctx, {pic, title, sub, low, land, nodes})`.
