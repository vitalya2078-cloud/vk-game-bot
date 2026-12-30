import { assert, assertEquals, assertMatch, assertRejects } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, makeDb, seeded, offers } from "./harness.ts";
import {
  battleTurn, claimDaily, Player, newPlayerData, startBattle, stats, tick, xpToNext, addXp, forge, makeItem, dice, power,
} from "../supabase/functions/eltar/engine.ts";
import { BALANCE, CLASSES, ClassId, LOCATIONS } from "../supabase/functions/eltar/content.ts";
const ALL = Object.keys(CLASSES) as ClassId[];
import { inline, btn } from "../supabase/functions/eltar/vk.ts";
import { parseMention } from "../supabase/functions/eltar/bot.ts";

const U = 1001, V = 1002;
const MIN = 60_000;

function fakePlayer(cls: ClassId, level = 1): Player {
  const p: Player = { id: 1, name: "Тест", cls, level, xp: 0, gold: 1000, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: newPlayerData(0) };
  tick(p, 0);
  return p;
}

// ---------------- правила ----------------

Deno.test("баланс: свежий герой любого класса уверенно бьёт лес", () => {
  for (const cls of ALL) {
    let wins = 0;
    const rng = seeded(7);
    for (let i = 0; i < 200; i++) {
      const p = fakePlayer(cls);
      startBattle(p, 1, rng);
      for (let t = 0; t < 50 && p.data.battle; t++) {
        const r = battleTurn(p, p.data.battle!.cd === 0 ? "skill" : "hit", rng);
        if (r.end === "win") wins++;
      }
    }
    assert(wins >= 150, `${cls}: побед ${wins}/200 - лес слишком сложный`);
  }
});

Deno.test("баланс: каждая земля проходима на своём минимальном уровне с обычным снаряжением", () => {
  for (const loc of LOCATIONS) {
    for (const cls of ALL) {
      const rng = seeded(loc.id * 13);
      let wins = 0;
      for (let i = 0; i < 150; i++) {
        const p = fakePlayer(cls, loc.minLevel);
        for (const slot of ["weapon", "armor", "amulet"] as const) p.data.eq[slot] = makeItem(p, rng, slot, loc.minLevel, loc.tier, 1);
        p.data.hp = stats(p).maxHp;
        p.data.potions.small = 2;
        startBattle(p, loc.id, rng);
        for (let t = 0; t < 60 && p.data.battle; t++) {
          const low = p.data.hp < stats(p).maxHp * 0.3 && p.data.potions.small > 0;
          const r = battleTurn(p, low ? "potion" : p.data.battle!.cd === 0 ? "skill" : "hit", rng);
          if (r.end === "win") wins++;
        }
      }
      assert(wins >= 90, `${loc.name}/${cls}: побед ${wins}/150`);
    }
  }
});

Deno.test("энергия и здоровье восстанавливаются со временем", () => {
  const p = fakePlayer("warrior");
  p.data.energy = 0;
  p.data.enTs = 0;
  p.data.hp = 1;
  p.data.hpTs = 0;
  tick(p, BALANCE.energyRegenMin * MIN * 5 + 1000);
  assertEquals(p.data.energy, 5);
  tick(p, BALANCE.hpRegenFullMin * MIN + 1);
  assertEquals(p.data.hp, stats(p).maxHp);
  tick(p, 10_000 * MIN);
  assertEquals(p.data.energy, BALANCE.energyMax);
});

Deno.test("уровни: опыт переносится, здоровье восстанавливается", () => {
  const p = fakePlayer("mage");
  p.data.hp = 5;
  const ups = addXp(p, xpToNext(1) + xpToNext(2) + 3);
  assertEquals(ups, 2);
  assertEquals(p.level, 3);
  assertEquals(p.xp, 3);
  assertEquals(p.data.hp, stats(p).maxHp);
});

Deno.test("ежедневный дар: серия растёт, на 7-й день кристаллы, повтор раньше срока запрещён", () => {
  const p = fakePlayer("ranger");
  const DAY = 24 * 60 * MIN;
  let t = DAY * 10;
  for (let d = 1; d <= 7; d++) {
    const r = claimDaily(p, t);
    assertEquals(r.streak, d);
    if (d === 7) assertEquals(r.gems, 3);
    t += DAY;
  }
  let threw = false;
  try { claimDaily(p, t - DAY + 60 * MIN); } catch { threw = true; }
  assert(threw);
  // пропуск двух дней - серия сначала
  assertEquals(claimDaily(p, t + 3 * DAY).streak, 1);
});

Deno.test("кузница тратит ресурсы и не уходит выше предела", () => {
  const rng = seeded(1);
  const p = fakePlayer("warrior");
  p.data.eq.weapon = makeItem(p, rng, "weapon", 1, 1, 0);
  p.data.mats.ore = 10_000;
  p.gold = 1_000_000;
  for (let i = 0; i < 200 && p.data.eq.weapon!.up < BALANCE.forgeSoft; i++) forge(p, "weapon", rng);
  assertEquals(p.data.eq.weapon!.up, BALANCE.forgeSoft, "новичку выше нельзя");
  let threw = false;
  try { forge(p, "weapon", rng); } catch { threw = true; }
  assert(threw);
});

