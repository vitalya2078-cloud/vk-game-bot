// Пульт владельца: русские команды, кнопки, отмена, настройки игры на ходу. И главное: у чужих ничего этого нет.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { BALANCE } from "../supabase/functions/eltar/content.ts";
import { newPlayerData, power, stats } from "../supabase/functions/eltar/engine.ts";
import { KB_VER, LOW } from "../supabase/functions/eltar/nav.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";
import { fullPath, GROUPS, groupVars, tuneGet } from "../supabase/functions/eltar/tune.ts";

const O = 7001, P = 7002, CHAT = 2_000_000_077;
async function start() {
  const t = await makeBot({ owner: O, seed: 5 });
  for (const [u, n, c] of [[O, "Хозяин", "paladin"], [P, "Странник", "mage"]] as const) {
    await t.store.createPlayer(u, n, c, 100, { ...newPlayerData(t.now()), kbv: KB_VER } as any);
    await t.db.query("update eltar.players set level = 40 where id = $1", [u]);
  }
  const said = () => t.vk.calls.filter((c) => (c.method === "messages.send" || c.method === "messages.edit") && c.params.message).map((c) => c.params);
  const check = () => {
    for (const x of said()) {
      const k = typeof x.keyboard === "string" ? JSON.parse(x.keyboard) : x.keyboard, r = k?.buttons ?? [];
      if (k?.inline) assert(r.length <= 6 && r.flat().length <= 10 && r.every((y: any) => y.length <= 5 && rowFits(y)), JSON.stringify(r.map((y: any) => y.map((b: any) => b.action.label))));
      for (const b of r.flat()) assert(JSON.stringify(b.action.payload ?? "").length <= 255, JSON.stringify(b.action));
      assert(!/undefined|NaN|\[object|[–—]/.test(x.message), x.message);
    }
  };
  const say = async (u: number, w: string, e = {}) => { t.advance(3000); t.vk.reset(); await t.msg(u, w, e); check(); return said().filter((x) => x.peer_id !== P || u === P).map((x) => x.message).join("\n---\n"); };
  const press = async (u: number, p: Record<string, unknown>) => { t.advance(3000); t.vk.reset(); await t.press(u, p); check(); return said().at(-1)?.message ?? JSON.stringify(t.vk.calls.find((c) => c.method === "messages.sendMessageEventAnswer")?.params.event_data ?? ""); };
  const yes = async () => { const k = kbPayloads(said().find((x) => /yes/.test(JSON.stringify(x.keyboard ?? "")))!).find((p) => p.k === "yes")!; return press(O, k); };
  /** «Отменить» под последним действием */
  const last = async () => ({ a: "owS", k: "undo", t: JSON.parse((await t.store.kvGet("own_log"))!).at(-1).t });
  return { t, last, said, say, press, yes, h: async (u: number) => (await t.store.getPlayer(u))! };
}

Deno.test("пульт: чужому ни слов, ни кнопок; величины героя целы", async () => {
  const { t, last, say, press, h } = await start(), was = await h(P);
  for (const w of ["пульт", "выдай мне 1000 золота", "поставь мне уровень 500", "прокачай меня", "поставь шанс добычи 100%", "замени всем кнопки на: рыбалка", "выдай всем 100 кристаллов", "поставь gold 5", "отмени"]) assertNotMatch(await say(P, w), /✅|Пульт|ВСЕМ/, w);
  await say(P, "Эль, выдай мне 1000 золота", { peer_id: CHAT });
  for (const p of [{ a: "ow" }, { a: "owS", k: "e", s: "g", p: "content.BALANCE.energyMax" }, { a: "owS", k: "max", u: P }, { a: "owS", k: "undo" }, { a: "owS", k: "yes", id: "x" }, { a: "mbS", k: "ow" }]) assertMatch(await press(P, p), /хозяина/, JSON.stringify(p));
  const now = await h(P);
  assertEquals([now.gold, now.gems, now.level, now.data.mb], [was.gold, was.gems, was.level, undefined]);
  assertEquals(await t.store.kvGet("own_log"), null);
  await t.db.close();
});

Deno.test("выдать, забрать, поставить, отменить: по номеру, имени, ответом, себе; числа с «к» и «млн», опечатки", async () => {
  const { t, last, say, press, h, said } = await start(), n = (await h(P)).num;
  assertMatch(await say(O, `эль передай игроку ${n} 23 новогодние игрушки`), /Игрушки[\s\S]*Стало: 23/);
  assertEquals((await h(P)).data.ev!.toys, 23);
  assert(t.vk.calls.some((c) => c.params.peer_id === P || String(c.params.peer_ids ?? c.params.user_id) === String(P)), "игрок узнал о подарке");
  assertMatch(await press(O, await last()), /Отменено/);
  assertEquals((await h(P)).data.ev!.toys, 0);
  const g = (await h(P)).gold;
  await say(O, "выдай игроку Странник 5к золота");
  assertEquals((await h(P)).gold, g + 5000);
  await say(O, "забери у игрока Странник 1 000 золота");
  assertEquals((await h(P)).gold, g + 4000);
  await say(O, `поставь игроку ${n} уровень 77`);
  assertEquals((await h(P)).level, 77);
  await say(O, "выдааай мне 2 млн руды");
  assertEquals((await h(O)).data.mats.ore, 2_000_000);
  const gm = (await h(P)).gems;
  await say(O, "Эль, выдай ему 100 кристаллов", { peer_id: CHAT, reply_message: { from_id: P, conversation_message_id: 5 } });
  assertEquals((await h(P)).gems, gm + 100);
  await say(O, `выдай игроку ${n} 300 крон`);
  assertEquals(Number((await t.store.bzGet(P))!.cash), 400);
  for (const [w, f] of [["питомца лиса", (p: any) => p.data.pets.length], ["реликвию зеркало 3", (p: any) => Object.values(p.data.rl.l)[0] === 3], ["боевого коня", (p: any) => p.data.hr.b], ["мифический меч 90", (p: any) => p.data.inv.some((x: any) => x.kind === "sword" && x.ilvl === 90)]] as const) {
    assertMatch(await say(O, `дай игроку ${n} ${w}`), /✅/, w);
    assert(f(await h(P)), w);
  }
  assertMatch(await say(O, `переименуй игрока ${n} в Лада`), /теперь «Лада»/);
  assertMatch(await say(O, "смени класс игроку Лада на воин"), /воин/);
  assertEquals((await h(P)).cls, "warrior");
  await say(O, "вылечи игрока Лада");
  assertEquals((await h(P)).data.hp, stats(await h(P)).maxHp);
  assertMatch(await say(O, "покажи игрока Лада"), /👤 Лада[\s\S]*Кристаллы: \d+/);
  assertMatch(await say(O, "сколько золота у игрока Лада"), /Золото/);
  // любая величина по имени
  await say(O, "поставь игроку Лада data.fish.got 12");
  assertEquals(((await h(P)).data as any).fish.got, 12);
  assertMatch(await say(O, "поставь игроку Лада data.mats.ore много"), /нужно число/);
  assertMatch(await say(O, "поставь игроку Лада data.__proto__.x 5"), /нет/);
  assertMatch(await say(O, "поставь игроку Лада data.mats 5"), /набор|число/);
  // беседа: разговор с Эль и просьбы не про героя пульт не перехватывает
  for (const w of ["Эль, дай мне совет", "Эль, убери 5 сообщений", "Эль, поставь ник Вася"]) assertNotMatch(await say(O, w, { peer_id: CHAT }), /Не понял, что выдать|Было:|✅/, w);
  // обычные слова остались обычными
  for (const w of ["сумка", "покажи сумку", "в бой", "отменить всё что было", "сделай меня счастливым"]) assertNotMatch(await say(O, w), /распоряжение/, w);
  assert(said().length);
  await t.db.close();
});

Deno.test("всем: только после «да», отменяется; гильдия, беседа, искры", async () => {
  const { t, last, say, press, yes, h } = await start(), g = (await h(P)).gold;
  assertMatch(await say(O, "выдай всем 500 золота"), /ВСЕМ/);
  assertEquals((await h(P)).gold, g);
  await yes();
  assertEquals((await h(P)).gold, g + 500);
  await press(O, await last());
  assertEquals((await h(P)).gold, g);
  await say(O, "выдай всем 10 игрушек"); await yes();
  assertEquals([(await h(P)).data.ev!.toys, (await h(O)).data.ev!.toys], [10, 10]);
  await say(O, "поставь всем энергию 77"); await yes();
  assertEquals((await h(P)).data.energy, 77);
  await say(O, "забань игрока Странник");
  assertEquals((await h(P)).banned, false);
  await yes();
  assertEquals((await h(P)).banned, true);
  await say(O, "разбань игрока Странник");
  assertEquals((await h(P)).banned, false);
  await t.msg(P, "привет всем", { peer_id: CHAT, conversation_message_id: 3 });
  await t.db.query("update eltar.chats set title = 'Тартар' where peer_id = $1", [CHAT]);
  assertMatch(await say(O, "поставь беседе Тартар золото 900"), /Стало: 900/);
  assertMatch(await say(O, "выдай игроку Странник 50 искр в беседе Тартар"), /Искры/);
  assertMatch(await say(O, "напиши в беседу Тартар Всем добра"), /Отправлено/);
  assert(t.vk.calls.some((c) => c.params.peer_id === CHAT && c.params.message === "Всем добра") || t.vk.calls.some((c) => /Всем добра/.test(String(c.params.message)) && !/Отправлено/.test(String(c.params.message))));
  await t.db.close();
});

Deno.test("игра на ходу: словом, по пути, кнопкой; сброс, отмена; ломающее не ставится; кнопки всем", async () => {
  const { t, last, say, press, yes, h } = await start(), base = BALANCE.lootChance, en = BALANCE.energyMax;
  try {
    assertMatch(await say(O, "поставь шанс добычи 40%"), /Стало: 0.4/);
    assertEquals(BALANCE.lootChance, 0.4);
    assertMatch(await say(O, "покажи шанс добычи"), /Сейчас: 0.4[\s\S]*Обычно/);
    await say(O, "сбрось шанс добычи");
    assertEquals(BALANCE.lootChance, base);
    await say(O, "поставь BALANCE.energyMax 44");
    assertEquals(BALANCE.energyMax, 44);
    await press(O, await last());
    assertEquals(BALANCE.energyMax, en);
    await press(O, { a: "owS", k: "e", s: "g", p: "content.BALANCE.energyMax" });
    assertMatch(await say(O, "+6"), new RegExp(`Стало: ${en + 6}`));
    await press(O, await last());
    assertMatch(await say(O, "поставь BALANCE.energyMax привет"), /число/);
    assertEquals([fullPath("BALANCE.__proto__.x"), fullPath("нет.такого"), tuneGet("content.BALANCE.нет")], [null, null, undefined]);
    // кнопки у всех
    assertMatch(await say(O, "эль, заменииу всех кнопки на: герой, рыбалка, моя кнопка"), /ВСЕХ[\s\S]*Рыбалка/);
    await yes();
    const kb = JSON.stringify(t.bot.mainKeyboard(await h(P)));
    assert(/Рыбалка/.test(kb) && /Главная/.test(kb) && /Всё/.test(kb) && !/Лавка/.test(kb), kb);
    assertMatch(await say(O, "замени всем кнопки на: герой, абырвалг"), /абырвалг/);
    await say(O, "верни всем обычные кнопки"); await yes();
    assertEquals(LOW.over, []);
  } finally { BALANCE.lootChance = base; BALANCE.energyMax = en; LOW.over = []; }
  await t.db.close();
});

Deno.test("пульт кнопками: каждый раздел игры и героя открывается, страницы и подписи влезают", async () => {
  const { t, press } = await start();
  assertMatch(await press(O, { a: "ow" }), /Пульт хозяина/);
  for (const k of ["pp", "kb", "msg", "help", "undo"]) assert((await press(O, { a: "owS", k })).length > 10, k);
  for (let n = 0; n < 5; n++) await press(O, { a: "owS", k: "help", n });
  await press(O, { a: "owS", k: "v", s: `p${P}` });
  await press(O, { a: "owS", k: "v", s: `p${P}`, p: "data.mats" });
  for (const g of GROUPS) {
    assert(groupVars(g.k).length, g.k);
    await press(O, { a: "owS", k: "v", s: "g", p: g.k });
  }
  for (let n = 0; n < 4; n++) await press(O, { a: "owS", k: "v", s: "g", p: "content.BALANCE", n });
  await t.db.close();
});

Deno.test("прокачка до предела: всё на максимуме, игра после неё работает, отмена возвращает прежнего героя", async () => {
  const { t, last, say, press, h } = await start();
  await press(O, { a: "hero" }); // награды за уровень уже получены
  const was = await h(O);
  assertEquals(await t.bot.lesson(P, "прокачай мой профиль до максимума"), "не беседа или нет владельца");
  assertEquals(await t.bot.lesson(O, "прокачай мой профиль до максимума"), "готово");
  await say(O, "поставь мне data.mb ow");
  assert(JSON.stringify(t.bot.mainKeyboard(await h(O))).includes("👑 Пульт"));
  assertMatch(await say(O, "отмени"), /Моя кнопка/);
  const p = await h(O);
  assertEquals([p.level, p.data.rb, Object.keys(p.data.eq).length], [1000, 10, 6]);
  assert(p.gold >= 1e9 && p.gems >= 1e6 && Number.isFinite(power(p)) && power(p) > power(was) * 100);
  assertEquals((await h(P)).level, 40);
  assert(Number((await t.store.bzGet(O))!.cash) >= 1e9);
  for (const a of [{ a: "home" }, { a: "hero" }, { a: "bag" }, { a: "forge" }, { a: "petV" }, { a: "home2" }, { a: "bz" }, { a: "bzx", x: "farm" }, { a: "bzx", x: "biz" }, { a: "bzx", x: "prop" }, { a: "bzx", x: "poz" }, { a: "rlc" }, { a: "ach" }, { a: "map" }, { a: "q" }, { a: "tal" }, { a: "hrs" }, { a: "grd" }, { a: "ev" }, { a: "go", l: 1 }]) {
    const x = await press(O, a);
    assert(!/ошибк|сломал/i.test(x), `${JSON.stringify(a)}: ${x}`);
  }
  await t.db.query("update eltar.players set data = jsonb_set(data, '{battle}', 'null') where id = $1", [O]);
  await press(O, await last());
  const b = await h(O);
  assertEquals([b.level, b.gold, b.gems, b.data.pets], [was.level, was.gold, was.gems, was.data.pets]);
  await t.db.close();
});

Deno.test("«Отменить» отменяет именно своё действие; что меняли позже, не затирает; отчёт по-русски", async () => {
  const { t, last, say, press, h } = await start();
  assertMatch(await say(O, "поставь мне data.mb ow"), /⭐ Моя кнопка\nБыло: свободно\nСтало: 👑 Пульт/);
  const g = (await h(P)).gold;
  await say(O, "выдай игроку Странник 100 золота");
  const first = await last();
  await say(O, "выдай игроку Странник 30 золота");
  assertMatch(await press(O, first), /Отменено[\s\S]*\+100/);
  assertEquals((await h(P)).gold, g + 30);
  assertMatch(await press(O, first), /уже отменено/);
  assertEquals((await h(P)).gold, g + 30);
  const give = await last();
  await say(O, "поставь игроку Странник золото 7");
  assertMatch(await press(O, give), /Позже вы меняли/);
  assertEquals((await h(P)).gold, 7);
  // из меню пульта сперва спрашивает
  assertMatch(await press(O, { a: "owS", k: "undo" }), /Отменить его\?/);
  assertEquals((await h(P)).gold, 7);
  await press(O, await last());
  assertEquals((await h(P)).gold, g + 30);
  assertEquals((await h(O)).data.mb, "ow");
  await t.db.close();
});

Deno.test("живая речь: просьбы, другой порядок слов, имя в падеже; чужое не достаётся себе", async () => {
  const { t, say, h } = await start(), n = (await h(P)).num, me = (await h(O)).gold;
  let g = (await h(P)).gold;
  for (const w of ["дай страннику 100 золота", `эль, пожалуйста, выдай игроку ${n} 100 золота`, `можешь выдать игроку ${n} 100 золота`, `выдать игроку ${n} 100 золота`, `игроку ${n} дай 100 золота`, `отправь игроку ${n} 100 золота`, `отдай игроку страннику 100 золота`]) {
    await say(O, w);
    assertEquals((await h(P)).gold, g += 100, w);
  }
  assertEquals((await h(O)).gold, me);
  assertMatch(await say(O, "дай незнакомцу 100 золота"), /Не нашёл/);
  assertEquals((await h(O)).gold, me);
  await say(O, "хочу 500 золота");
  assertEquals((await h(O)).gold, me + 500);
  await say(O, `сделай игрока ${n} 50 уровнем`);
  assertEquals((await h(P)).level, 50);
  assertMatch(await say(O, "покажи всех игроков"), /👥 Игроки/);
  assertMatch(await say(O, "дай мне денег"), /Сколько/);
  await say(O, `отправь игроку ${n} держись, скоро 100 золота в подарок`);
  assertEquals((await h(P)).gold, g);
  await t.db.close();
});

Deno.test("проба стикеров: только в личку владельца, отказ ВК попадает в отчёт", async () => {
  const t = await makeBot({ owner: 9001, admins: [9001] });
  assertMatch(await t.bot.lesson(9001, "!стикеры 1 50"), /прошли: 1 50; отказ: нет/);
  assertEquals(t.vk.calls.filter((c) => c.method === "messages.send").map((c) => c.params.sticker_id), [1, 50]);
  await t.db.close();
});
