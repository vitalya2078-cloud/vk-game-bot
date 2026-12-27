// Полезное: калькулятор, валюты, перевод, прогноз, дембель.
import { assert, assertEquals, assertMatch, assertNotMatch, assertThrows } from "jsr:@std/assert@1";
import { calc, dateOf, dmb, dmbCard, money, num, solve, toLang } from "../supabase/functions/eltar/handy.ts";
import { makeBot } from "./harness.ts";

const C = 2_000_000_082, A = 7201, B = 7202;

Deno.test("калькулятор считает точно и не путает слова с примерами", () => {
  for (const [s, v] of [["2+2", 4], ["40 : 2 + √9", 23], ["√25", 5], ["(3 + 4) * 2 =", 14], ["15% от 300", 45], ["500 + 10%", 550], ["500 - 10%", 450], ["2 х 3", 6], ["2^3^2", 512], ["-2^2", -4], ["0,1+0,2", 0.3],
    ["1 000 000 / 4", 250000], ["10 - 3 - 2", 5], ["корень из 16 + 1", 5], ["2 * -3", -6], ["100 / 50%", 200]] as [string, number][]) assertEquals(calc(s), v, s);
  for (const s of ["лет до весны", "5", "-5", "x+2=5", "", "2 яблока + 3"]) assertEquals(calc(s), null, s);
  for (const s of ["5/0", "(2+3", "2++", "√(1-5)", "9^99"]) assertThrows(() => calc(s));
  assertEquals(num(1234567.5), "1 234 567,5");
  assertEquals(solve("сколько будет 2+2?"), "🧮 2+2 = 4");
  assertEquals(solve("реши 40 : 2 + √9"), "🧮 40 : 2 + √9 = 23");
  for (const s of ["27-12-2026", "18:30", "сколько будет дождей", "8-800-555-35-35"]) assertEquals(solve(s), null, s);
});

Deno.test("валюты, язык и дата понимаются из обычных слов", () => {
  assertEquals(money("100 долларов в рублях"), { n: 100, from: "USD", to: "RUB" });
  assertEquals(money("курс евро в тенге"), { n: 1, from: "EUR", to: "KZT" });
  assertEquals(money("сколько 1,5к $ в евро"), { n: 1500, from: "USD", to: "EUR" });
  assertEquals(money("$100 в юанях"), { n: 100, from: "USD", to: "CNY" });
  assertEquals(money("курс доллара"), { n: 1, from: "USD", to: "RUB" });
  assertEquals(money("5000 рублей в долларах"), { n: 5000, from: "RUB", to: "USD" });
  assertEquals(money("100 белорусских рублей в рублях"), { n: 100, from: "BYN", to: "RUB" });
  for (const s of ["курс", "100 рублей", "курс биткоина", "перевести 500", "евро", "100 крон", "сколько стоит слон", "5 минут в тишине"]) assertEquals(money(s), null, s);
  assertEquals(toLang("переведи good morning"), { text: "good morning", to: "русский" });
  assertEquals(toLang("переведи на английский: доброе утро"), { text: "доброе утро", to: "английский" });
  assertEquals(toLang("переведи доброе утро на немецкий"), { text: "доброе утро", to: "немецкий" });
  assertEquals(toLang("переведи с английского на русский cat"), { text: "cat", to: "русский" });
  assertEquals(toLang("переведи", "hola"), { text: "hola", to: "русский" });
  for (const s of ["перевести 500", "перевести 12 500", "перевести", "переведи 500", "перевести все"]) assertEquals(toLang(s, "слова"), null, s);
  assertEquals(dateOf("1 ноября 2026 Илья Муромец"), { day: "2026-11-01", rest: "Илья Муромец" });
  assertEquals(dateOf("01.11.26"), { day: "2026-11-01", rest: "" });
  for (const s of ["31.02.2026", "ноябрь", "1 крокодила 2026"]) assertEquals(dateOf(s), null, s);
  const d = dmb("2026-11-01", "2026-12-27");
  assertEquals([d.to, d.all, d.gone, d.left, d.pct], ["2027-11-01", 365, 56, 309, 15]);
});