Deno.test("кости: золото не уходит в минус, ставки проверяются", () => {
  const p = fakePlayer("warrior");
  p.gold = 100;
  const rng = seeded(3);
  for (let i = 0; i < 50; i++) {
    try { dice(p, 50, rng); } catch { /* нет денег - ок */ }
    assert(p.gold >= 0);
  }
  let threw = false;
  try { dice(p, 5, rng); } catch { threw = true; }
  assert(threw, "ставка ниже минимума");
});

Deno.test("клавиатуры соблюдают лимиты ВК", () => {
  const six = inline([Array.from({ length: 6 }, (_, i) => btn.cb(`${i}`, { a: "x" }))]);
  assertEquals(six.buttons.map((r) => r.length), [3, 3], "больше 5 в ряд нельзя: ряд переносится");
  let threw = false;
  try { inline(Array.from({ length: 11 }, (_, i) => [btn.cb(`${i}`, { a: "x" })])); } catch { threw = true; }
  assert(threw, "11 кнопок нельзя");
  assertEquals(String(btn.cb("x".repeat(60), { a: "x" }).action.label).length, 40);
});

Deno.test("разбор упоминаний", () => {
  assertEquals(parseMention("[id123|Вася] 100"), 123);
  assertEquals(parseMention("https://vk.com/id77"), 77);
  assertEquals(parseMention("просто текст"), null);
});

// ---------------- бот целиком: ВК → база → ответ ----------------

Deno.test("новичок: приветствие, выбор класса, профиль", async () => {
  const t = await makeBot();
  await t.msg(U, "Начать");
  const hello = t.vk.last();
  assert(!hello.template, "приветствие без карусели");
  assertMatch(hello.message, /Кем вы войдёте в Эльтар/);
  assertEquals(kbPayloads(hello).filter((p) => p.a === "clsV").length, 8, "все классы одним экраном");
  // листаем: то же сообщение правится, новое не приходит
  const before = t.vk.calls.filter((c) => c.method === "messages.send").length;
  await t.press(U, { a: "clsV", c: "mage" });
  const short = t.vk.last("messages.edit");
  assertMatch(short.message, /МАГ\n[\s\S]*Сложность: ★★★/);
  assertEquals(kbPayloads(short).filter((p) => p.a === "clsV" && p.c && !p.f).map((p) => p.c), ["warrior", "ranger"], "стрелки: соседние классы по кругу");
  await t.press(U, { a: "clsV", c: "mage", f: 1 });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, before, "новых сообщений нет");
  const ed = t.vk.last("messages.edit");
  assertMatch(ed.message, /МАГ\nКласс 2 из 8/);
  assertMatch(ed.message, /Перезарядка 4 хода/);
  assert(!/—/.test(ed.message), "без длинных тире");
  assertEquals(kbPayloads(ed).find((p) => p.a === "cls")!.c, "mage");
  await t.press(U, { a: "about", c: "mage" });
  assertEquals(kbPayloads(t.vk.last("messages.edit"))[0], { a: "clsV" }, "из «Что это за игра?» назад к выбору");
  // нижняя клавиатура убрана: «Начать» нельзя жать повторно, пока не выбран класс
  const intro = t.vk.calls.filter((c) => c.method === "messages.send").at(-2)!.params;
  assertMatch(intro.message, /Летописец/);
  assertEquals(intro.keyboard, { one_time: true, buttons: [] });
  await t.press(U, { a: "cls", c: "mage" });
  // карточка класса становится «путь выбран», кнопки с неё убраны
  const chosen = t.vk.last("messages.edit");
  assertMatch(chosen.message, /Выбран путь: Маг/);
  assertEquals(chosen.keyboard.buttons, []);
  // следом - вопрос о нике, главного меню и приветствия героя ещё нет
  const ask = t.vk.last();
  assert(!/открывает новую страницу/.test(t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params.message).join()));
  assertMatch(ask.message, /Как назовём героя/);
  assert(kbPayloads(ask).some((p) => p.a === "nmK"), "кнопка «Оставить имя»");
  await t.msg(U, "x");
  assertMatch(t.vk.last().message, /Такой ник не подойдёт/);
  await t.msg(U, "Арвен Светлая");
  const hi = t.vk.calls.filter((c) => c.method === "messages.send").at(-2)!.params;
  assertEquals(kbPayloads(t.vk.last())[0], { a: "go", l: 1 }, "следом сразу первый бой");
  assertMatch(hi.message, /Летописец открывает новую страницу/);
  assertMatch(hi.message, /Арвен Светлая, маг из рода смелых/);
  assertEquals(hi.keyboard.inline, false, "после ника - главное меню");
  let me = (await t.store.getPlayer(U))!;
  assertEquals(me.name, "Арвен Светлая");
  assertEquals(me.data.askName, undefined);
  assert(!me.data.renamed, "бесплатная смена имени осталась");
  await t.msg(U, "абракадабра");
  assertMatch(t.vk.last().message, /такого в ней нет/, "после ника незнакомое слово - не ник");
  await t.msg(U, "👤 Герой", { payload: JSON.stringify({ a: "hero" }) });
  const hero = t.vk.last().message;
  assertMatch(hero, /Арвен Светлая\nМаг, 1 уровень/);
  assertMatch(hero, /150/);
  // повторный выбор класса не пересоздаёт героя
  await t.press(U, { a: "cls", c: "warrior" });
  assertEquals((await t.store.getPlayer(U))!.cls, "mage");
  await t.db.close();
});

