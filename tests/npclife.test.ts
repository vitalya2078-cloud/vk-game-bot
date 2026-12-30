// Живые боты: нрав и часы, ответы по смыслу, память о боях, приглашения без назойливости, молва только о настоящих делах.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { newPlayerData, Player } from "../supabase/functions/eltar/engine.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { NPC, NPC_COUNT, newNpc, npcBoss } from "../supabase/functions/eltar/npc.ts";
import { addRumors, answer, awake, CALL, metFight, metOf, MET_MAX, npcCall, readRumors, Rumor, RUMOR, shiftOf, soulOf, SOULS, topicOf } from "../supabase/functions/eltar/npclife.ts";

const T0 = Date.UTC(2026, 11, 23, 9), A = 921, H = 3_600_000; // 12:00 по Москве
const ids = Array.from({ length: NPC_COUNT }, (_, i) => NPC.from + i);
const human = (level = 20): Player => ({ ...newNpc(3, seeded(2), T0), id: A, num: 1, name: "Герой", level, data: { ...newPlayerData(T0) } });
type T = Awaited<ReturnType<typeof makeBot>>;
async function make(t: T, level = 30) {
  await t.store.createPlayer(A, "Герой", "warrior", 100_000, { ...newPlayerData(T0), kbv: KB_VER, pio: 0 } as Player["data"]);
  await t.db.query("update eltar.players set level = $2 where id = $1", [A, level]);
}

Deno.test("нрав и часы: всех понемногу, днём есть кто угодно, глубокой ночью спят", () => {
  for (const s of Object.keys(SOULS)) assert(ids.filter((i) => soulOf(i) === s).length > NPC_COUNT / 8, s);
  const up = (h: number) => ids.filter((i) => awake(i, T0 + (h - 12) * H)).length;
  assertEquals(up(15), NPC_COUNT);
  assert(up(7) >= 20 && up(23) >= 20 && up(1) >= 20 && up(4) === 0, [7, 23, 1, 4].map(up).join());
});

Deno.test("разговор: понимает тему, честно говорит, кто он, не повторяется, помнит бой", () => {
  for (const [s, k] of [["Привет!", "hi"], ["ты бот?", "who"], ["кто ты", "who"], ["Пойдём в подземелье", "hike"], ["давай драться", "duel"], ["продай меч", "trade"], ["подари золота", "gift"], ["как дела?", "how"],
    ["спасибо", "thanks"], ["дай совет", "help"], ["ты дурак", "rude"], ["пока", "bye"], ["какой ты сильный", "praise"], ["расскажи анекдот", "joke"], ["лапкщшц", "other"], ["скучно", "other"], ["покажи карту", "other"]]) assertEquals(topicOf(s), k, s);
  const rng = seeded(4), p = human();
  for (const id of ids.slice(0, 24)) {
    const b = { ...newNpc(id - NPC.from, rng, T0) };
    for (const s of ["привет", "ты бот?", "бой", "поход", "цена", "подари", "помоги", "как дела", "спасибо", "крут", "пока", "шутка", "ыыы", "дурак"]) {
      const r = answer(b, p, s, T0, rng);
      assert(r.text.length > 2 && !/[—–]/.test(r.text) && r.text.length < 220, r.text);
      if (s === "ты бот?") assertMatch(r.text, /игр/i);
    }
    let prev = "";
    for (let i = 0; i < 6; i++) {
      const r = answer(b, p, "как дела", T0, rng).text;
      assert(r !== prev, r);
      prev = r;
    }
  }
  const b = newNpc(5, rng, T0);
  metFight(p, b.id, true, T0);
  assertMatch(answer(b, p, "привет", T0 + H, rng).text, /рошл/);
  assertEquals(answer(b, p, "давай бой", T0, rng).rows.flat().length, 1);
  assertEquals(answer(b, human(3), "давай бой", T0, rng).rows.length, 0, "дуэли ещё закрыты: кнопки нет");
  for (const id of ids) metFight(p, id, false, T0 + id % 1000);
  assertEquals(Object.keys(p.data.met!).length, MET_MAX);
  const sleepy = ids.find((i) => shiftOf(i)[0] === 12)!;
  assert(!awake(sleepy, T0 - 5 * H));
});

