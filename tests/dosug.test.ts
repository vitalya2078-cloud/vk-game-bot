// «Досуг» в личке: всё работает без героя.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { DOSUG_WORDS, marks, QUIZ_ART, shuffled, slide, warmNow, wordOf } from "../supabase/functions/eltar/dosug.ts";
import { BABIES, BIG, HOMES, SIGNS, TALES_NIGHT } from "../supabase/functions/eltar/dosugtext.ts";
import { LK, seaField, seaShot, tttWin } from "../supabase/functions/eltar/duels.ts";
import { FILMS, FIVE, KNOW } from "../supabase/functions/eltar/know.ts";
import { QUIZZES } from "../supabase/functions/eltar/quiz.ts";
import { seedRng } from "../supabase/functions/eltar/riddles.ts";
import { parseRef } from "../supabase/functions/eltar/sources.ts";
import { btn, rowFits } from "../supabase/functions/eltar/vk.ts";
import { WORDS } from "../supabase/functions/eltar/words.ts";

const A = 981, B = 982, C = 983, HOUR = 3_600_000, DAY = 24 * HOUR;
type T = Awaited<ReturnType<typeof makeBot>>;
const said = (t: T) => t.vk.calls.filter((c) => (c.method === "messages.send" || c.method === "messages.edit") && c.params.message).map((c) => c.params);
const last = (t: T) => said(t).at(-1)!;
const snack = (t: T) => String(t.vk.last("messages.sendMessageEventAnswer").event_data?.text ?? "");
const kit = (t: T) => {
  const ok = () => {
    const k = last(t).keyboard, r = (typeof k === "string" ? JSON.parse(k) : k)?.buttons ?? [];
    assert(r.length <= 6 && r.flat().length <= 10 && r.every((x: any) => rowFits(x)), JSON.stringify(r));
    assert(!/undefined|NaN|\[object|[–—]/.test(last(t).message), last(t).message);
    return last(t).message as string;
  };
  return {
    say: async (u: number, x: string, extra = {}) => { t.advance(3000); await t.msg(u, x, extra); return ok(); },
    go: async (u: number, x: string, e: Record<string, unknown> = {}) => { t.advance(3000); await t.press(u, { a: "zx", x, ...e }); return ok(); },
  };
};

Deno.test("досуг: тексты целы", () => {
  const five = new Set(WORDS.split(" "));
  assert(FIVE.length > 200 && FIVE.every((w) => w.length === 5 && five.has(w)));
  assertEquals(new Set(FIVE).size, FIVE.length);
  for (const k of KNOW) {
    assert(k.a.length === 4 && new Set(k.a).size === 4, k.q);
    for (const a of k.a) assert(rowFits([btn.cb(a, { a: "x" })]), a);
  }
  assertEquals(new Set(KNOW.map((k) => k.q)).size, KNOW.length);
  assert(FILMS.every((f) => f.e && f.a[0].length > 2));
  for (const c of BIG) assert(c.who.length === 5 && c.clues.length === 6 && c.who[c.ans], c.n);
  assert(HOMES.length === 10 && SIGNS.length === 12 && TALES_NIGHT.length >= 12 && Object.keys(BABIES).length === 6);
  for (const q of QUIZZES) assertEquals(QUIZ_ART[q.id].length, q.r.length);
  assertEquals(parseRef("r3-pg_abc23"), { num: 3, src: "igra", game: "abc23" });
  assertEquals(parseRef("slovo"), { src: "slovo" });
});

Deno.test("слово дня: подсказки честные, круг без повторов", () => {
  assertEquals(marks("весна", "весна"), [2, 2, 2, 2, 2]);
  assertEquals(marks("банан", "набат"), [1, 2, 1, 2, 0]);
  assertEquals(marks("школа", "аллея"), [1, 1, 0, 0, 0]);
  const d = Math.ceil(20811 / FIVE.length) * FIVE.length;
  assertEquals(new Set(Array.from({ length: FIVE.length }, (_, i) => wordOf(d + i))).size, FIVE.length);
});

Deno.test("пятнашки решаемы, корабли не касаются, потопленный открывает соседей", () => {
  const inv = (s: string) => { const a = [...s].filter((c) => c !== "0"); let n = 0; a.forEach((x, i) => a.slice(i).forEach((y) => { if (y < x) n++; })); return n; };
  for (let i = 0; i < 200; i++) {
    const s = shuffled(seedRng(i));
    assert(s !== "123456780" && inv(s) % 2 === 0, s);
    const f = seaField(seedRng(i));
    assertEquals([..."012"].map((c) => [...f].filter((x) => x === c).length), LK.ships);
  }
  assertEquals(slide("123456780", 0), null);
  assertEquals(slide("123456780", 7), "123456708");
  assertEquals(slide("123450786", 6), null, "через край не прыгаем");
  const x = seaShot("2........................", ".".repeat(25), 0);
  assertEquals([x.sunk, x.h.slice(0, 7)], [true, "xo...oo"]);
  assert(tttWin("x...x...x", "x") && !tttWin("xx.......", "x"));
  assertEquals([warmNow({ t: 0 }, 5 * HOUR), warmNow({ t: 0 }, 99 * HOUR)], [1, 3]);
});

Deno.test("без героя: слово дня, дневник, привычки, письмо, гороскоп, сказка", async () => {
  const t = await makeBot({ start: Date.UTC(2026, 11, 23, 9) }), { say, go } = kit(t), day = Math.floor((Date.UTC(2026, 11, 23, 9) + 3 * HOUR) / DAY), w = wordOf(day);
  assertMatch(await say(A, "досуг"), /🎈 Забавы[\s\S]*Итоги года/);
  assert(kbPayloads(last(t)).some((x) => x.a === "start"));
  for (const k of Object.keys(DOSUG_WORDS)) { await say(C, k); assertNotMatch(last(t).message, /не понял|устарела/i, k); if (/отмен|Выйти/.test(JSON.stringify(last(t).keyboard))) await go(C, "stop"); }
  await go(C, "stop");
  // слово
  await say(A, "слово дня");
  assertMatch(await say(A, "ъъъъъ"), /нет в моём словаре/);
  const wrong = FIVE.find((x) => x !== w)!;
  assertMatch(await say(A, wrong.toUpperCase()), /Осталось попыток: 5/);
  assertMatch(await say(A, wrong), /уже было/);
  const win = await say(A, w);
  assertMatch(win, /Угадано с 2-й попытки[\s\S]*ref=slovo/);
  assert(!win.split("Друзьям")[1].toUpperCase().includes(w.toUpperCase()), "в пересылке ответа нет");
  assertNotMatch(await say(A, wrong), /Слово дня/, "после победы слова снова команды");
  await say(B, "слово дня");
  for (const x of FIVE.filter((x) => x !== w).slice(0, 6)) await say(B, x);
  assertMatch(last(t).message, new RegExp(`Это было слово «${w}»`));
  // дневник
  await go(A, "diM", { i: 4 });
  assertMatch(await say(A, "спасибо"), /Записал[\s\S]*😄[\s\S]*спасибо/, "запись, а не команда");
  await go(A, "diM", { i: 1 });
  assertMatch(await say(A, "привычки"), /✅ Привычки/, "название раздела - команда");
  assertMatch(await go(A, "diX"), /нельзя/);
  assertMatch(await go(A, "diX", { n: 1 }), /пуст/);
  // привычки
  await go(A, "hbN");
  assertMatch(await say(A, "Пить воду"), /Добавлено: Пить воду/);
  assertMatch(await go(A, "hbT", { i: 1 }), /✅ Пить воду/);
  for (let i = 0; i < 2; i++) { t.advance(DAY); await go(A, "hbT", { i: 1 }); }
  assertMatch(last(t).message, /подросло[\s\S]*Росток[\s\S]*подряд: 3/);
  await go(A, "hbT", { i: 1 });
  assertMatch(last(t).message, /всего: 2/);
  await go(A, "hbX", { i: 1 });
  // письмо себе
  await go(A, "lsN", { i: 0 });
  assertMatch(await say(A, "Привет, это я. Как ты?"), /Запечатано[\s\S]*В пути: 1/);
  t.advance(6 * DAY);
  await t.bot.tick();
  assert(!said(t).some((x) => /Письмо от вас самих/.test(x.message)));
  t.advance(2 * DAY);
  await t.bot.tick();
  await t.bot.tick();
  assertEquals(said(t).filter((x) => /Письмо от вас самих[\s\S]*Как ты\?/.test(x.message)).length, 1, "один раз");
  // гороскоп
  await go(A, "hs");
  assertMatch(await say(A, "31.02"), /Не понял дату/);
  assertMatch(await say(A, "12.05"), /Цветущая Ветвь[\s\S]*ref=zvezdy/);
  // сказка в девять вечера
  await go(A, "tlS", { n: 1 });
  const n = () => said(t).filter((x) => x.peer_ids === String(A) || Number(x.peer_id) === A || String(x.user_id) === String(A)).filter((x) => /Спокойной ночи/.test(x.message)).length;
  const was = n(), now = new Date(t.now() + 3 * HOUR), to21 = ((21 - now.getUTCHours() + 24) % 24) * HOUR;
  t.advance(to21);
  await t.bot.tick();
  await t.bot.tick();
  assertEquals(n(), was + 1);
  await go(A, "tlS", { n: 0 });
  t.advance(DAY);
  const m = n();
  await t.bot.tick();
  assertEquals(n(), m);
  assertEquals(await t.store.getPlayer(A), null);
  await t.db.close();
});

Deno.test("деревушка, малыш, пятнашки, дело недели, итоги года", async () => {
  const t = await makeBot({ start: Date.UTC(2026, 11, 21, 9) }), { say, go } = kit(t); // понедельник
  await go(A, "vl");
  assertMatch(await go(A, "vlG"), /Собрано тепла: 9/);
  assertMatch(await go(A, "vlB", { i: 1, n: 1 }), /Новый житель: Пекарь Аглая/);
  await t.press(A, { a: "zx", x: "vlB", i: 2, n: 1 });
  assertMatch(snack(t), /Не хватает тепла/);
  for (let i = 0; i < 500 && !/Всё построено/.test(last(t).message); i++) {
    t.advance(12 * HOUR);
    await go(A, "vlG");
    for (const x of kbPayloads(last(t)).filter((x) => x.x === "vlB")) await t.press(A, x);
    await go(A, "vl");
  }
  assertMatch(last(t).message, /Жителей: 10 из 10[\s\S]*Всё построено/);
  await go(A, "vlV");
  // малыш
  await go(B, "bb");
  await go(B, "bbN", { s: "fr" });
  assertMatch(await say(B, "Квакша"), /Квакша! Кажется, имя нравится/);
  assertMatch(await go(B, "bbF"), /Дружба: 1/);
  await t.press(B, { a: "zx", x: "bbF" });
  assertMatch(snack(t), /Ещё не голоден/);
  for (let i = 0; i < 7; i++) { t.advance(7 * HOUR); await go(B, "bbP"); }
  assertMatch(last(t).message, /Новый наряд: 🎀 бантик/);
  assertMatch(await go(B, "bbW"), /Носит: 🎀/);
  // пятнашки
  await go(A, "pz", { s: "123456708", i: 8, n: 4 });
  assertMatch(last(t).message, /Собрано! Ходов: 5[\s\S]*рекорд/);
  // дело недели: переходим к началу новой недели
  const wd = (new Date(t.now() + 3 * HOUR).getUTCDay() + 6) % 7;
  t.advance((7 - wd) * DAY);
  const one = await go(A, "bc");
  assert(/^1\. /m.test(one) && !/^2\. /m.test(one), "в понедельник одна улика");
  const c = BIG.find((c) => one.includes(c.intro))!, press = kbPayloads(last(t)).filter((x) => x.x === "bcA");
  assertEquals(press.length, 5);
  t.advance(DAY);
  assertMatch(await go(A, "bc"), /^2\. /m);
  assertMatch(await go(A, "bcA", press[c.ans]), /Дело раскрыто[\s\S]*Раскрыто дел: 1/);
  assertMatch(await go(A, "bcA", press[(c.ans + 1) % 5]), /менять нельзя/);
  assertMatch(await go(B, "bcA", press[(c.ans + 1) % 5]), /не тот человек/);
  t.advance(5 * DAY);
  assertMatch(await go(C, "bc"), /Ответ: /);
  await t.db.close();
});

Deno.test("игры по ссылке: крестики, море, знания; чужой не влезет, Летописец играет сам", async () => {
  const t = await makeBot({ start: Date.UTC(2026, 11, 23, 9) }), { say, go } = kit(t);
  const make = async (k: string) => { await go(A, "gn", { k }); return kbPayloads(last(t)); };
  await make("ttt");
  let code = last(t).message.match(/pg_([a-z0-9]+)/)![1];
  await go(B, "gv", { c: code }).catch(() => 0);
  assertMatch(snack(t), /не ваша партия/);
  await t.press(A, { a: "zx", x: "gm1", c: code, i: 0 });
  assertMatch(snack(t), /ещё не пришёл/);
  await say(B, "Начать", { ref: `pg_${code}` });
  assert(said(t).some((x) => /принимает вызов/.test(x.message)));
  assertMatch(await say(C, "Начать", { ref: `pg_${code}` }), /уже двое/);
  for (const [u, i] of [[A, 0], [B, 3], [A, 1], [B, 4], [A, 2]]) await go(u, "gm1", { c: code, i });
  assertMatch(last(t).message, /Победа за вами/);
  assert(said(t).some((x) => /Победа за соперником/.test(x.message)));
  await t.press(B, { a: "zx", x: "gm1", c: code, i: 8 });
  assertMatch(snack(t), /окончена/);
  // море с другом: промах передаёт ход
  await make("sea");
  code = last(t).message.match(/pg_([a-z0-9]+)/)![1];
  await say(B, "Начать", { ref: `pg_${code}` });
  let g = (await t.store.linkGet(code))!;
  assertMatch(await go(A, "gv", { c: code, y: 2 }), /Ряд В/);
  const miss = g.state.f![1].indexOf("."), hit = g.state.f![1].indexOf("0");
  assertMatch(await go(A, "gm1", { c: code, i: hit }), /Стреляйте ещё/);
  await go(A, "gm1", { c: code, i: miss });
  assertEquals((await t.store.linkGet(code))!.state.t, 1);
  assert(!JSON.stringify(said(t).at(-2)).includes("undefined"));
  // против Летописца до конца
  for (const k of ["sea", "ttt"]) {
    await go(A, "gn", { k, z: 1 });
    const c = kbPayloads(last(t)).find((x) => x.c)!.c as string;
    for (let n = 0; n < 40; n++) {
      g = (await t.store.linkGet(c))!;
      if (g.done) break;
      const cell = k === "ttt" ? g.state.bd!.indexOf(".") : g.state.h![0].indexOf(".");
      await go(A, "gm1", { c, i: cell });
    }
    assert((await t.store.linkGet(c))!.done, k);
    assertMatch(last(t).message, /Победа|Ничья/);
  }
  // знания
  await make("quiz");
  for (let i = 0; i < LK.questions; i++) await go(A, "gq", { ...kbPayloads(last(t)).find((x) => x.j === 0) });
  assertMatch(last(t).message, /Ваш результат: 7 из 7/);
  code = last(t).message.match(/pg_([a-z0-9]+)/)![1];
  await say(B, "Начать", { ref: `pg_${code}` });
  for (let i = 0; i < LK.questions; i++) await go(B, "gq", { ...kbPayloads(last(t)).find((x) => x.j === (i < 3 ? 0 : 1)) });
  assertMatch(last(t).message, /Вы: 3[\s\S]*: 7[\s\S]*Реванш/);
  assert(said(t).some((x) => /Вы: 7[\s\S]*Победа за вами/.test(x.message)));
  await t.db.close();
});

Deno.test("герою: монеты за слово, итоги года с картинкой, ввод не мешает командам", async () => {
  const t = await makeBot({ start: Date.UTC(2026, 11, 23, 9) }), { say, go } = kit(t);
  await t.press(A, { a: "start" });
  await t.press(A, { a: "cls", c: "mage" });
  await t.press(A, { a: "nmK" });
  const w = wordOf(Math.floor((t.now() + 3 * HOUR) / DAY)), gold = (await t.store.getPlayer(A))!.gold;
  await say(A, "слово дня");
  assertNotMatch(await say(A, "найти"), /Слово дня №/, "название раздела - команда");
  assertMatch(await say(A, w === "сумка" ? "герой" : "сумка"), /Осталось попыток: 5/, "но слово из игры - попытка");
  assertMatch(await say(A, w), /Герою: \+/);
  assert((await t.store.getPlayer(A))!.gold > gold);
  assertMatch(await go(A, "yr"), /2026 год в Эльтаре[\s\S]*ref=r1-itogi/);
  await go(A, "yrP");
  assert(last(t).attachment, "картинка приложена");
  await go(A, "qzP", { t: "pet", i: 1 });
  assertMatch(last(t).message, /Ворон[\s\S]*test_pet/);
  t.advance(40 * DAY);
  assertMatch(await go(A, "yr"), /открываются 15 декабря/);
  await t.db.close();
});

Deno.test("ввод в досуге отменяется словом и не съедает следующие команды", async () => {
  const t = await makeBot(), U = 7707;
  await t.press(U, { a: "cls", c: "mage" });
  await t.msg(U, "Мерлин");
  const say = async (c: string) => { t.advance(5000); t.vk.reset(); await t.msg(U, c); return t.vk.sent().join("\n"); };
  for (const [open, stop] of [["гороскоп", "отмена"], ["письмо себе", "стоп"], ["слово дня", "отмена"], ["гороскоп", "сумка"], ["гороскоп", ""]]) {
    await say(open);
    if (stop) assert(!/Вот что нашлось|Не понял/.test(await say(stop)), `${open}: ${stop}`);
    assertMatch(await say("промокод НЕТТАКОГО"), /промокод/i, `${open}, ${stop}`);
    if (stop === "сумка") assert(!/Не понял дату/.test(await say("ник Вася")));
  }
  // имя малыша: отмена и команда вместо имени
  const kid = async () => { await say("малыш"); await t.press(U, kbPayloads(t.vk.last()).find((p) => p.x === "bbN")!); };
  await kid();
  assert(!/Вот что нашлось/.test(await say("отмена")));
  assertMatch(await say("промокод НЕТТАКОГО"), /промокод/i);
  // а дату бот по-прежнему ждёт и поправляет
  await say("гороскоп");
  assertMatch(await say("двенадцатое"), /Не понял дату/);
  assert(!/Не понял/.test(await say("12.05")));
  await t.db.close();
});