Deno.test("поход: карта кнопками, бой на месте, победа и награда", async () => {
  const t = await makeBot({ seed: 5 });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.msg(U, "поход");
  const map = t.vk.last();
  assertEquals(map.template, undefined, "карта - без карусели");
  assertMatch(map.message, /Шепчущий лес/);
  assertMatch(map.message, new RegExp(`🔒 ${LOCATIONS[1].name}`));
  assert(kbPayloads(map).some((p) => p.a === "go" && p.l === 1));
  t.vk.reset();
  await t.press(U, { a: "go", l: 1 });
  const edit = t.vk.last("messages.edit");
  assertEquals(edit.conversation_message_id, 10, "бой правит то же сообщение");
  assertMatch(edit.message, /Шепчущий лес\n⏱ Ход 1/);
  let goldBefore = (await t.store.getPlayer(U))!.gold;
  for (let i = 0; i < 40; i++) {
    const p = await t.store.getPlayer(U);
    if (!p!.data.battle) break;
    await t.press(U, { a: "act", x: "hit" });
  }
  const p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.battle, null);
  assertEquals(p.data.energy, BALANCE.energyMax - 1);
  const last = t.vk.last("messages.edit").message;
  if (/повержен/.test(last)) {
    assert(p.gold > goldBefore, "за победу дают золото");
    assert(p.xp > 0 || p.level > 1);
  }
  // устаревшая кнопка боя после окончания - вежливый снекбар, без падения
  t.vk.reset();
  await t.press(U, { a: "act", x: "hit" });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /Бой уже закончен/);
  goldBefore = 0;
  await t.db.close();
});

Deno.test("приветствие: без карусели, вступление один раз, классы кнопками", async () => {
  const t = await makeBot();
  t.vk.failTemplate = true;
  await t.msg(U, "Начать");
  const sent = t.vk.calls.filter((c: any) => c.method === "messages.send").map((c: any) => c.params);
  assertEquals(sent.length, 2);
  assert(sent.every((p: any) => !p.template), "карусели нет");
  assertEquals(sent.filter((p: any) => /Королевство/.test(p.message)).length, 1, "вступление один раз");
  assertMatch(sent[1].message, /Воин/);
  assert(kbPayloads(sent[1]).some((p) => p.a === "clsV"));
  await t.db.close();
});

Deno.test("запасной вариант, если карусель не принята", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "ranger" });
  t.vk.failTemplate = true;
  await t.msg(U, "бой");
  const last = t.vk.last();
  assert(!last.template);
  assert(kbPayloads(last).some((p) => p.a === "go" && p.l === 1));
  await t.db.close();
});

Deno.test("лавка, сумка, надеть и продать", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.db.query("update eltar.players set gold = 1000 where id = $1", [U]);
  await t.press(U, { a: "bg", s: "weapon" });
  let p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.inv.length, 1);
  const id = p.data.inv[0].id;
  const atkBefore = stats(p).atk;
  await t.press(U, { a: "eq", i: id });
  p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.eq.weapon?.id, id);
  assert(stats(p).atk > atkBefore);
  await t.press(U, { a: "bp", k: "s", q: 5 });
  p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.potions.small, BALANCE.startPotions + 5);
  // подмена payload: чужой/несуществующий предмет
  t.vk.reset();
  await t.press(U, { a: "sell", i: 999 });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /нет в сумке/);
  await t.db.close();
});

Deno.test("промысел по таймеру и алхимия", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "mage" });
  await t.press(U, { a: "gs", k: "herb", h: 1 });
  t.vk.reset();
  await t.press(U, { a: "gc" });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /мин\. до конца/);
  t.advance(2 * 60 * MIN + 1000);
  await t.press(U, { a: "gc" });
  let p = (await t.store.getPlayer(U))!;
  assert(p.data.mats.herb >= 14, `трав: ${p.data.mats.herb}`);
  await t.press(U, { a: "cr", k: "s" });
  p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.potions.small, BALANCE.startPotions + 1);
  await t.db.close();
});

Deno.test("дар - раз в сутки", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.msg(U, "дар");
  assertMatch(t.vk.last().message, /День 1 из 7/);
  await t.msg(U, "дар");
  assertMatch(t.vk.last().message, /уже вручил/);
  t.advance(25 * 60 * MIN);
  await t.msg(U, "бонус");
  assertMatch(t.vk.last().message, /День 2 из 7/);
  await t.db.close();
});

