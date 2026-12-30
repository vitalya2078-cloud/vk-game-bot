// Уют, часть вторая: сериал, сад с обменом, находки, письма в бутылке, общее дело беседы.
import { assert, assertEquals, assertMatch, assertNotMatch, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { badLetter, BOTTLE } from "../supabase/functions/eltar/bottle.ts";
import { clueText, dealClue, needVotes } from "../supabase/functions/eltar/casework.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";
import { FIND_PAGES, findPage, findReady, findTake, postcard, POSTCARDS } from "../supabase/functions/eltar/finds.ts";
import { childOf, cross, FLOWERS, GARDEN, gather, GROW, plant, sellSurplus } from "../supabase/functions/eltar/garden.ts";
import { FISH } from "../supabase/functions/eltar/meta3.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { questReward } from "../supabase/functions/eltar/progress.ts";
import { casePuzzle, thieves } from "../supabase/functions/eltar/riddles.ts";
import { SERIAL } from "../supabase/functions/eltar/serial.ts";
import { chapters, endsOf, nextChapter, pageText, taleGo, taleOpen } from "../supabase/functions/eltar/tales.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";

const T0 = Date.UTC(2026, 11, 24, 9), H = 3_600_000, DAY = 24 * H, A = 951, B = 952, C = 953, OWNER = 959, CHAT = 2_000_000_051;
type T = Awaited<ReturnType<typeof makeBot>>;
const said = (t: T) => t.vk.calls.filter((c) => (c.method === "messages.send" || c.method === "messages.edit") && c.params.message).map((c) => c.params);
const snackOf = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? "");
const last = (t: T, u?: number) => said(t).filter((x) => !u || Number(x.peer_ids ?? x.peer_id) === u).filter((x) => !/^(🧭 Дело дня|🎯 Контракт)/.test(x.message)).at(-1)!;
const hero = (level = 20): any => ({ id: 77, level, xp: 0, gold: 100000, gems: 0, cls: "druid", data: newPlayerData(T0) });
const put = async (t: T, id: number, name: string, over = {}) => { await t.store.createPlayer(id, name, "warrior", 50000, { ...newPlayerData(t.now()), kbv: KB_VER, pio: 0, sn: 20, ...over } as any); await t.db.query("update eltar.players set level = 20 where id = $1", [id]); };
const fits = (v: any) => assert((v.keyboard?.buttons ?? []).every((r: any) => rowFits(r)) && (v.keyboard?.buttons ?? []).flat().length <= 10 && (v.keyboard?.buttons ?? []).length <= 6, v.message);

Deno.test("сериал: страницы достижимы, ссылки на прошлое верны, глава в неделю и по порядку", () => {
  SERIAL.forEach((t, n) => {
    const seen = new Set<string>(), walk = (k: string, path: string[]) => {
      const x = t.at[k];
      assert(x, `${t.id}:${k}`);
      seen.add(k);
      assert(!!x.end !== !!x.o && x.t.length < 700 && !/[–—]/.test(x.t), `${t.id}:${k}`);
      for (const [c, e, s] of x.if ?? []) {
        const i = SERIAL.findIndex((y) => y.id === c);
        assert(i >= 0 && i < n && SERIAL[i].at[e]?.end && !/[–—]/.test(s), `${t.id}:${k} помнит ${c}:${e}`);
      }
      for (const [l, to] of x.o ?? []) {
        assert(rowFits([{ action: { type: "callback", label: l, payload: "{}" } } as any]), l);
        assert(!path.includes(to), `${t.id}: круг через ${to}`);
        walk(to, [...path, to]);
      }
    };
    walk("s", ["s"]);
    assertEquals(seen.size, Object.keys(t.at).length, t.id);
    assert(endsOf(t).length >= 2);
  });
  assertEquals([chapters(T0), chapters(Date.UTC(2026, 11, 27, 20, 59)), chapters(Date.UTC(2026, 11, 27, 21)), chapters(T0 + 400 * DAY)], [1, 1, 2, SERIAL.length]);
  const p = hero();
  assertThrows(() => taleOpen(p, "z2", false, T0), Error, "не вышла");
  assertThrows(() => taleOpen(p, "z2", false, T0 + 7 * DAY), Error, "прошлую");
  taleOpen(p, "z1", false, T0);
  taleGo(p, "z1", "s", 1, T0);
  taleGo(p, "z1", "go", 0, T0);
  assertEquals([p.data.tls.l.z1, nextChapter(p, T0), nextChapter(p, T0 + 7 * DAY)?.id], ["mid", null, "z2"]);
  assertMatch(pageText(p, SERIAL[1], "s"), /Вторая, целая/);
  assertNotMatch(pageText(p, SERIAL[1], "s"), /белый свет/);
});

