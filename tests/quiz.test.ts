// Без РПГ: тесты, «Насколько мы похожи», печенька и крокодил. Герой не нужен.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { CROC_WORDS, hasWord } from "../supabase/functions/eltar/croc.ts";
import { CHARMS, fortune, FORTUNES, MATCH, MATCH_SAY, pairSet, PAIRS, QUIZZES, quizResult } from "../supabase/functions/eltar/quiz.ts";
import { parseRef } from "../supabase/functions/eltar/sources.ts";
import { btn, rowFits } from "../supabase/functions/eltar/vk.ts";

const A = 961, B = 962, C = 963, CHAT = 2_000_000_061, DAY = 86_400_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const said = (t: T) => t.vk.calls.filter((c) => (c.method === "messages.send" || c.method === "messages.edit") && c.params.message).map((c) => c.params);
const last = (t: T) => said(t).at(-1)!;
const snack = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? "");
const fits = (v: any) => assert((v.keyboard?.buttons ?? []).every((r: any) => rowFits(r)), JSON.stringify(v.keyboard));

Deno.test("тесты: все итоги достижимы и никто не забирает больше трети, подписи влезают", () => {
  for (const q of QUIZZES) {
    const n = q.r.map(() => 0), all = 4 ** q.q.length;
    for (const x of q.q) for (const [l] of x.o) assert(rowFits([btn.cb(l, { a: "x" })]) && !/[–—]/.test(l), l);
    for (const x of q.r) assert(!/[–—]/.test(x.join()));
    for (let i = 0; i < all; i++) n[quizResult(q, i.toString(4).padStart(q.q.length, "0"))]++;
    assert(Math.min(...n) / all > 0.06 && Math.max(...n) / all < 0.33, `${q.id}: ${n.map((x) => Math.round(x / all * 100))}`);
  }
  assertEquals([PAIRS.length, MATCH_SAY.length, pairSet(2).length], [MATCH * 3, MATCH + 1, MATCH]);
  assertEquals(parseRef("r12-mt_ab12cd"), { num: 12, src: "para", match: "ab12cd" });
  assertEquals(parseRef("test_who"), { src: "testy", quiz: "who" });
  assertEquals(parseRef("r1-indi"), { num: 1, src: "indi" });
});

Deno.test("печенька: два месяца без повторов, у каждого своя", () => {
  assertEquals(new Set(FORTUNES).size, FORTUNES.length);
  assert(FORTUNES.length >= 60 && CHARMS.length >= 15 && !/[–—]/.test(FORTUNES.join()));
  const d = Math.ceil(20810 / FORTUNES.length) * FORTUNES.length;
  assertEquals(new Set(FORTUNES.map((_, i) => fortune(5, d + i).t)).size, FORTUNES.length);
  assert(new Set(Array.from({ length: 50 }, (_, u) => fortune(u + 1, d).t)).size > 20);
});