Deno.test("гильдия: создание, вступление, казна, улучшение, выход лидера", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "ranger" });
  await t.msg(U, "гильдия создать Стражи Рассвета");
  assertMatch(t.vk.last().message, /уровня/, "нужен 5 уровень");
  await t.db.query("update eltar.players set level = 6, gold = 100000 where id = $1", [U]);
  await t.msg(U, "гильдия создать Стражи Рассвета");
  assertMatch(t.vk.last().message, /основана/);
  await t.msg(V, "гильдия вступить стражи рассвета");
  assertMatch(t.vk.last().message, /Добро пожаловать/);
  for (let i = 0; i < 4; i++) await t.press(U, { a: "gd", s: 1000 });
  await t.press(U, { a: "gu" });
  const g = (await t.store.guildTop(5))[0];
  assertEquals(g.level, 2);
  assertEquals(Number(g.members), 2);
  // бонус гильдии виден в загрузке игрока
  assertEquals((await t.store.getPlayer(V))!.guild_level, 2);
  await t.press(U, { a: "glc" });
  const info = await t.store.guildInfo(g.id);
  assertEquals(info!.leader, V, "лидерство перешло оставшемуся");
  await t.db.close();
});

Deno.test("дуэль в беседе: только вызванный может принять, ставка переходит победителю", async () => {
  const t = await makeBot({ seed: 11 });
  const CHAT = 2_000_000_005;
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  // обычный разговор в беседе бот не перебивает
  t.vk.reset();
  await t.msg(U, "привет всем, кто идёт в лес?", { peer_id: CHAT });
  await t.msg(U, "топ игра вообще", { peer_id: CHAT });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0);
  await t.msg(U, "/дуэль 100", { peer_id: CHAT, reply_message: { from_id: V } });
  const call = t.vk.last();
  assertMatch(call.message, /бросает перчатку/);
  const accept = kbPayloads(call).find((p) => p.a === "duelA")!;
  // чужой не может принять
  t.vk.reset();
  await t.press(9999, accept, CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /не вам|героя/);
  const before = (await t.store.getPlayer(U))!.gold + (await t.store.getPlayer(V))!.gold;
  await t.press(V, accept, CHAT);
  assertMatch(t.vk.last("messages.edit").message, /Победа за/);
  const a = (await t.store.getPlayer(U))!, b = (await t.store.getPlayer(V))!;
  assertEquals(a.gold + b.gold, before - 5, "золото не появляется из воздуха, 5% ставки берут судьи");
  assertEquals(Math.abs(a.gold - b.gold), 195);
  assertEquals(a.pvp + b.pvp, 1);
  // повторно принять нельзя
  t.vk.reset();
  await t.press(V, accept, CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /закрыт/);
  await t.db.close();
});

Deno.test("беседа: полная игра - в личке; кнопки героя привязаны к владельцу", async () => {
  const t = await makeBot();
  const CHAT = 2_000_000_007;
  // героя в беседе не создать - ссылка в личку
  await t.press(U, { a: "cls", c: "warrior" }, CHAT);
  assertMatch(t.vk.last().message, /создают в сообщениях сообщества/);
  assertEquals(await t.store.getPlayer(U), null);
  await t.press(U, { a: "cls", c: "warrior" });
  // поход в беседе: ссылка в личку, а не карта
  await t.msg(U, "/поход", { peer_id: CHAT });
  let m = t.vk.last();
  assertEquals(m.peer_id, CHAT);
  assertMatch(m.message, /Полная игра - в сообщениях сообщества/);
  const link = m.keyboard.buttons.flat().find((b: any) => b.action.type === "open_link");
  assertEquals(link.action.link, "https://vk.me/club777");
  // без «/» на слова полной игры бот в беседе молчит
  t.vk.reset();
  await t.msg(U, "поход", { peer_id: CHAT });
  await t.msg(U, "сумка", { peer_id: CHAT });
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").length, 0);
  // старая игровая кнопка в беседе тоже ведёт в личку
  await t.press(U, { a: "map", o: U }, CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /в личке/);
  // короткая карточка героя; кнопка «Карточка» только владельцу
  await t.msg(U, "герой", { peer_id: CHAT });
  m = t.vk.last();
  assertMatch(m.message, /Игрок\d+ \(ID 1\)[\s\S]*Сила/);
  assert(!/Сумка|Запасы/.test(m.message));
  const card = kbPayloads(m).find((p) => p.a === "card")!;
  assertEquals(card.o, U);
  t.vk.reset();
  await t.press(V, card, CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /не ваша кнопка/);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.edit").length, 0);
  await t.db.close();
});