Deno.test("сад: все виды выводятся, доход мал, лишнее продаётся, грядок четыре", () => {
  const p = hero();
  assertEquals(new Set(FLOWERS.map((f) => f.id)).size, 16);
  const seen = new Set(FLOWERS.filter((f) => f.t === 1).map((f) => f.id));
  for (const f of FLOWERS.filter((x) => x.from)) {
    assert(f.from!.every((x) => seen.has(x)), f.id);
    assertEquals(childOf(f.from![1], f.from![0])!.id, f.id, "порядок не важен, пара одна");
    seen.add(f.id);
  }
  plant(p, "rom", T0); plant(p, "tul", T0); plant(p, "rom", T0); plant(p, "sun", T0);
  assertThrows(() => plant(p, "rom", T0), Error, "заняты");
  assertThrows(() => plant(p, "moo", T0), Error, "выводят сами");
  assertThrows(() => gather(p, T0 + GROW[1] - 1));
  const g = gather(p, T0 + GROW[1]);
  assertEquals([g.list.length, g.fresh.length], [4, 3]);
  const x = cross(p, "tul", "rom", T0);
  assertEquals([x.f!.id, x.fresh, p.data.grd.f.rom, p.data.grd.f.tul], ["bel", true, 1, 0]);
  assertThrows(() => cross(p, "tul", "sun", T0), Error, "уже нет");
  p.data.grd.f = { rom: 5, moo: 3, bel: 1, mis: 1 };
  assertEquals(cross(p, "rom", "mis", T0).f, null);
  assertEquals([p.data.grd.f.rom, p.data.grd.f.mis], [5, 1], "не сошлись - целы");
  assertEquals(sellSurplus(p).n, 4);
  assertThrows(() => sellSurplus(p));
  // круглые сутки у сада: меньше двух заданий дня золотом за вычетом семян
  const day = 6 * GARDEN.beds * (GARDEN.sell - GARDEN.seed) * questReward(20).gold;
  assert(day < questReward(20).gold);
});

Deno.test("находки: половина, вся страница, открытки не повторяются", () => {
  const p = hero();
  for (const x of FIND_PAGES) assertEquals(findReady(p, x.k), 0);
  p.data.fish = { c: 0, t: T0, n: 0, v: 0, got: 5, rec: Object.fromEntries(FISH.slice(0, 5).map((f) => [f.id, 100])) };
  assertEquals(findTake(p, "fish").gems, 0);
  assertThrows(() => findTake(p, "fish"));
  p.data.fish.rec = Object.fromEntries(FISH.map((f) => [f.id, 100]));
  assertEquals(findTake(p, "fish").gems, 10);
  assertThrows(() => findTake(p, "fish"));
  const got = POSTCARDS.map(() => postcard(p, 1, () => 0));
  assertEquals(new Set(got).size, POSTCARDS.length);
  assertEquals([postcard(p, 1, () => 0), findPage(p, "pc").got], [null, POSTCARDS.length]);
});

Deno.test("бутылка: что не пропускаем", () => {
  for (const s of ["Сегодня видел радугу над рекой.", "Мне 25 лет, и я боюсь пауков. А вы?", "Какая книга вас изменила?", "Тгда было лето... и мы пели.", "Встретил кота. Он был рыж.Мне понравилось"]) assertEquals(badLetter(s), "", s);
  for (const s of ["коротко", "а".repeat(401), "Пиши мне vk.com/durov скорее", "Мой номер 8 (912) 345-67-89, звони", "Пиши в телеграм, поболтаем", "мой тг такой же как ник", "Вот @durov1 мой ник, пиши", "[id1|Павел] привет привет", "привет сука, как дела"]) assert(badLetter(s), s);
});

