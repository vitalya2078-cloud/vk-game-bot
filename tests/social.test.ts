// Письма через бота по игровому ID и друзья.

import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { rowFits } from "../supabase/functions/eltar/vk.ts";
import { kbPayloads, makeBot, offers } from "./harness.ts";
import { SOCIAL } from "../supabase/functions/eltar/social.ts";

const A = 4001, B = 4002, C = 4003, CHAT = 2_000_000_070;
type T = Awaited<ReturnType<typeof makeBot>>;
const sendsTo = (t: T, peer: number) => t.vk.calls.filter((c) => c.method === "messages.send" && c.params.peer_id === peer).map((c) => c.params);
const lastTo = (t: T, peer: number) => sendsTo(t, peer).at(-1)!;
const num = async (t: T, u: number) => (await t.store.getPlayer(u))!.num;

async function setup() {
  const t = await makeBot({ start: Date.now() });
  for (const [u, c] of [[A, "warrior"], [B, "mage"], [C, "rogue"]] as const) {
    await t.press(u, { a: "cls", c });
    await t.press(u, { a: "nmK" });
  }
  return t;
}

Deno.test("лс по ID: письмо с переносами строк, кнопки ответа, подтверждение отправителю", async () => {
  const t = await setup();
  const nb = await num(t, B);
  await t.msg(A, `лс ${nb} Привет!\nИдём в подземелье?`);
  const got = lastTo(t, B);
  assertMatch(got.message, /✉ Письмо от 🛡 Игрок4001 \(ID 1, 1 ур\.\):/);
  assertMatch(got.message, /Привет!\nИдём в подземелье\?/);
  assert(!/\[id/.test(got.message), "страница ВК отправителя не раскрывается");
  const pl = kbPayloads(got);
  assert(pl.some((p) => p.a === "pmR" && p.t === A), "кнопка «Ответить»");
  assert(pl.some((p) => p.a === "frQ" && p.t === A), "не друзья - кнопка «В друзья»");
  assertMatch(lastTo(t, A).message, /Письмо доставлено: 🔮 Игрок4002/);
  // себе и несуществующему
  await t.msg(A, `лс ${await num(t, A)} эхо`);
  assertMatch(lastTo(t, A).message, /Себе писать не нужно/);
  await t.msg(A, "лс 999 кто тут");
  assertMatch(lastTo(t, A).message, /Игрок не найден|ещё нет героя/);
  await t.db.close();
});

Deno.test("ответ кнопкой: следующее сообщение уходит письмом, «отмена» выключает режим", async () => {
  const t = await setup();
  await t.msg(A, `написать ${await num(t, B)} Как дела?`);
  await t.press(B, { a: "pmR", t: A });
  assertMatch(lastTo(t, B).message, /Напишите письмо для 🛡 Игрок4001/);
  t.advance(5_000);
  await t.msg(B, "Отлично! Привет тебе");
  assertMatch(lastTo(t, A).message, /Письмо от 🔮 Игрок4002[\s\S]*Отлично! Привет тебе/);
  assertEquals((await t.store.getPlayer(B))!.data.pmTo, undefined, "режим ответа снят после письма");
  // отмена
  await t.press(B, { a: "pmR", t: A });
  const before = sendsTo(t, A).length;
  await t.msg(B, "отмена");
  assertMatch(lastTo(t, B).message, /Письмо отменено/);
  assertEquals(sendsTo(t, A).length, before);
  // режим истекает через 10 минут - текст снова обычная команда
  await t.press(B, { a: "pmR", t: A });
  t.advance(SOCIAL.replyMs + 1000);
  await t.msg(B, "сумка");
  assertEquals(sendsTo(t, A).length, before, "после 10 минут письмо не уходит");
  await t.db.close();
});

Deno.test("лимиты писем: длина, частота, в день; закрытые сообщения не съедают лимит", async () => {
  const t = await setup();
  const nb = await num(t, B);
  await t.msg(A, `лс ${nb} ${"а".repeat(SOCIAL.maxLen + 1)}`);
  assertMatch(lastTo(t, A).message, /Слишком длинно/);
  await t.msg(A, `лс ${nb} раз`);
  await t.msg(A, `лс ${nb} два`);
  assertMatch(lastTo(t, A).message, /Не так быстро/);
  t.vk.blocked.add(B);
  t.advance(5_000);
  await t.msg(A, `лс ${nb} три`);
  assertMatch(lastTo(t, A).message, /закрыл сообщения от сообщества/);
  assertEquals((await t.store.getPlayer(A))!.data.pm!.n, 1, "недоставленное не считается");
  t.vk.blocked.delete(B);
  await t.db.query(`update eltar.players set data = jsonb_set(data, '{pm,n}', to_jsonb(${SOCIAL.perDay})), version = version + 1 where id = $1`, [A]);
  t.advance(5_000);
  await t.msg(A, `лс ${nb} ещё`);
  assertMatch(lastTo(t, A).message, /На сегодня писем хватит/);
  await t.db.close();
});

Deno.test("друзья: заявка, принятие, список, письмо другу, удаление", async () => {
  const t = await setup();
  const nb = await num(t, B);
  await t.msg(A, `дружить ${nb}`);
  assertMatch(lastTo(t, A).message, /Заявка отправлена/);
  const req = lastTo(t, B);
  assertMatch(req.message, /🛡 Игрок4001 \(ID 1, 1 ур\.\) зовёт вас в друзья/);
  assert(kbPayloads(req).some((p) => p.a === "frA" && p.t === A));
  // повторная заявка не шлёт уведомление второй раз
  const n = sendsTo(t, B).length;
  await t.msg(A, `дружить ${nb}`);
  assertEquals(sendsTo(t, B).length, n);
  assertMatch(lastTo(t, A).message, /уже ждёт ответа/);
  // список у B показывает заявку с кнопками
  await t.msg(B, "друзья");
  assertMatch(lastTo(t, B).message, /Заявки \(1\)/);
  assert(kbPayloads(lastTo(t, B)).some((p) => p.a === "frD" && p.t === A));
  await t.press(B, { a: "frA", t: A });
  assertMatch(lastTo(t, A).message, /Игрок4002 \(ID 2, 1 ур\.\) принимает вашу заявку/);
  assertEquals((await t.store.getPlayer(A))!.data.fr, [B]);
  assertEquals((await t.store.getPlayer(B))!.data.fr, [A]);
  assertEquals((await t.store.getPlayer(B))!.data.frIn, undefined);
  await t.msg(A, "друзья");
  assertMatch(lastTo(t, A).message, /Друзья: 1\/50[\s\S]*1\. 🔮 Игрок4002/);
  assert(kbPayloads(lastTo(t, A)).some((p) => p.a === "pmR" && p.t === B), "кнопка письма другу");
  await t.msg(A, `лс ${nb} привет, друг`);
  assertMatch(lastTo(t, B).message, /Письмо от друга 🛡 Игрок4001/);
  // профиль друга - «В друзьях», чужого - «В друзья» и «Написать»
  await t.msg(A, `профиль ${nb}`);
  assert(kbPayloads(lastTo(t, A)).some((p) => p.a === "fr"));
  await t.msg(A, `профиль ${await num(t, C)}`);
  const pp = kbPayloads(lastTo(t, A));
  assert(pp.some((p) => p.a === "frQ" && p.t === C) && pp.some((p) => p.a === "pmR" && p.t === C));
  await t.msg(A, `удалить друга ${nb}`);
  assertMatch(lastTo(t, A).message, /больше не друзья/);
  assertEquals((await t.store.getPlayer(B))!.data.fr, []);
  await t.db.close();
});

Deno.test("встречная заявка - сразу дружба; отклонение", async () => {
  const t = await setup();
  await t.msg(A, `дружить ${await num(t, B)}`);
  await t.msg(B, `дружить ${await num(t, A)}`);
  assertMatch(lastTo(t, B).message, /Теперь вы друзья/);
  await t.msg(C, `дружить ${await num(t, A)}`);
  await t.press(A, { a: "frD", t: C });
  assertEquals((await t.store.getPlayer(A))!.data.frIn, undefined);
  assertEquals((await t.store.getPlayer(A))!.data.fr, [B]);
  await t.db.close();
});

Deno.test("блок: ни писем, ни заявок; разблок возвращает", async () => {
  const t = await setup();
  const nb = await num(t, B);
  await t.msg(A, `лс ${nb} привет`);
  await t.press(B, { a: "pmB", t: A });
  assertMatch(lastTo(t, B).message, /больше не сможет писать вам/);
  t.advance(5_000);
  const n = sendsTo(t, B).length;
  await t.msg(A, `лс ${nb} ну ответь`);
  assertMatch(lastTo(t, A).message, /не принимает от вас письма/);
  await t.msg(A, `дружить ${nb}`);
  assertMatch(lastTo(t, A).message, /не принимает от вас заявки/);
  assertEquals(sendsTo(t, B).length, n);
  await t.msg(B, `разблок ${await num(t, A)}`);
  t.advance(5_000);
  await t.msg(A, `лс ${nb} мир?`);
  assertMatch(lastTo(t, B).message, /мир\?/);
  await t.db.close();
});

Deno.test("в беседе письма и друзья не работают - подсказка про личку", async () => {
  const t = await setup();
  await t.msg(A, `/лс ${await num(t, B)} привет`, { peer_id: CHAT });
  assertMatch(String(t.vk.last().message), /в личке с ботом/);
  await t.db.close();
});

Deno.test("главное меню: пять рядов по две, разделы правят сообщение на месте, «Пригласить» в «Людях»", async () => {
  const t = await setup();
  const menu = t.bot.mainKeyboard();
  const rows = menu.buttons.map((r: any[]) => r.length);
  const xmas = menu.buttons.flat().some((b: any) => /"ev"/.test(b.action.payload)); // в праздник Ярмарка вместо Опций
  assertEquals(rows, [2, 2, 2, 2, 2]);
  assert(menu.buttons.every((r: any) => rowFits(r)), "подписи не обрезаются");
  const cats = menu.buttons.flat().map((b: any) => JSON.parse(b.action.payload)).filter((p: any) => p.a === "cat").map((p: any) => p.c);
  assertEquals(cats, ["gear", "life", "mir", "uy", "soc"]);
  assertEquals(menu.buttons.flat().some((b: any) => /"find"/.test(b.action.payload)), !xmas, "в праздник вместо Карты Ярмарка");
  // кнопка нижнего меню - новое сообщение с категорией
  await t.msg(A, "👥 Друзья", { payload: JSON.stringify({ a: "cat", c: "soc" }) });
  const soc = lastTo(t, A);
  assertMatch(soc.message, /👥 Люди/);
  assert(kbPayloads(soc).some((p) => p.a === "inv") && kbPayloads(soc).some((p) => p.a === "fr"));
  // внутри категории - правка того же сообщения
  await t.press(A, { a: "inv" });
  const v = t.vk.last("messages.edit");
  assertMatch(v.message, /Ваша ссылка: https:\/\/vk\.me\/club\d+\?ref=r1/);
  assertMatch(v.message, /1-й уровень: 0 \(0\)[\s\S]*3-й уровень: 0/);
  assert(v.keyboard.buttons.flat().some((b: any) => b.action.type === "open_link" && /share\.php\?url=/.test(b.action.link)), "«Поделиться»");
  // текстом тоже
  for (const [w, re] of [["вещи", /🎒 Вещи/], ["снаряжение", /🎽 Снаряжение у Гримса/], ["состязания", /Все бои/], ["еще", /⚙ Настройки/], ["развитие", /Развитие героя/]] as const) {
    await t.msg(A, w);
    assertMatch(lastTo(t, A).message, re);
  }
  await t.db.close();
});

Deno.test("меню: из разделов нижнего меню доступна каждая функция игры", async () => {
  const t = await setup();
  await t.db.query(`update eltar.players set level = 80, data = jsonb_set(jsonb_set(data, '{energy}', '1'), '{hp}', '5') where id = ${A}`);
  const seen = new Set<string>();
  for (const b of t.bot.mainKeyboard().buttons.flat()) seen.add(JSON.parse(String(b.action.payload)).a);
  for (const q of [{ a: "find" }, { a: "hero" }, { a: "shop" }, { a: "gm" }, { a: "arena" }, ...["gear", "pvp", "dev", "soc", "life", "more"].map((c) => ({ a: "cat", c }))]) {
    await t.press(A, q);
    for (const p of offers(t)) seen.add(p.k ? `${p.a}:${p.k}` : p.a);
  }
  const need = [
    "map", "hero", "q", "daily", "bag", "shop", "forge", "alch", "mkt", "gather", "drink", "refill",
    "wb", "wbL", "arena", "dlF", "top", "tavern", "guild", "shP", "elx", "res", "chs", "bnk", "lux", "sl0", "bj", "rc", "dr", "lk", "mi", "mg",
    "tal", "aw", "pets", "bst", "ach", "ttl", "story", "card",
    "fr", "inv", "how:pm", "how:gift", "how:send", "how:find", "pio",
    "fsh", "ex", "hs", "ct", "set", "rb",
    "pass", "ntf", "how:nick", "help", "about",
  ];
  const miss = need.filter((x) => !seen.has(x));
  assertEquals(miss, [], `нет в меню: ${miss.join(", ")}`);
  // подсказка с вводом ID и возврат назад
  await t.press(A, { a: "how", k: "send" });
  assertMatch(t.vk.last("messages.edit").message, /перевести 12 500/);
  // напоминания кнопкой
  await t.press(A, { a: "ntf", v: 0 });
  assert((await t.store.getPlayer(A))!.data.noN);
  assertMatch(t.vk.last("messages.edit").message, /Напоминания выключены[\s\S]*⚙ Настройки/);
  await t.press(A, { a: "ntf", v: 1 });
  assert(!(await t.store.getPlayer(A))!.data.noN);
  await t.db.close();
});