Deno.test("беседа: меню с вкладками - своё у каждого, списки правятся на месте", async () => {
  const t = await makeBot();
  const CHAT = 2_000_000_008;
  t.vk.chatAdmins = [U];
  await t.press(U, { a: "cls", c: "warrior" });
  await t.msg(U, "/меню", { peer_id: CHAT });
  let m = t.vk.last();
  assertMatch(m.message, /Меню беседы[\s\S]*Игры: /);
  const pl = kbPayloads(m);
  assertEquals(pl.filter((p) => p.a === "cm").map((p) => p.t), ["game", "fun", "mar", "more"]);
  assert(pl.every((p) => p.o === U), "кнопки меню только для вызвавшего");
  assertMatch(m.message, /👆 Кнопки для: /);
  // «+» ответом, затем топ репутации кнопкой - от другого участника
  await t.db.exec("update eltar.chat_members set msgs = 9");
  await t.msg(U, "+", { peer_id: CHAT, reply_message: { from_id: V } });
  await t.msg(V, "/меню", { peer_id: CHAT });
  assertEquals(t.vk.last().peer_id, CHAT);
  let own = t.vk.cmid;
  await t.press(V, { a: "cmA", t: "act", k: "rep" }, CHAT, own);
  let e = t.vk.last("messages.edit");
  assertMatch(e.message, /Топ репутации[\s\S]*\+1/);
  assertEquals(kbPayloads(e), [{ a: "cm", t: "act", o: V }], "под ответом только «Назад»");
  // вкладка «Игры»: набег, охота, клад, подземелье; ссылка в личку и герой - в «Ещё»
  await t.press(V, { a: "cm", t: "game" }, CHAT, own);
  e = t.vk.last("messages.edit");
  assertMatch(e.message, /Игры беседы/);
  await t.press(V, { a: "cm", t: "more" }, CHAT, own);
  e = t.vk.last("messages.edit");
  assertMatch(e.message, /🧰 Ещё/);
  await t.press(U, { a: "cmA", t: "game", k: "hero" }, CHAT);
  assertMatch(t.vk.last().message, /\(ID 1\)/);
  await t.press(V, { a: "cmA", t: "game", k: "hero" }, CHAT);
  assertMatch(t.vk.last().message, /Героя у вас пока нет/);
  assert(JSON.stringify(t.vk.last().keyboard).includes("open_link"));
  await t.press(U, { a: "cmA", t: "game", k: "dun" }, CHAT);
  assert(kbPayloads(t.vk.last()).some((p) => p.a === "pj"), "лобби подземелья");
  // модерация: не админу - подсказка, админу - пульт в личку
  await t.press(V, { a: "cmA", t: "mod", k: "set" }, CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /администратор/);
  await t.press(U, { a: "cmA", t: "mod", k: "set" }, CHAT);
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /у вас в личке/);
  const dm = t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === U).at(-1)!.params;
  assert(kbPayloads(dm).every((p) => p.a === "ck" && p.c === CHAT));
  // помощь в беседе - путеводитель, меню отдельно
  await t.msg(U, "/помощь", { peer_id: CHAT });
  assertMatch(t.vk.last().message, /Как обратиться/);
  // все вкладки: не больше 10 кнопок
  own = t.vk.cmid;
  for (const tab of ["act", "mar", "fun", "fun2", "game", "game2", "more", "root"]) {
    await t.press(U, { a: "cm", t: tab }, CHAT, own);
    assert(t.vk.last("messages.edit").keyboard.buttons.flat().length <= 7, tab);
  }
  await t.db.close();
});

Deno.test("гонка: два одновременных нажатия не дают двойной покупки", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.db.query("update eltar.players set gold = 25 where id = $1", [U]);
  await Promise.all([t.press(U, { a: "bp", k: "s", q: 1 }), t.press(U, { a: "bp", k: "s", q: 1 })]);
  const p = (await t.store.getPlayer(U))!;
  assertEquals(p.gold, 0);
  assertEquals(p.data.potions.small, BALANCE.startPotions + 1);
  await t.db.close();
});

Deno.test("топ и смена имени", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "mage" });
  // «Оставить имя» - и ник больше не спрашивается
  await t.press(U, { a: "nmK" });
  assertMatch(String(t.vk.last("messages.edit").message), /Имя героя: Игрок1001/);
  const menu = t.vk.calls.filter((c) => c.method === "messages.send").at(-2)!.params;
  assertMatch(menu.message, /Игрок1001, воин из рода смелых/);
  assertEquals(menu.keyboard.inline, false, "главное меню после «Оставить»");
  await t.press(U, { a: "nmK" });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /Имя уже записано/);
  assertEquals((await t.store.getPlayer(U))!.data.askName, undefined);
  await t.db.query("update eltar.players set level = 9 where id = $1", [V]);
  await t.msg(U, "ник Арвен Светлая");
  assertMatch(t.vk.last().message, /теперь вы - Арвен Светлая/);
  await t.msg(U, "топ");
  const top = t.vk.last().message;
  assert(top.indexOf("Игрок1002") < top.indexOf("Арвен"), "сильнейший выше");
  await t.msg(U, "ник [id1|взлом]");
  assertMatch(t.vk.last().message, /Имя: 3-20 символов/);
  await t.msg(U, "ник Арвен");
  assertMatch(t.vk.last().message, /стоит 500/, "вторая смена - платная");
  await t.db.close();
});