Deno.test("бутылка: написать, выловить, ответить, пожаловаться, рассудить", async () => {
  const t = await makeBot({ start: T0, owner: OWNER, admins: [OWNER] } as any);
  for (const [id, n] of [[A, "Аня"], [B, "Боря"], [C, "Вера"], [OWNER, "Хозяин"]] as const) await put(t, id, n);
  const go = async (u: number, p: Record<string, unknown>) => { t.advance(3000); await t.press(u, p); };
  const say = async (u: number, x: string) => { t.advance(3000); await t.msg(u, x); };
  await say(A, "бутылка");
  assertMatch(last(t).message, /Плавает писем для вас: 0/);
  fits(last(t));
  await go(A, { a: "btO" });
  assertMatch(last(t).message, /Напишите первым/);
  await go(A, { a: "btW" });
  await say(A, "Пишите на vk.com/anya");
  assertMatch(last(t).message, /не влезают/);
  await say(A, "Сегодня я впервые испекла хлеб.");
  assertMatch(last(t).message, /уплыла|поплыла/);
  assertMatch(last(t).message, /Ваших ещё в море: 1/);
  await go(A, { a: "btW" });
  await say(A, "И ещё одно письмо в тот же день.");
  assertMatch(last(t).message, /завтра/);
  await go(A, { a: "btO" });
  assertMatch(last(t).message, /ни одной бутылки/, "своё не вылавливается");
  await go(B, { a: "btO" });
  assertMatch(last(t).message, /испекла хлеб/);
  assertNotMatch(JSON.stringify(last(t)), /Аня|951/, "имени и id автора нет ни в тексте, ни в кнопках");
  fits(last(t));
  const id = Number(kbPayloads(last(t)).find((x) => x.a === "btA")!.i);
  await go(C, { a: "btA", i: id });
  await say(C, "Чужое письмо, а я отвечаю.");
  assertMatch(last(t).message, /унесло волной/);
  await go(B, { a: "btA", i: id });
  t.vk.reset();
  await say(B, "С маслом он вкуснее всего!");
  const back = said(t).find((x) => /Бутылка вернулась/.test(x.message))!;
  assertMatch(JSON.stringify(back.peer_ids ?? back.peer_id ?? back.user_id), /951/);
  assertNotMatch(back.message + JSON.stringify(back.keyboard), /Боря|952/);
  // автор отвечает на ответ: слова, похожие на команду, и короткие - тоже письмо; второй раз на то же нельзя
  assertMatch(last(t, B).message, /Ответ уплыл к автору/);
  const r1 = kbPayloads(back).find((x) => x.a === "btR")!;
  await go(A, r1);
  t.vk.reset();
  await say(A, "Кто ты такой, воин?");
  const got = said(t).find((x) => /Автор письма отвечает/.test(x.message))!;
  assertMatch(got.message + JSON.stringify(got.peer_ids ?? got.peer_id), /«Кто ты такой, воин\?»[\s\S]*952/);
  assertMatch(last(t, A).message, /Ответ уплыл\. /);
  await go(A, r1);
  await say(A, "Ау");
  assertMatch(last(t).message, /унесло волной/);
  const r2 = kbPayloads(got).find((x) => x.a === "btA")!;
  await go(B, r2);
  t.vk.reset();
  await say(B, "Кто я?");
  assertMatch(said(t).find((x) => /Незнакомец отвечает/.test(x.message))!.message, /«Кто я\?»/);
  await say(A, "бутылка");
  assertMatch(last(t).message, /Незнакомец вам ответил:\n«Кто я\?»/);
  fits(last(t));
  await go(A, kbPayloads(last(t)).find((x) => x.a === "btR")!);
  t.vk.reset();
  await say(A, "меню");
  assert(!said(t).some((x) => /«меню»/.test(x.message)), "«меню» незнакомцу не уходит");
  // жалоба на ответ: владельцу приходит письмо с автором, пара больше не встретится
  t.vk.reset();
  await go(A, { a: "btB", i: id });
  const court = said(t).find((x) => /Жалоб на письма: 1/.test(x.message))!;
  assertMatch(court.message, /Боря[\s\S]*С маслом/);
  await go(A, { a: "btB", i: id });
  assertEquals((await t.store.bottleCourt(5)).n, 1, "одна жалоба на письмо");
  await go(B, { a: "btW" });
  await say(B, "Письмо, которое Аня не увидит.");
  assertEquals([(await t.store.bottleInfo(A, t.now())).sea, (await t.store.bottleInfo(C, t.now())).sea], [0, 1]);
  const j = kbPayloads(court).find((x) => x.y === 1)!;
  await go(C, j);
  assertEquals((await t.store.bottleCourt(5)).n, 1, "чужим суд недоступен");
  await go(OWNER, j);
  assertMatch(last(t).message, /закрыты на 30 дней[\s\S]*Жалоб на письма нет/);
  assertEquals((await t.store.bottleInfo(C, t.now())).sea, 0, "письма наказанного не плавают");
  t.advance(2 * DAY);
  await go(B, { a: "btW" });
  await say(B, "Можно ли мне снова писать?");
  assertMatch(last(t).message, /пожаловались/);
  // норма чтения; отпущенное не возвращается; брошенное возвращается в море
  for (let i = 0; i < 5; i++) await t.db.query("insert into eltar.bottles (author, body, at) values ($1, $2, to_timestamp($3))", [A, `Письмо номер ${i} про погоду`, t.now() / 1000]);
  const seen = new Set<string>();
  for (let i = 0; i < BOTTLE.read; i++) { await go(C, { a: "btO" }); seen.add(last(t).message); await go(C, kbPayloads(last(t)).find((x) => x.a === "btN")!); }
  assertEquals(seen.size, BOTTLE.read);
  await go(C, { a: "btO" });
  assertMatch(snackOf(t), /Завтра прибьёт/);
  await go(OWNER, { a: "btO" });
  t.advance(4 * DAY);
  await go(B, { a: "btO" });
  assertEquals((await t.db.query("select count(*)::int n from eltar.bottles where reader = $1", [OWNER])).rows[0], { n: 0 });
  await t.db.close();
});

