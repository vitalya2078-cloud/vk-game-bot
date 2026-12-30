// Шаблоны настроек: просмотр, части, права, что не перенеслось, отмена, код для другого админа.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { OPTS } from "../supabase/functions/eltar/options.ts";
import { EXT, ITEMS, patch, snap } from "../supabase/functions/eltar/template.ts";
import { makeBot } from "./harness.ts";

const A = 1, B = 2, X = 2_000_000_071, Y = 2_000_000_072;
const setup = async () => {
  const t = await makeBot({ named: true });
  t.vk.chatAdmins = [A];
  const run = async (f: () => Promise<unknown>) => {
    t.vk.reset(); t.advance(5_000);
    await f();
    const l = t.vk.calls.filter((c) => /^messages\.(send|edit|sendMessageEventAnswer)$/.test(c.method));
    return l.map((c) => `${c.params.message ?? ""}\n${typeof c.params.keyboard === "string" ? c.params.keyboard : JSON.stringify(c.params.keyboard ?? "")}\n${typeof c.params.event_data === "string" ? c.params.event_data : JSON.stringify(c.params.event_data ?? "")}`).join("\n");
  };
  const say = (u: number, w: string, peer = X) => run(() => t.msg(u, w, { peer_id: peer }));
  const press = (u: number, p: Record<string, unknown>) => run(() => t.press(u, p as any, u));
  for (const p of [X, Y]) for (const u of [A, B]) await say(u, "привет", p);
  return { t, say, press };
};