Deno.test("админ-команды доступны только админам", async () => {
  const t = await makeBot({ admins: [U] });
  await t.press(U, { a: "cls", c: "warrior" });
  await t.press(V, { a: "cls", c: "warrior" });
  await t.msg(V, "adm-give 1002 99999");
  assertEquals((await t.store.getPlayer(V))!.gold, BALANCE.startGold);
  await t.msg(U, "adm-give 1002 500 2");
  const p = (await t.store.getPlayer(V))!;
  assertEquals(p.gold, BALANCE.startGold + 500);
  assertEquals(p.gems, 2);
  await t.db.close();
});

Deno.test("повтор события ВК обрабатывается один раз", async () => {
  const { store, db } = await makeDb();
  assertEquals(await store.claimEvent("abc"), true);
  assertEquals(await store.claimEvent("abc"), false);
  await db.close();
});

Deno.test("сохранение с устаревшей версией отклоняется", async () => {
  const { store, db } = await makeDb();
  await store.createPlayer(5, "А", "warrior", 10, newPlayerData(0));
  const p1 = (await store.getPlayer(5))!;
  const p2 = (await store.getPlayer(5))!;
  p1.gold = 100;
  assert(await store.savePlayer(p1));
  p2.gold = 999;
  assertEquals(await store.savePlayer(p2), null);
  assertEquals((await store.getPlayer(5))!.gold, 100);
  await assertRejects(() => store.createPlayer(5, "Б", "mage", 0, newPlayerData(0)));
  await db.close();
});

Deno.test("SQL: строки с кавычками и попытки инъекции хранятся как текст", async () => {
  const { buildCall } = await import("../supabase/functions/eltar/store.ts");
  const { store, db } = await makeDb();
  const evil = "Robert'); drop table eltar.players; --";
  await store.createPlayer(9, evil, "warrior", 0, newPlayerData(0));
  assertEquals((await store.getPlayer(9))!.name, evil);
  const r = await db.query<{ n: number }>("select count(*)::int as n from eltar.players");
  assertEquals(r.rows[0].n, 1);
  let threw = false;
  try { buildCall("g_x; drop", {}); } catch { threw = true; }
  assert(threw, "имя функции проверяется");
  threw = false;
  try { buildCall("g_top", { "p_by) or 1=1 --": 1 }); } catch { threw = true; }
  assert(threw, "имена аргументов проверяются");
  await db.close();
});

Deno.test("картинки: приветствие без карусели, фото в таверне и в профиле", async () => {
  const t = await makeBot();
  await t.db.query("select eltar.g_media_set('cls_mage', '-777_11', null), eltar.g_media_set('tavern', '-777_12', 'abc')");
  await t.msg(U, "Начать");
  const sent = t.vk.calls.filter((c: any) => c.method === "messages.send");
  assertMatch(sent.at(-2)!.params.message, /Королевство пало/);
  assertEquals(sent.at(-1)!.params.template, undefined);
  await t.press(U, { a: "cls", c: "mage" });
  await t.msg(U, "таверна");
  assertEquals(t.vk.last().attachment, "photo-777_12_abc");
  await t.msg(U, "герой");
  assertEquals(t.vk.last().attachment, "photo-777_11", "в профиле - портрет класса");
});

Deno.test("справка: кнопка в меню, вкладки игра/беседы, админ-вкладка только админам", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "mage" });
  await t.press(U, { a: "nmK" });
  const created = t.vk.calls.filter((c) => c.method === "messages.send").at(-2)!.params;
  assert(kbPayloads(created).some((p) => p.a === "hlp"), "новичку внизу «Помощь»");
  await t.press(U, { a: "cat", c: "more" });
  assert(offers(t).some((p) => p.a === "help"), "«Команды» - в разделе «Ещё»");
  await t.msg(U, "команды");
  let v = t.vk.last();
  assertMatch(v.message, /Приключения/);
  let tabs = kbPayloads(v).filter((p) => p.a === "help").map((p) => p.t);
  assertEquals(tabs, ["game", "dev", "soc", "chat"]);
  await t.press(U, { a: "help", t: "chat" });
  assertMatch(t.vk.last("messages.edit").message, /Летописец в беседе/);
  assert(kbPayloads(t.vk.last("messages.edit")).some((p) => p.a === "cc"), "полный список - кнопкой");
  await t.db.query("insert into eltar.bot_admins (vk_id) values (" + U + ")");
  await t.msg(U, "команды");
  tabs = kbPayloads(t.vk.last()).filter((p) => p.a === "help").map((p) => p.t);
  assertEquals(tabs, ["game", "dev", "soc", "chat", "adm"]);
});