Deno.test("сад через бота: посадить, собрать, обменяться; второй раз не выйдет", async () => {
  const t = await makeBot({ start: T0 });
  await put(t, A, "Аня", { grd: { b: [], f: { rom: 2, tul: 1, sun: 1, ros: 1, bel: 1, hon: 1, sno: 1, amb: 1 }, s: { rom: 1 } } });
  await put(t, B, "Боря", { grd: { b: [], f: { moo: 1 }, s: { moo: 1 } } });
  const go = async (u: number, p: Record<string, unknown>) => { t.advance(3000); await t.press(u, p); fits(last(t)); return last(t).message as string; };
  t.advance(3000);
  await t.msg(A, "сад");
  assertMatch(last(t).message, /Ваш сад/);
  for (const f of ["rom", "tul", "sun"]) await go(A, { a: "fwP", f });
  t.advance(5 * H);
  assertMatch(await go(A, { a: "fw" }), /уже в цвету/);
  assertMatch(await go(A, { a: "fwH" }), /Собрано: 🌼🌷🌻/);
  assertMatch(await go(A, { a: "fwC" }), /Выберите первый/);
  assert(kbPayloads(last(t)).some((x) => x.a === "fwC" && x.o === 6), "видов больше шести: листаем");
  assertMatch(await go(A, { a: "fwC", x: "rom" }), /Первый: 🌼 Ромашка/);
  assertMatch(await go(A, { a: "fwC", x: "rom", y: "tul" }), /незнакомое|Растёт/);
  await go(A, { a: "fwE" });
  await go(A, { a: "fwG" });
  await go(A, { a: "fwG", g: "rom" });
  assertMatch(await go(A, { a: "fwG", g: "rom", w: "moo" }), /на доске/);
  assertEquals((await t.store.getPlayer(A))!.data.grd!.f.rom, 1);
  await assertRejects(() => t.store.swapPut(A, "tul", "sun", t.now()), Error, "SW_HAVE");
  assertMatch(await go(B, { a: "fwE" }), /Аня\n\s+даёт 🌼 Ромашка, хочет 🌺 Гостья/);
  const take = kbPayloads(last(t)).find((x) => x.a === "fwT")!;
  assertMatch(await go(B, take), /Обмен состоялся/);
  assert(said(t).some((x) => /Боря меняется с вами/.test(x.message)));
  await go(B, take);
  const [a, b] = [(await t.store.getPlayer(A))!.data.grd!, (await t.store.getPlayer(B))!.data.grd!];
  assertEquals([a.f.moo, a.s.moo, b.f.moo, b.f.rom, b.s.rom], [1, 1, 0, 1, 1]);
  // забрать назад
  await go(A, { a: "fwG", g: "sun", w: "daw" });
  assertMatch(await go(A, { a: "fwB" }), /Вернулся: 🌻/);
  await assertRejects(() => t.store.swapBack(A), Error, "SW_GONE");
  // без цветка чужое не взять
  await go(A, { a: "fwG", g: "sun", w: "daw" });
  await assertRejects(() => t.store.swapTake(B, A, "sun", "daw"), Error, "FL_NONE");
  assertEquals((await t.store.swapList(B, 4, 0)).list.length, 1, "неудача предложение не снимает");
  for (const a of ["fd", "sr", "tl"]) await go(A, { a });
  for (const x of FIND_PAGES) await go(A, { a: "fdV", k: x.k });
  t.advance(3000);
  await t.press(A, { a: "cat", c: "uy" });
  assert(last(t).keyboard.buttons.every((r: any) => rowFits(r)));
  await t.db.close();
});