Deno.test("без героя: тест по ссылке, проверка пары, печенька; приглашение засчитано", async () => {
  const t = await makeBot({ start: Date.UTC(2026, 11, 24, 9) });
  const go = async (u: number, p: Record<string, unknown>) => { t.advance(3000); await t.press(u, p); fits(last(t)); return last(t).message as string; };
  t.advance(3000);
  await t.msg(A, "тесты");
  assertMatch(last(t).message, /🔮 Тесты[\s\S]*Насколько мы похожи/);
  fits(last(t));
  assert(kbPayloads(last(t)).some((x) => x.a === "start"), "дверь в игру");
  for (let i = 0; i < 6; i++) await go(A, kbPayloads(last(t)).filter((x) => x.a === "qzQ")[0] ?? {});
  t.advance(3000);
  await t.msg(A, "Начать", { ref: "test_pet" });
  assertMatch(last(t).message, /Какой зверь[\s\S]*Вопрос 1 из 6/);
  for (let i = 0; i < 6; i++) await go(A, kbPayloads(last(t))[0]);
  assertMatch(last(t).message, /А ты\? https:\/\/vk\.me\/club\d+\?ref=test_pet/);
  // пара
  await go(A, { a: "mtQ", k: "", s: "" });
  for (let i = 0; i < MATCH; i++) await go(A, kbPayloads(last(t))[0]);
  const code = last(t).message.match(/ref=mt_([a-z0-9]+)/)![1];
  t.advance(3000);
  await t.msg(A, "Начать", { ref: `mt_${code}` });
  assertMatch(last(t).message, /ответы записаны/, "на свои вопросы второй раз не отвечаем");
  t.advance(3000);
  await t.msg(B, "Начать", { ref: `mt_${code}` });
  assertMatch(last(t).message, /Вас зовёт[\s\S]*Вопрос 1 из 7/);
  for (let i = 0; i < MATCH; i++) await go(B, kbPayloads(last(t)).filter((x) => x.a === "mtQ")[i < 5 ? 0 : 1]);
  const both = said(t).filter((x) => /сходство 71%/.test(x.message));
  assertEquals(both.length, 2, "видят оба");
  const n = said(t).length;
  t.advance(3000);
  await t.msg(B, "Начать", { ref: `mt_${code}` });
  assertMatch(last(t).message, /сходство 71%/);
  assertEquals(said(t).length, n + 1, "второго письма автору нет");
  assertMatch(await go(B, { a: "mtQ", k: "нет", s: "" }).catch(() => snack(t)), /./);
  // печенька
  t.advance(3000);
  await t.msg(B, "предсказание");
  const f = last(t).message;
  assertMatch(f, /Счастливая вещь дня/);
  assertNotMatch(f, /🪙/);
  assertEquals(await t.store.getPlayer(A), null);
  // герой получает монетку раз в день, ссылка несёт его номер
  t.advance(3000);
  await t.press(A, { a: "cls", c: "mage" });
  await t.press(A, { a: "nmK" });
  const gold = (await t.store.getPlayer(A))!.gold;
  assertMatch(await go(A, { a: "luk" }), /Внутри нашлось/);
  assertNotMatch(await go(A, { a: "luk" }), /Внутри нашлось/);
  assert((await t.store.getPlayer(A))!.gold > gold);
  await go(A, { a: "qzQ", t: "who", s: "000000" });
  assertMatch(last(t).message, /ref=r1-test_who/);
  t.advance(3000);
  await t.msg(C, "Начать", { ref: "r1-test_who" });
  assertEquals((await t.store.refGet(C))?.inviter, A, "пришедший по тесту - приглашённый");
  await t.db.close();
});

Deno.test("крокодил: слово видит ведущий, угадавший ведёт, проговорился - слово новое", async () => {
  assertEquals(new Set(CROC_WORDS).size, CROC_WORDS.length);
  assert(hasWord("Это же ЁЖИК!", "ёжик") && hasWord("ежик", "ёжик") && !hasWord("котёл", "кот"));
  const t = await makeBot({ start: Date.now() });
  const chat = async (u: number, x: string) => { t.advance(3000); await t.msg(u, x, { peer_id: CHAT }); };
  const st = async () => (await t.store.tblGet<any>(CHAT, "croc"))!;
  const go = async (u: number, x: string) => { t.advance(3000); await t.press(u, { a: "cf", x, i: (await st()).id }, CHAT, 70); };
  await chat(A, "Эль, крокодил");
  assertMatch(last(t).message, /🐊 Крокодил[\s\S]*Объясняет/);
  fits(last(t));
  const w = (await st()).state.w;
  await go(A, "cw");
  assertEquals(snack(t), `Ваше слово: ${w}`);
  await go(B, "cw");
  assertEquals(snack(t), "Слово видит только ведущий");
  assert(!said(t).some((x) => x.message.includes(w)));
  await go(B, "cl");
  assertMatch(snack(t), /ещё объясняет/);
  const n = said(t).length;
  await chat(B, "это что-то большое?");
  assertEquals(said(t).length, n, "мимо - молчим");
  await chat(B, `может, ${w}?`);
  assertMatch(last(t).message, new RegExp(`угадывает: «${w}»[\\s\\S]*Счёт`));
  let s = (await st()).state;
  assertEquals([s.l, s.s[B]], [B, 1]);
  const w2 = s.w;
  assert(!last(t).message.includes(w2));
  await chat(B, `ну ${w2} же`);
  assertMatch(last(t).message, /проговорился/);
  s = (await st()).state;
  assertEquals([s.l, s.s[B]], [B, 1]);
  await go(B, "cn");
  assert((await st()).state.w !== s.w);
  t.advance(4 * 60_000);
  await go(C, "cl");
  assertEquals([(await st()).state.l, snack(t)], [C, `Ваше слово: ${(await st()).state.w}`]);
  await go(A, "ce");
  assertMatch(snack(t), /Закончить могут/);
  await go(C, "ce");
  assertMatch(last(t).message, /Крокодил окончен[\s\S]*🥇/);
  assert(!(await t.bot.chat.extra.ext(CHAT)).cr);
  await chat(A, "Эль, крокодил");
  t.advance(21 * 60_000);
  await t.bot.tick();
  assertEquals(await t.store.tblGet(CHAT, "croc"), null);
  await chat(A, "Эль, предсказание");
  assert(said(t).some((x) => /Счастливая вещь дня/.test(x.message)), "печенька в беседе без героя");
  await t.db.close();
});