Deno.test("игровые ID и публичные профили", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "mage" });
  await t.press(V, { a: "cls", c: "warrior" });
  const nums = (await t.db.query<{ id: number; num: number }>("select id, num from eltar.players order by num")).rows;
  assertEquals(nums.map((r) => Number(r.num)), [1, 2]);
  await t.msg(U, "герой");
  assertMatch(t.vk.last().message, /🆔 ID: 1/);
  // по игровому ID
  await t.msg(U, "профиль 2");
  let v = t.vk.last().message;
  assertMatch(v, /Воин, 1 уровень/);
  assertMatch(v, /🆔 ID: 2/);
  assert(!/🪙/.test(v), "в чужом профиле нет золота");
  // ответом на сообщение в беседе
  const CHAT = 2_000_000_009;
  await t.msg(U, "Эль, герой", { peer_id: CHAT, reply_message: { from_id: V } });
  assertMatch(t.vk.last().message, /Воин/);
  await t.msg(U, "профиль", { peer_id: CHAT, reply_message: { from_id: V } });
  assertMatch(t.vk.last().message, /📇[\s\S]*⚔ Герой/);
  // нет героя / не найден
  await t.msg(U, "профиль 99");
  assertMatch(t.vk.last().message, /Не нашёл такого/);
  // в топе видны ID
  await t.msg(U, "топ");
  assertMatch(t.vk.last().message, /#1|#2/);
});

Deno.test("админ: цель пересланным сообщением, игровым ID или id ВК", async () => {
  const t = await makeBot();
  await t.press(V, { a: "cls", c: "rogue" });
  await t.db.query("insert into eltar.bot_admins (vk_id) values (" + U + ")");
  const gold = async () => Number((await t.db.query<{ gold: number }>("select gold from eltar.players where id = " + V)).rows[0].gold);
  const g0 = await gold();
  await t.msg(U, "adm-give 100", { fwd_messages: [{ from_id: V }] });
  assertEquals(await gold(), g0 + 100);
  await t.msg(U, "adm-give #1 50");
  assertEquals(await gold(), g0 + 150);
  const W = 123456789;
  await t.press(W, { a: "cls", c: "druid" });
  await t.msg(U, `adm-give ${W} 10`);
  assertEquals(Number((await t.db.query<{ gold: number }>("select gold from eltar.players where id = " + W)).rows[0].gold), g0 + 10, "большое число - id ВК");
  await t.msg(U, "adm-ban", { reply_message: { from_id: V } });
  assertEquals(await gold(), g0 + 150);
  assertMatch(t.vk.last().message, /заблокирован/);
  await t.msg(V, "adm-give 1 1000");
  assertEquals(await gold(), g0 + 150, "не админ - команды не работают");
});

Deno.test("служебное сообщение игроку: текст уходит как есть, пустой не отправляется", async () => {
  const t = await makeBot();
  assertEquals(await t.bot.notice(U, "  Ваш номер героя теперь №2.  "), `${U}: отправлено (без сверки)`);
  assertEquals(t.vk.last().message, "Ваш номер героя теперь №2.");
  t.vk.reset();
  assertEquals(await t.bot.notice(U, "   "), `${U}: пустой текст`);
  // повтор после обрыва: кто уже получил, второй раз не получает; без сверки строгая рассылка молчит
  assertEquals(await t.bot.notice(U, "Новость", true), `${U}: не отправлено, переписка недоступна`);
  const call = t.vk.call.bind(t.vk);
  t.vk.call = ((m: string, p: Record<string, unknown>) => m === "messages.getHistory" ? Promise.resolve({ items: [{ out: 1, text: "⚔ Новость!\n\nПервая" }] }) : call(m, p)) as typeof t.vk.call;
  const n = t.vk.calls.length;
  assertEquals(await t.bot.notice(U, "⚔️ Новость!\nПервая", true), `${U}: уже получено`);
  assertEquals(t.vk.calls.length, n);
  assertEquals(await t.bot.notice(U, "Новость вторая", true), `${U}: отправлено`);
  assertEquals(t.vk.calls.length, n + 1);
  await t.db.close();
});

Deno.test("надеть лучшее: по силе героя во все слоты, кнопка только когда есть что улучшить", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  const mk = (id: number, slot: string, atk: number, def: number, hp: number, crit = 0, up = 0) =>
    ({ id, slot, tier: 1, ilvl: 1, rarity: 0, name: `Вещь${id}`, atk, def, hp, crit, up });
  let p = (await t.store.getPlayer(U))!;
  p.data.eq = { weapon: mk(1, "weapon", 5, 0, 0) as any };
  p.data.inv = [
    mk(2, "weapon", 9, 0, 0), // лучше надетого
    mk(3, "weapon", 6, 0, 0, 0, 5), // +5 заточки: 6×1.4=8.4 - хуже, чем 9
    mk(4, "armor", 0, 6, 20),
    mk(5, "armor", 0, 3, 10),
    mk(6, "amulet", 0, 0, 0, 4),
  ] as any;
  await t.store.savePlayer(p);
  await t.press(U, { a: "bag" });
  assert(kbPayloads(t.vk.last("messages.edit")).some((x) => x.a === "eqB"), "кнопка «Надеть лучшее»");
  const before = power((await t.store.getPlayer(U))!);
  await t.press(U, { a: "eqB" });
  p = (await t.store.getPlayer(U))!;
  assertEquals([p.data.eq.weapon?.id, p.data.eq.armor?.id, p.data.eq.amulet?.id], [2, 4, 6]);
  assertEquals(p.data.inv.map((i) => i.id).sort(), [1, 3, 5], "снятое вернулось в сумку");
  assert(power(p) > before);
  const ed = t.vk.last("messages.edit");
  assertMatch(ed.message, /⚡ Надето лучшее: сила \d+ → \d+/);
  assert(!kbPayloads(ed).some((x) => x.a === "eqB"), "всё лучшее надето - кнопки нет");
  // повторно (текстом) - ничего не меняется
  await t.msg(U, "надеть лучшее");
  assertEquals((await t.store.getPlayer(U))!.data.eq.weapon?.id, 2);
  await t.db.close();
});