Deno.test("шаблон: сохранить, посмотреть, поставить, вернуть; правила свои, заполненное не предлагаем", async () => {
  const { t, say, press } = await setup();
  await t.store.chatSet(X, "antimat", "on");
  await t.store.chatSet(X, "rules", "Правила первой");
  await t.store.chatSet(X, "welcome", "Привет, {имя}!");
  await t.store.chatSet(X, "warn_limit", "5");
  await t.bot.chat.extra.setExt(X, { dw: false, aq: { n: 2, k: 1, at: "2020-01-01T00:00:00Z" }, words: [{ w: "спам" }], ro: { c1: { b: "🎧", n: "Диджей" } }, roles: { c1: ["call"] }, linked: [A], pg: 5 });
  await t.store.note(X, "set", "устав", "Не шуметь", A);
  assertMatch(await say(A, "+шаблон Строгий"), /Шаблон «Строгий» сохранён/);
  assertMatch(await say(B, "+шаблон Чужой"), /ранг|админ/i);

  await t.bot.chat.extra.setExt(Y, { ro: { c9: { b: "🎭", n: "Своя" } }, bt: "Пока!" });
  const pre = await say(A, "Эль, шаблон строгий", Y);
  for (const r of [/Мат: можно → удаляю/, /Запретные слова: 0 → 1/, /Свои роли: 1 → 2/, /Приветствие: обычное → своё/, /Прощание: своё → обычное/, /Заметки: добавлю 1/, /Не изменятся: правила/]) assertMatch(pre, r);
  assertEquals((await t.store.chat(Y)).antimat, false, "просмотр ничего не меняет");
  const id = pre.match(/"s\\?":\\?"(t\d+)/)![1];

  // снимаем раздел «Тексты» кнопкой: своё прощание остаётся
  const btns = (x: string) => [...x.matchAll(/\{"action":(\{.*?\}),"color":"\w+"\}/g)].map((y) => JSON.parse(y[1])).map((y) => ({ l: String(y.label), p: JSON.parse(y.payload) }));
  const by = (x: string, l: string) => btns(x).find((y) => y.l.includes(l))!.p;
  const less = await press(A, by(pre, "Тексты"));
  assert(!/Прощание: своё/.test(less));
  assertMatch(less, /Не ставлю: встреча, прощание, заметки/);
  // а теперь точечно: мат не берём, потом возвращаем
  const one = await press(A, by(less, "Точечно")), noMat = await press(A, by(one, "Мат"));
  assertMatch(noMat, /⬜ 🤬 Мат: можно → удаляю/);
  assertMatch(await press(A, by(noMat, "К итогу")), /Не ставлю: мат/);
  const back = await press(A, by(noMat, "Мат")), x = by(back, "К итогу").x;
  const some = by(await press(A, by(noMat, "К итогу")), "Применить").x;
  assertMatch(await press(B, { a: "tpl", k: "a", s: id, x, c: Y }), /ранг|админ/i);
  const done = await press(A, { a: "tpl", k: "a", s: id, x, c: Y });
  assertMatch(done, /Оставлено как было: встреча, прощание, заметки/);
  assertMatch(done, /поставлен/);
  assertMatch(done, /📜 Правила: не заданы/);
  assertMatch(done, /👋 Приветствие: обычное/);
  assert(!/🚪 Прощание/.test(done), "прощание в беседе есть, не предлагаем");
  assertMatch(done, /in:rules/);
  let c = await t.store.chat(Y);
  assertEquals([c.antimat, c.warn_limit, c.rules ?? null, c.ext?.bt, c.ext?.dw, c.ext?.linked, c.ext?.pg], [true, 5, null, "Пока!", false, undefined, undefined]);
  assertEquals(Object.values(c.ext!.ro!).map((r) => r.n).sort(), ["Диджей", "Своя"]);
  assert(Date.parse(c.ext!.aq!.at) > Date.parse("2021-01-01"), "отсчёт анкеты с нуля");

  const n = Number(done.match(/\\?"n\\?":(\d+)/)![1]);
  assertMatch(await press(A, { a: "tpl", k: "u", n, c: Y }), /снова такие/);
  c = await t.store.chat(Y);
  assertEquals([c.antimat, c.warn_limit, c.ext?.dw, c.ext?.aq, Object.keys(c.ext!.ro!)], [false, 3, undefined, undefined, ["c9"]]);
  assertMatch(await press(A, { a: "tpl", k: "u", n, c: Y }), /уже нельзя/);

  await press(A, { a: "tpl", k: "a", s: id, x: some, c: Y });
  assertEquals([(await t.store.chat(Y)).antimat, (await t.store.chat(Y)).warn_limit], [false, 5], "снятое не трогаем, остальное ставим");
  assertMatch(await press(A, { a: "tpl", k: "a", s: id, g: "d", c: Y }), /уже не работает/);
  assertMatch(await press(A, { a: "tpl", k: "p", s: id, x: "0", h: "zz", c: Y }), /уже не работает/);

  // правила уже есть: не предлагаем
  await t.store.chatSet(Y, "rules", "Свои");
  const all = await press(A, { a: "tpl", k: "a", s: id, c: Y });
  assert(!/📜 Правила: не/.test(all));
  assertMatch(all, /Заметок добавлено: 1/);
  assertEquals((await t.store.chat(Y)).rules, "Свои");
  assertMatch(await say(A, "Эль, шаблон Строгий", Y), /менять нечего/);
  await t.db.close();
});

Deno.test("шаблон: код для другого админа без заметок, чужим не управляют; пять штук; удаление", async () => {
  const { t, say, press } = await setup();
  await t.store.chatSet(X, "antimat", "on");
  await t.store.note(X, "set", "устав", "Секрет", A);
  const id = (await say(A, "+шаблон Раз")).match(/"s\\?":\\?"(t\d+)/)![1];
  const code = (await press(A, { a: "tpl", k: "s", s: id, c: X })).match(/шаблон ([2-9A-Z]{8})»/)![1];
  t.vk.chatAdmins = [B];
  await t.store.chatSetAdmins(Y, [B], true);
  const v = await say(B, `Эль, шаблон ${code.toLowerCase()}`, Y);
  assertMatch(v, /Мат: можно → удаляю/);
  assert(!/Заметки/.test(v));
  assertMatch(await press(B, { a: "tpl", k: "p", s: id, c: Y }), /Такого шаблона уже нет/);
  assertMatch(await press(B, { a: "tpl", k: "D", s: id, c: Y }), /Такого шаблона уже нет/);
  assertMatch(await press(B, { a: "tpl", k: "a", s: `c${code}`, c: Y }), /поставлен/);
  t.vk.chatAdmins = [A];
  await t.store.chatSetAdmins(X, [A], true);
  for (const n of ["Два", "Три", "Четыре", "Пять"]) assertMatch(await say(A, `+шаблон ${n}`), /сохранён/);
  assertMatch(await say(A, "+шаблон Шесть"), /до 5/);
  assertMatch(await say(A, "+шаблон раз"), /обновлён/);
  assertMatch(await say(A, "мои шаблоны"), /Четыре/);
  assertMatch(await say(A, "-шаблон Два"), /Удалить шаблон «Два»/);
  assertMatch(await press(A, { a: "tpl", k: "D", s: id, c: X }), /удалён/);
  t.vk.chatAdmins = [B];
  assertMatch(await say(B, `Эль, шаблон ${code}`, Y), /уже нет/);
  await t.db.close();
});

Deno.test("шаблон: доступ не выше своего ранга, чужие права роли отсекаются", () => {
  const base = { peer_id: X, welcome: null, rules: null, antilink: false, warn_limit: 3, admins: [], admins_fresh: true, bot_admin: true, access: {}, ext: {} } as any;
  const v = snap({ ...base, access: { kick: 5, мусор: 1 }, ext: { ro: { c1: { b: "🎧", n: "Диджей" } }, roles: { c1: ["call", "ranks"] } } }, { notes: [], trig: [], jobs: 0 });
  const p = patch(v, { ...base, ext: { ro: { c7: { b: "🎭", n: "диджей" } } } }, (id) => ["acc", "ro"].includes(id), 4, (k) => k !== "ranks", 0);
  assertEquals(p.cols.access, { kick: 4 });
  assertEquals([Object.keys(p.ext.ro), p.ext.roles], [["c7"], { c7: ["call"] }]);
  assertEquals([EXT.linked, EXT.pg, EXT.own], [0, 0, 0]);
});

Deno.test("шаблон: каждая настройка есть в списке ровно раз, страницы пульта ничего не меняют мимо неё", async () => {
  const cols = ["antilink", "antimat", "antiflood", "captcha", "antibots", "leave_kick", "warn_limit", "welcome", "access"];
  const roots = ITEMS.flatMap((x) => [...new Set(x.k.map((k) => k.split(".")[0]))].map((k) => [k, x.p] as const));
  for (const [k, p] of Object.entries(EXT)) {
    const l = roots.filter(([r]) => r === k);
    assertEquals(l.map(([, y]) => y), p ? Array(k === "act" ? 3 : 1).fill(p) : [], k);
  }
  for (const k of cols) assertEquals(roots.filter(([r]) => r === k).length, 1, k);
  const inItems = ITEMS.flatMap((x) => x.o ?? []);
  assertEquals(Object.keys(OPTS).filter((o) => !inItems.includes(o)).sort(), ["rating", "show"], "рейтинг и витрину решает сама беседа");
  const t = await makeBot();
  const all = async () => { const c = await t.store.chat(X); return { ...Object.fromEntries(cols.map((k) => [k, (c as any)[k]])), ...c.ext } as Record<string, unknown>; };
  for (const x of ITEMS) for (const o of x.o ?? []) for (const [v] of OPTS[o].v) {
    const a = await all();
    await OPTS[o].set({ peer: X, u: A, c: await t.store.chat(X), chat: t.bot.chat, store: t.store, say: () => Promise.resolve() } as any, v);
    const b = await all(), keys = new Set(x.k.map((k) => k.split(".")[0]));
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k]) !== JSON.stringify(b[k]) && k !== "kb" && k !== "quiet") assert(keys.has(k), `${o}: ${k}`);
  }
  await t.db.close();
});

Deno.test("шаблон: срок браков и болтливый Эль включаются по-настоящему", async () => {
  const { t, say, press } = await setup();
  await t.bot.chat.extra.setExt(X, { mt: 30, say: 50 });
  const id = (await say(A, "+шаблон Живой")).match(/"s\\?":\\?"(t\d+)/)![1], terms: number[] = [], drop: number[] = [];
  const w = t.store.wedTerm.bind(t.store), d = t.store.phrasesDrop.bind(t.store);
  t.store.wedTerm = (p, n) => (terms.push(n), w(p, n));
  t.store.phrasesDrop = (p) => (drop.push(p), d(p));
  const done = await press(A, { a: "tpl", k: "a", s: id, c: Y });
  assertMatch(done, /Эль прислушивается к беседе/);
  assertEquals(terms, [30]);
  const n = Number(done.match(/\\?"n\\?":(\d+)/)![1]);
  await press(A, { a: "tpl", k: "u", n, c: Y });
  assertEquals([terms, drop], [[30, 0], [Y]]);
  await t.db.close();
});