Deno.test("общее дело: улики личные, у вора большинство, промах один, награда всем сыщикам", async () => {
  assertEquals([1, 2, 3, 4, 5, 6].map(needVotes), [2, 2, 2, 3, 3, 4]);
  for (let s = 1_000_000; s < 1_000_300; s++) {
    const z = casePuzzle(s);
    assertEquals(z.said!.length, 5);
    for (let i = 0; i < 5; i++) assert(clueText(z, i).length <= 90, clueText(z, i));
    assert(thieves.length);
  }
  const st: any = { g: {}, o: [2], v: {}, w: [], s: 1, t: 0 };
  for (let u = 1; u <= 9; u++) st.g[u] = dealClue(st, 5);
  assertEquals([0, 1, 2, 3, 4].map((i) => Object.values(st.g).filter((x) => x === i).length + (i === 2 ? 1 : 0)), [2, 2, 2, 2, 2]);

  const t = await makeBot({ start: Date.now() });
  await put(t, A, "Аня");
  const go = async (u: number, p: Record<string, unknown>) => { t.advance(3000); await t.press(u, p, CHAT, 60); };
  for (const u of [A, B, C]) { t.advance(3000); await t.msg(u, "привет", { peer_id: CHAT }); }
  t.advance(3000);
  await t.msg(A, "Эль, общее дело", { peer_id: CHAT });
  assertMatch(last(t).message, /Общее дело[\s\S]*Сыщиков: 0/);
  fits(last(t));
  const g = (await t.store.tblGet<any>(CHAT, "case"))!, z = casePuzzle(g.state.s), bad = z.opts.findIndex((_, i) => i !== z.ans);
  const v = (k: number) => ({ a: "cf", x: "kv", i: g.id, k });
  await go(A, v(z.ans));
  assertEquals(snackOf(t), "Сначала возьмите улику");
  for (const [i, u] of [A, B, C].entries()) { await go(u, { a: "cf", x: "kc", i: g.id }); assertEquals(snackOf(t), clueText(z, i)); }
  assert(!said(t).some((x) => x.message.includes(z.said![0])), "личную улику в беседу не пишем");
  await go(A, { a: "cf", x: "ko", i: g.id });
  assertMatch(snackOf(t), /Ещё \d+ мин/);
  t.advance(6 * 60_000);
  await go(A, { a: "cf", x: "ko", i: g.id });
  assert(last(t).message.includes(clueText(z, 3)));
  await go(A, v(bad));
  await go(B, v(bad));
  assertMatch(last(t).message, /Не виноват/);
  await go(A, v(z.ans));
  await go(C, v(z.ans));
  assertMatch(last(t).message, /Дело раскрыто![\s\S]*Аня\]: \+/);
  assertEquals(await t.store.tblGet(CHAT, "case"), null);
  // брошенное дело закрывает расписание
  t.advance(3000);
  await t.msg(A, "Эль, общее дело", { peer_id: CHAT });
  t.advance(4 * H);
  await t.bot.tick();
  assertEquals(await t.store.tblGet(CHAT, "case"), null);
  assert(said(t).some((x) => /время вышло/.test(x.message)), "объявление о мировом боссе могло прийти следом");
  await t.db.close();
});