Deno.test("приглашения: раз в сутки, днём, без ответа всё реже, выключаются", async () => {
  const rng = seeded(9), near = ids.slice(40, 70).map((i) => newNpc(i - NPC.from, rng, T0));
  const store = { npcNear: () => Promise.resolve(near), getPlayer: (id: number) => Promise.resolve(near.find((x) => x.id === id) ?? null) } as any;
  // идём по расписанию месяц; игрок либо заходит каждый день, либо молчит
  const run = async (p: Player, days: number, plays: boolean) => {
    const at: number[] = [];
    let seen = T0 - 3 * H;
    for (let t = T0; t < T0 + days * 24 * H; t += 600_000) {
      if (plays && (t - T0) % (24 * H) === 20 * H) seen = t;
      const v = await npcCall(store, p, plays ? seen : Math.max(seen, t - 3 * H < (p.data.nc?.t ?? 0) ? 0 : seen), t, rng);
      if (!v) continue;
      at.push(t);
      const h = new Date(t + 3 * H).getUTCHours();
      assert(h >= CALL.from && h < CALL.to, String(h));
      assert(kbPayloads({ keyboard: v.kb } as any).some((x) => x.a === "npQ"), "можно отключить сразу");
    }
    return at;
  };
  const p = human(), a = await run(p, 14, true);
  assert(a.length >= 9 && a.length <= 14, String(a.length));
  assert(a.every((t, i) => !i || t - a[i - 1] >= CALL.gap));
  assert((await run(human(), 14, false)).length <= 3, "не играет - не зовём");
  for (const x of [{ nq: true }, { noN: true }, { nb: 1 }]) {
    const q = human();
    Object.assign(q.data, x);
    assertEquals(await run(q, 4, true), []);
  }
  assertEquals(await run(human(2), 3, true), []);
  for (let i = 0; i < 300; i++) assertEquals(await npcCall(store, human(4), T0 - 3 * H, T0, rng), null, "«Люди» ещё закрыты: дружить не зовём");
  const kid = human(9);
  kid.data.nc = undefined;
  let v = null;
  while (!v) v = await npcCall(store, kid, T0 - 3 * H, T0, rng);
  assertMatch(v.text, /Предложение дружбы/);
  // четыре приглашения подряд без ответа - больше не зовём, пока не вернётся
  const q = human();
  q.data.nc = { t: T0 - 200 * H, n: CALL.stop };
  for (let i = 0; i < 300; i++) assertEquals(await npcCall(store, q, T0 - 60 * H - 145 * H, T0, rng), null);
});

Deno.test("босс: бот дерётся по-настоящему, на копии героя; уровни кнопок те же, что в меню", () => {
  const rng = seeded(6);
  let win = 0, all = 0;
  for (let i = 0; i < NPC_COUNT; i++) {
    const p = newNpc(i, rng, T0);
    if (p.level < 10 || p.level > 40) continue;
    const was = JSON.stringify(p);
    all++;
    if (npcBoss(p, 1, rng)) win++;
    assertEquals(JSON.stringify(p), was);
  }
  assert(win > 0 && all > 10, `${win}/${all}`);
  const weak = newNpc(0, rng, T0);
  weak.level = 5;
  weak.data.eq = {};
  assert(!npcBoss(weak, 5, rng), "слабому босс не по зубам");
});

Deno.test("молва: сверху важное, без повторов, старое уходит", () => {
  const r = (k: Rumor["k"], id: number, t = T0): Rumor => ({ k, id, t, s: `${k}${id}` });
  const l = addRumors([r("duel", 1), r("lot", 2)], [r("lot", 3), r("boss", 4), r("boss", 5), r("duel", 1), r("cv", 6)]);
  assertEquals(l.map((x) => x.s), ["boss4", "duel1", "cv6", "lot2"]);
  assertEquals(readRumors(JSON.stringify([r("lvl", 1, T0 - 13 * H), r("lvl", 2)]), T0).length, 1);
  assertEquals(readRumors("мусор", T0), []);
});

Deno.test("в игре: молва, поход с незнакомцем, дуэль с памятью, профиль, отказ и выключатель", async () => {
  const t = await makeBot({ start: T0, npc: true, seed: 11 });
  await make(t);
  for (let i = 0; i < 24; i++) (t.advance(600_000), await t.bot.tick());
  const news = readRumors(await t.store.kvGet(RUMOR.key), t.now());
  assert(news.length >= 5 && new Set(news.map((x) => x.k)).size >= 3, JSON.stringify(news));
  // победа в дуэли из молвы записана герою
  const w = news.find((x) => x.k === "duel")!;
  assert((await t.store.getPlayer(w.id))!.pvp > 0);
  await t.press(A, { a: "mo" });
  assertMatch(t.vk.sent().at(-1)!, /📯 Молва/);
  await t.msg(A, "молва");
  assertMatch(t.vk.sent().at(-1)!, /📯 Молва/);
  const bot = NPC.from + 70;
  t.vk.reset();
  await t.press(A, { a: "npY", t: bot });
  assert((await t.store.getPlayer(A))!.data.fr!.includes(bot));
  assert(t.vk.sent().some((x) => /Поход вдвоём[\s\S]*(раунд|Пришлось отступить)/.test(x)), t.vk.sent().join("\n---\n"));
  t.advance(H);
  await t.press(A, { a: "dlI", t: bot, s: 0 });
  assertMatch(t.vk.sent().at(-1)!, /принимает ваш вызов[\s\S]*(Победа ваша|Победа за соперником)[\s\S]*«/);
  const m = metOf((await t.store.getPlayer(A))!, bot)!;
  assertEquals(m.w + m.l, 1);
  await t.msg(A, `профиль ${NPC.num + 70}`);
  assertMatch(t.vk.sent().at(-1)!, /управляет сама игра\n. Нрав: [\s\S]*Ваши дуэли: побед \d, поражений \d/u);
  await t.press(A, { a: "npN", t: bot });
  assertMatch(t.vk.sent().at(-1)!, /«/);
  await t.press(A, { a: "npQ", v: 0 });
  assertEquals((await t.store.getPlayer(A))!.data.nq, true);
  await t.press(A, { a: "npQ", v: 1 });
  assertEquals((await t.store.getPlayer(A))!.data.nq, undefined);
  await t.press(A, { a: "npY", t: 5 });
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /уже не работает/);
  await t.db.close();
});