Deno.test("беседа: прогноз, пересчёт, перевод только после предупреждения, дембель запоминается", async () => {
  const sent: string[] = [], box = { r: "Доброе утро" };
  const t = await makeBot({ named: true, seed: 4, admins: [], aiKey: "k-test", aiFetch: ((_: string, i: RequestInit) => { sent.push(String(i.body)); return Promise.resolve(Response.json({ choices: [{ message: { content: box.r } }] })); }) as typeof fetch } as Parameters<typeof makeBot>[0]);
  let id = 0, fail = false; const urls: string[] = [];
  // deno-lint-ignore no-explicit-any
  (t.bot as any).chat.extra.fetchFn = (u: string) => (urls.push(u), fail ? Promise.reject(new Error("сеть")) : Promise.resolve(Response.json(/geocoding/.test(u) ? { results: [{ name: "Казань", country: "Россия", latitude: 1, longitude: 2 }] }
    : /cbr/.test(u) ? { Date: "2026-12-26T11:30:00+03:00", Valute: { USD: { Nominal: 1, Value: 80, Previous: 81 }, KZT: { Nominal: 100, Value: 16, Previous: 16 } } }
    : { current: {}, daily: { time: ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"], temperature_2m_min: [-1, -2, -3, -4], temperature_2m_max: [1, 2, 3, 4], weather_code: [0, 71, 3, 3], precipitation_probability_max: [0, 80, 5, 5], wind_speed_10m_max: [3, 6, 4, 4] } })));
  const say = async (u: number, w: string, r?: unknown) => {
    t.vk.reset(); t.advance(200_000);
    await t.msg(u, w, { peer_id: C, conversation_message_id: ++id, ...(r ? { reply_message: r } : {}) });
    return t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n");
  };
  assertEquals(await say(A, "Эль, 2+2"), "🧮 2+2 = 4");
  for (const w of ["2+2", "100 долларов в рублях"]) assert(await say(A, w), w);
  for (const w of ["24/7", "5-6", "100 долларов"]) assertEquals(await say(A, w), "", w);
  assertMatch(await say(A, "Эль, реши 5/0"), /делить нельзя/);
  const one = await say(A, "Эль, погода Казань завтра");
  assertMatch(one, /Прогноз: Казань, Россия\n\n📅 Завтра, 28\.12\n🌨 небольшой снег, от -2° до \+2°\n☔ осадки 80%, 💨 ветер до 6 м\/с$/);
  assertMatch(urls.find((u) => /geocoding/.test(u))!, /name=%D0%9A%D0%B0%D0%B7%D0%B0%D0%BD%D1%8C$/);
  assertEquals((await say(A, "Эль, погода Казань на 3 дня")).match(/📅/g)?.length, 3);
  assertMatch(await say(A, "Эль, 100 долларов в тенге"), /100 \$ = 50 000 тенге[\s\S]*ЦБ на 26\.12\.2026/);
  assertMatch(await say(A, "Эль, 100 долларов в лирах"), /нет/);
  assertEquals(sent.length, 0);
  // перевод: сперва предупреждаем, имя и ссылки не уходят
  assertMatch(await say(A, "Эль, переведи good morning"), /уйдёт внешнему сервису/);
  assertEquals(sent.length, 0);
  assertEquals(await say(A, "Эль, переведи good morning [id7202|Bob] https://a.b/c"), "🌐 Русский:\n\nДоброе утро");
  assert(!/7201|7202|Bob|a\.b/.test(sent[0]), sent[0]);
  assertMatch(await say(A, "Эль, переведи на английский", { from_id: B, text: "привет" }), /🌐 Английский/);
  assertMatch(sent.at(-1)!, /привет/);
  await t.store.chatExt(C, { ai: false });
  const k = sent.length;
  assertMatch(await say(A, "Эль, переведи good night"), /выключена/);
  assertEquals(sent.length, k);
  // дембель
  await t.store.chatExt(C, { mem: false });
  assertMatch(await say(A, "Эль, дмб"), /Когда призвали/);
  assertMatch(await say(A, "Эль, дмб запомнить 01.11.2026 Илья"), /Илья: до (?:дембеля|призыва)[\s\S]*Дембель: 01\.11\.2027[\s\S]*Запомнил/);
  assertMatch(await say(B, "Эль, дмб", { from_id: A, text: "я" }), /Илья/);
  assertMatch(await say(A, "Эль, дмб удалить"), /Забыл/);
  assertMatch(await say(A, "Эль, дмб"), /Когда призвали/);
  assertMatch(await say(A, "Эль, дмб 40 мая"), /Не понял дату/);
  assertNotMatch(await say(A, "дембель скоро"), /🎖/);
  assertMatch(await say(A, "Эль, взломать", { from_id: B, text: "я" }), /💻/);
  await t.db.close();
});