Deno.test("зелье вне боя: экономный выбор, кнопки в профиле и на карте, полное здоровье и бой - отказ", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  let p = (await t.store.getPlayer(U))!;
  const max = stats(p).maxHp;
  // мало потеряно - малое зелье
  p.data.hp = max - 10;
  p.data.hpTs = t.now();
  p.data.potions = { small: 2, big: 1 };
  await t.store.savePlayer(p);
  await t.press(U, { a: "hero" });
  assert(kbPayloads(t.vk.last("messages.edit")).some((x) => x.a === "drink"), "кнопка «Выпить» в профиле");
  await t.press(U, { a: "drink", r: "hero" });
  p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.hp, max);
  assertEquals(p.data.potions, { small: 1, big: 1 });
  assertMatch(t.vk.last("messages.edit").message, /Зелье: \+10 ❤/);
  assert(!kbPayloads(t.vk.last("messages.edit")).some((x) => x.a === "drink"), "здоровье полное - кнопки нет");
  // полное здоровье - отказ, зелье не тратится
  await t.msg(U, "зелье");
  assertMatch(t.vk.last().message, /Здоровье и так полное/);
  assertEquals((await t.store.getPlayer(U))!.data.potions.small, 1);
  // много потеряно - большое, на карте кнопка ведёт обратно на карту
  p = (await t.store.getPlayer(U))!;
  p.data.hp = 5;
  p.data.hpTs = t.now();
  await t.store.savePlayer(p);
  await t.press(U, { a: "map" });
  assert(kbPayloads(t.vk.last("messages.edit")).some((x) => x.a === "drink" && x.r === "map"));
  await t.press(U, { a: "drink", r: "map" });
  p = (await t.store.getPlayer(U))!;
  assertEquals(p.data.potions, { small: 1, big: 0 });
  assertMatch(t.vk.last("messages.edit").message, /⚗ Большое зелье[\s\S]*Земли Эльтара/);
  // в бою - только кнопкой боя
  await t.press(U, { a: "go", l: 1 });
  await t.msg(U, "выпить");
  assertMatch(t.vk.last().message, /Вы в бою/);
  await t.db.close();
});

Deno.test("покупки за кристаллы - только после подтверждения: энергия, сброс талантов; отмена ничего не списывает", async () => {
  const t = await makeBot();
  await t.press(U, { a: "cls", c: "warrior" });
  let p = (await t.store.getPlayer(U))!;
  p.gems = 100;
  p.data.energy = 3;
  p.data.enTs = t.now();
  p.data.tal = ["t1a"];
  await t.store.savePlayer(p);
  // энергия: первый тап - вопрос
  await t.press(U, { a: "refill" });
  const ask = t.vk.last("messages.edit");
  assertMatch(ask.message, /Подтвердите покупку[\s\S]*Восполнить энергию: 3 →[\s\S]*Цена: \d+ 💎[\s\S]*У вас: 100/);
  assertEquals((await t.store.getPlayer(U))!.gems, 100, "до «Да» не списано");
  // отмена
  const no = kbPayloads(ask).find((x) => x.a === "hero")!;
  await t.press(U, no);
  assertEquals((await t.store.getPlayer(U))!.gems, 100);
  // «Да»
  await t.press(U, { a: "refill" });
  await t.press(U, kbPayloads(t.vk.last("messages.edit")).find((x) => x.ok === 1)!);
  p = (await t.store.getPlayer(U))!;
  assertEquals(p.gems, 100 - BALANCE.energyRefillGems);
  assertEquals(p.data.energy, BALANCE.energyMax);
  // энергия полная - вопроса нет, сразу отказ без списания
  await t.press(U, { a: "refill" });
  assertMatch(t.vk.last("messages.sendMessageEventAnswer").event_data.text, /Энергия и так полная/);
  // сброс талантов
  await t.press(U, { a: "tr" });
  assertMatch(t.vk.last("messages.edit").message, /Сбросить все таланты \(1\)/);
  assertEquals((await t.store.getPlayer(U))!.data.tal, ["t1a"]);
  await t.press(U, kbPayloads(t.vk.last("messages.edit")).find((x) => x.ok === 1)!);
  assertEquals((await t.store.getPlayer(U))!.data.tal, []);
  await t.db.close();
});
