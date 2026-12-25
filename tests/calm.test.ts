// Для тех, кто не любит бои: мирный путь, загадка дня, истории, харчевня, игры беседы без героя.
import { assert, assertEquals, assertMatch, assertNotMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { CALM, CALM_DEALS, calmXp, isCalm, WARLIKE } from "../supabase/functions/eltar/calm.ts";
import { FACTS, WHO } from "../supabase/functions/eltar/company.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { DISH_KEYS, DISHES, guestOf, INN, innNow, serveGuest } from "../supabase/functions/eltar/inn.ts";
import { QUESTS } from "../supabase/functions/eltar/meta.ts";
import { CALM_STEPS, KB_VER, STEPS } from "../supabase/functions/eltar/nav.ts";
import { ensureQuests, questReward } from "../supabase/functions/eltar/progress.ts";
import { chatWord, dayNo, puzzleOf, RD, riddleAnswer, riddleHint, riddleNo, riddleNow, starsNow, wordAt, WORDS } from "../supabase/functions/eltar/riddles.ts";
import { endsOf, TALES } from "../supabase/functions/eltar/tales.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";

const T0 = Date.UTC(2026, 11, 24, 9), H = 3_600_000, DAY = 24 * H, A = 941, B = 942, CHAT = 2_000_000_041;
type T = Awaited<ReturnType<typeof makeBot>>;
const said = (t: T) => t.vk.calls.filter((c) => (c.method === "messages.send" || c.method === "messages.edit") && c.params.message).map((c) => c.params);
/** Последний экран; вести о выполненных делах приходят следом и не в счёт. */
const last = (t: T) => said(t).filter((x) => !/^(🧭 Дело дня|🎯 Контракт)/.test(x.message)).at(-1)!;
const hero = (level = 1): any => ({ id: 77, level, xp: 0, gold: 1000, gems: 0, cls: "druid", data: newPlayerData(T0) });

Deno.test("загадки: слова годны, в каждом деле ровно один вор, круг слов без повторов", () => {
  const all = Object.values(WORDS).flat();
  assertEquals(new Set(all.map((x) => x[0])).size, all.length);
  for (const g of Object.values(WORDS)) assert(g.length >= 6);
  for (const x of all) for (const h of x.slice(1)) {
    assert(!/[–—]/.test(h) && h.length <= 80, h);
    assert(!new RegExp(`(^|[^а-яё])${x[0]}([^а-яё]|$)`, "i").test(h), `подсказка называет ответ: ${h}`);
  }
  assertEquals(new Set(all.map((_, i) => wordAt(i).w)).size, all.length);
  for (let d = RD.first; d < RD.first + 800; d++) {
    const z = puzzleOf(d);
    assertEquals(JSON.stringify(puzzleOf(d)), JSON.stringify(z), "у всех одна");
    assertEquals(new Set(z.opts).size, z.opts.length);
    if (z.kind === "word") continue;
    // решаем заново по одному тексту: врёт только вор
    const say = z.text.filter((l) => /^\s+«/.test(l)).map((l) => l.trim().slice(1, -1)), names = z.opts;
    const at = (s: string) => names.findIndex((n) => s.includes(n));
    const ok = (s: string, t: number) => {
      const who = names.map((n, i) => (s.includes(n) ? i : -1)).filter((i) => i >= 0);
      return /тут ни при чём|говорит правду/.test(s) ? t !== at(s) : /из двоих/.test(s) ? who.includes(t) : t === at(s);
    };
    assertEquals(names.map((_, t) => t).filter((t) => say.every((s, i) => ok(s, t) !== (i === t))), [z.ans], z.text.join("\n"));
    assertEquals(say.filter((s) => /из двоих/.test(s)).length, 3, "по фразе вора не узнать");
    assert(/из двоих/.test(say[z.ans]));
    for (const h of z.hints) assert(!h.includes(names[z.ans]), "подсказка не о воре");
  }
  const day = dayNo(T0), soon = new Set([0, 1, 2, 3, 4, 5, 6, 7].map((i) => wordAt(Math.floor(day / 2) + i).w));
  for (let i = 0; i < 100; i++) assert(!soon.has(chatWord(day, () => i / 100).w), "беседа не подскажет ответ дня");
});

Deno.test("загадка: звёзды, промахи, серия, ночь в Москве", () => {
  const p = hero(5), day = dayNo(T0), z = puzzleOf(day), bad = z.opts.map((_, i) => i).filter((i) => i !== z.ans);
  assertEquals(starsNow(riddleNow(p, T0)), 3);
  riddleHint(p, T0);
  assert(!riddleAnswer(p, day, bad[0], T0).over);
  assertThrows(() => riddleAnswer(p, day, bad[0], T0));
  const r = riddleAnswer(p, day, z.ans, T0);
  assertEquals([r.ok, r.stars, p.data.rdl.s], [true, 1, 1]);
  assertThrows(() => riddleAnswer(p, day, z.ans, T0));
  assertThrows(() => riddleAnswer(p, day, z.ans, T0 + DAY), Error, "вчерашняя");
  let gems = 0;
  for (let i = 1; i < 7; i++) gems += riddleAnswer(p, day + i, puzzleOf(day + i).ans, T0 + i * DAY).gems;
  assertEquals([p.data.rdl.s, gems], [7, RD.gems]);
  const d8 = day + 8, w = puzzleOf(d8).opts.map((_, i) => i).filter((i) => i !== puzzleOf(d8).ans);
  assertEquals(riddleNow(p, T0 + 8 * DAY).s, 0, "пропустил день");
  riddleAnswer(p, d8, w[0], T0 + 8 * DAY);
  assert(riddleAnswer(p, d8, w[1], T0 + 8 * DAY).over);
  assertEquals(dayNo(Date.UTC(2026, 11, 23, 20, 59)) + 1, dayNo(Date.UTC(2026, 11, 23, 21)));
  assertEquals(riddleNo(dayNo(Date.UTC(2026, 11, 23, 12))), 1);
});

Deno.test("истории: все страницы достижимы, каждая дорога кончается, кнопки влезают, без тире", () => {
  for (const t of TALES) {
    const seen = new Set<string>(), walk = (k: string, path: string[]) => {
      assert(t.at[k], `${t.id}: нет страницы ${k}`);
      assert(path.length < 25, `${t.id}: слишком долго`);
      seen.add(k);
      const x = t.at[k];
      assert(!!x.end !== !!x.o, `${t.id}:${k}`);
      assert(!/[–—]/.test(x.t) && x.t.length < 700);
      for (const [l, to] of x.o ?? []) {
        assert(rowFits([{ action: { type: "callback", label: l, payload: "{}" } } as any]), l);
        assert(!path.includes(to), `${t.id}: круг через ${to}`);
        walk(to, [...path, to]);
      }
    };
    walk("s", ["s"]);
    assertEquals(seen.size, Object.keys(t.at).length, `${t.id}: лишние страницы`);
    assert(endsOf(t).length >= 4 && new Set(endsOf(t)).size === endsOf(t).length);
  }
});

Deno.test("харчевня: гости копятся до четырёх, угаданное блюдо платит вдвое, припасы уходят", () => {
  const p = hero(5);
  assertEquals(innNow(p, T0).c, 2);
  p.data.inn = { c: 0, t: T0, n: 0, l: 0 };
  assertEquals([innNow(p, T0 + 119 * 60_000).c, innNow(p, T0 + 2 * H).c, innNow(p, T0 + 50 * H).c], [0, 1, INN.max]);
  assertThrows(() => serveGuest(p, "oat", 0, T0), Error, "пусто");
  const want = new Set<string>();
  for (let n = 0; n < 60; n++) want.add(guestOf(p, { c: 1, t: 0, n, l: 0 }).want);
  assertEquals(want.size, 4);
  p.data.inn = { c: 4, t: T0, n: 0, l: 0 };
  p.data.fish = { c: 0, t: T0, n: 10, v: 100, got: 10, rec: {} };
  p.data.mats.herb = 10;
  const g = guestOf(p, p.data.inn), x = DISHES[g.want], before = p.gold;
  const r = serveGuest(p, g.want, 0, T0);
  assertEquals([r.ok, p.data.fish.n, p.data.fish.v, p.data.mats.herb], [true, 10 - x.fish, 100 - 10 * x.fish, 10 - x.herb]);
  assertEquals(r.gold, Math.round(questReward(5).gold * INN.pay));
  assert(p.gold > before);
  assertThrows(() => serveGuest(p, "oat", 0, T0), Error, "другой гость");
  const miss = DISH_KEYS.find((d) => d !== guestOf(p, p.data.inn).want)!;
  assert(!serveGuest(p, miss, 1, T0).ok);
  p.data.fish.n = 0;
  p.data.mats.herb = 0;
  assertThrows(() => serveGuest(p, "soup", 2, T0), Error, "Не хватает");
});

Deno.test("баланс: мирный опыт ограничен днём и медленнее боёв; дела дня мирного героя без битв", () => {
  for (const l of [1, 5, 20, 60, 200]) {
    const p = hero(l);
    let sum = 0;
    for (let i = 0; i < 500; i++) sum += calmXp(p, 0, T0) + (p.level = l, calmXp(p, CALM.guest, T0));
    assert(sum <= questReward(l).xp * CALM.cap * 1.1, `${l}: ${sum}`);
    // бой у героя уровня l даёт 12 + 7l: полсотни боёв в день заметно выгоднее
    assert(sum < 50 * (12 + 7 * l), `${l}: ${sum}`);
    p.level = l;
    assert(calmXp(p, 1, T0 + DAY) > 0, "назавтра снова");
    p.data.clm.on = 1;
    p.data.q = undefined;
    const q = ensureQuests(p, T0).list.map((x) => QUESTS.find((y) => y.id === x.id)!.counter);
    assert(q.length === 5 && q.every((c) => CALM_DEALS.has(c)), q.join());
  }
  assertEquals(CALM_STEPS.length, STEPS.length);
  for (const s of CALM_STEPS) assert(!WARLIKE.has(String(s.a.a)));
});

Deno.test("мирный новичок: одна кнопка, шесть шагов без боя, рост без вестей о битвах", async () => {
  const t = await makeBot({ grow: true, start: T0 });
  const go = async (p: Record<string, unknown>) => { t.advance(3000); await t.press(A, p); };
  await t.msg(A, "начать");
  const pc = said(t).flatMap((x) => (x.keyboard ? kbPayloads(x) : [])).find((x) => x.pc === 1)!;
  await go(pc);
  await go({ a: "nmK" });
  assert(said(t).some((x) => /Утро у Тихой заводи/.test(x.message)) && said(t).some((x) => /селится у Тихой заводи/.test(x.message)));
  const low = said(t).filter((x) => x.keyboard?.inline === false).at(-1)!;
  const names = low.keyboard.buttons.flat().map((b: any) => b.action.label);
  assert(names.includes("🎲 Досуг") && names.includes("📜 Дела") && !names.includes("⚔ Походы"), names.join());
  assert(low.keyboard.buttons.every((r: any) => rowFits(r)));
  assert(isCalm((await t.store.getPlayer(A))!));
  // шаг 1: рыба
  await go({ a: "fsC" });
  await go({ a: "fsP", x: (await t.store.getPlayer(A))!.data.fish!.q!.x });
  await go({ a: "tut", i: 0 });
  // шаг 2: гость
  await go({ a: "inn" });
  assertMatch(last(t).message, /Что подать\?/);
  assert(last(t).keyboard.buttons.every((r: any) => rowFits(r)));
  await go({ a: "innS", d: "oat", n: 0 });
  await go({ a: "tut", i: 1 });
  // шаг 3: загадка
  await go({ a: "rdl" });
  assertMatch(last(t).message, /Загадка дня №2/);
  const z = puzzleOf(dayNo(t.now()));
  await go({ a: "rdlA", d: dayNo(t.now()), i: z.ans });
  assertMatch(last(t).message, /Разгадано![\s\S]*⭐⭐⭐[\s\S]*ref=r1-zagadka/);
  assertEquals(said(t).filter((x) => /Перешлите/.test(x.message)).at(-1)!.message.split("Перешлите")[1].includes(z.opts[z.ans]), false, "в пересылке нет ответа");
  await go({ a: "tut", i: 2 });
  await go({ a: "daily" });
  await go({ a: "tut", i: 3 });
  // шаг 5: история до конца
  await go({ a: "tlO", t: "goat" });
  for (let i = 0; i < 9; i++) {
    const p = kbPayloads(last(t)).find((x) => x.a === "tlG");
    if (!p) break;
    await go(p);
    if (i === 0) { const n = said(t).length; await go(p); assert(!said(t).slice(n).some((x) => /Концовка/.test(x.message)), "старая страница не листается"); await go({ a: "tlO", t: "goat" }); }
  }
  assertMatch(last(t).message, /🏁 Концовка/);
  await go({ a: "tut", i: 4 });
  assertEquals((await t.store.getPlayer(A))!.data.tut!.n, 5);
  await go({ a: "home" });
  assertNotMatch(last(t).message, /Энергия|Здоровье|босс/i);
  // рост: про битвы молчим, Уют и дом не «открываются» заново
  await t.db.query("update eltar.players set level = 12, data = data - 'tut' where id = $1", [A]);
  t.vk.reset();
  await go({ a: "home" });
  for (const x of said(t)) assertNotMatch(x.message, /Арена|Башня|Автобой|Рыбалка\n|Дом\n/);
  // вернуть бои
  await go({ a: "uyS", v: 0 });
  assert(!isCalm((await t.store.getPlayer(A))!));
  await go({ a: "home" });
  assertMatch(last(t).message, /Энергия/);
  await t.db.close();
});

Deno.test("обычный герой: Уют с 6 уровня, харчевня с 18, мирная жизнь словом хоть сразу; слова и украшения", async () => {
  const t = await makeBot({ grow: true, start: T0 });
  await t.store.createPlayer(A, "Аня", "warrior", 5000, { ...newPlayerData(T0), kbv: KB_VER, pio: 0 } as any);
  const say = async (w: string) => { t.advance(3000); await t.msg(A, w); return last(t).message as string; };
  assertMatch(await say("загадка"), /🔒[\s\S]*на 6 уровне/);
  assertMatch(await say("харчевня"), /🔒[\s\S]*на 18 уровне/);
  assertMatch(await say("мирная жизнь"), /Мирная жизнь: выключена/);
  await t.db.query("update eltar.players set level = 18, data = data || jsonb_build_object('sn', 18) where id = $1", [A]);
  for (const [w, re] of [["уют", /🎲 Досуг/], ["истории", /Погасший маяк/], ["харчевня", /Ваша харчевня/], ["загадка дня", /Загадка дня №/]] as const) assertMatch(await say(w), re, w);
  await t.press(A, { a: "innU" });
  t.advance(3000);
  await t.press(A, { a: "innY", l: 1 });
  t.advance(3000);
  await t.press(A, { a: "innY", l: 1 });
  const p = (await t.store.getPlayer(A))!;
  assertEquals([p.data.inn!.l, p.gold], [1, 4500], "второй раз не списали");
  await t.db.close();
});

Deno.test("беседа: три игры без героя", async () => {
  const t = await makeBot({ start: Date.now() });
  const chat = async (u: number, text: string) => { t.advance(3000); await t.msg(u, text, { peer_id: CHAT, conversation_message_id: Math.floor(t.now() / 1000) % 1e6 }); };
  const go = async (u: number, p: Record<string, unknown>) => { t.advance(3000); await t.press(u, p, CHAT, 50); };
  const find = (x: string) => said(t).flatMap((m) => (m.keyboard ? kbPayloads(m) : [])).filter((p) => p.a === "cf" && p.x === x).at(-1)!;
  for (const f of FACTS) for (const s of [f[0], f[2]]) assert(!/[–—]/.test(s), s);
  assert(FACTS.filter((f) => f[1]).length >= 10 && WHO.length >= 20);
  await chat(A, "привет");
  await chat(B, "и вам привет");
  await chat(A, "Эль, компания");
  assertMatch(last(t).message, /Игры для компании/);
  await go(A, find("tf"));
  assertMatch(last(t).message, /Правда или ложь/);
  const v = find("v");
  let n = said(t).length;
  await go(B, find("end"));
  assert(!said(t).slice(n).some((x) => /Это (правда|ложь)/.test(x.message)), "итог только ответившим");
  await go(A, { ...v, k: 1 });
  await go(A, { ...v, k: 0 });
  assertMatch(last(t).message, /Ответили: 1/);
  await go(A, find("end"));
  assertMatch(last(t).message, /Это (правда|ложь)/);
  await chat(A, "Эль, кто из нас");
  assertMatch(last(t).message, /Кто из нас .*\?/);
  await go(A, { ...find("v"), k: 0 });
  await go(B, { ...find("v"), k: 0 });
  await go(B, find("end"));
  assertMatch(last(t).message, /👑 .+: 2|👑[\s\S]*: 2/);
  await chat(A, "Эль, угадай слово");
  const w = (await t.store.tblGet<any>(CHAT, "fun"))!.state.w as string;
  n = said(t).length;
  await chat(B, "какой сегодня день?");
  assertEquals(said(t).length, n, "обычный разговор не трогаем");
  await go(A, find("hint"));
  await chat(B, `${w[0].toUpperCase()}${w.slice(1)}!`);
  assert(said(t).some((x) => x.message.includes(`Ответ: ${w}`) && /Угадывает/.test(x.message)));
  assertEquals(await t.store.tblGet(CHAT, "fun"), null);
  // брошенную игру закрывает расписание
  await go(A, { a: "cf", x: "gs" });
  t.advance(31 * 60_000);
  await t.bot.tick();
  assertEquals(await t.store.tblGet(CHAT, "fun"), null);
  assert(!(await t.bot.chat.extra.ext(CHAT)).fg);
  await t.db.close();
});
