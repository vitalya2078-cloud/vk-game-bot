// Паб и пруд: счёт, перерыв, топ без скрытых, кнопки, «пиво» ответом остаётся РП, в разговор не лезет.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { DUCKS, litres } from "../supabase/functions/eltar/pub.ts";

const C = 2_000_000_061, A = 7101, B = 7102, MIN = 60_000;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = async (t: T, u: number, w: string, x: Record<string, unknown> = {}) => { t.vk.reset(); await t.msg(u, w, { peer_id: C, ...x }); return String(t.vk.out().at(-1)?.message ?? ""); };

Deno.test("паб: у каждого своя кружка раз в час, счёт копится, топ, скрытого в топе нет", async () => {
  assertEquals([litres(0), litres(7), litres(10), litres(12345)], ["0 л", "0,7 л", "1 л", "1 234,5 л"].map((s) => s.replace(" 2", litres(12345)[1] + "2")));
  const t = await makeBot({ named: true, seed: 4 });
  await say(t, B, "всем привет");
  assertMatch(await say(t, A, "пиво"), /Всего в этой беседе: [\d,]+ л/);
  const n = Number((await t.store.funTop(C, A, "beer", 5)).n);
  assertMatch(await say(t, A, "пивко"), /Вам следующая через (?:1 ч|\d+ мин)/);
  assertEquals((await t.store.funTop(C, A, "beer", 5)).n, n);
  for (let i = 0; i < 40; i++) { t.advance(61 * MIN); await say(t, A, "пиво"); }
  const s = await t.store.funTop(C, A, "beer", 5);
  assert(s.n > n + 200 && s.best === 50, JSON.stringify(s));
  assertMatch(await say(t, A, "топ пива"), /ПАБ БЕСЕДЫ\n\n🥇 \[id7101\|[^\]]+\]: [\d,]+ л/);
  const p = kbPayloads(t.vk.last())[0];
  await t.press(B, p, C); // только что выпил A, а B может сразу
  assertMatch(String(t.vk.last().message), /id7102/);
  await t.press(B, p, C);
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /Вы свою уже выпили/);
  assertMatch(await say(t, A, "мое пиво"), /Место в беседе: 1 из/);
  await t.db.query("insert into eltar.ghosts (id) values ($1)", [A]);
  assertNotMatch(await say(t, B, "топ пива"), /id7101/);
  assertMatch(await say(t, A, "топ пива"), /У вас: [\d,]+ л/); // скрытый видит свой счёт
  t.advance(61 * MIN);
  assertNotMatch(await say(t, A, "пиво"), /место/);
  // разговор и РП не трогаем
  for (const w of ["пиво вкусное", "люблю пиво", "утка по-пекински", "уточка моя"]) assertEquals(await say(t, B, w), "", w);
  assertNotMatch(await say(t, B, "пиво", { reply_message: { from_id: A, conversation_message_id: 3, text: "x" } }), /беседе: /);
  await t.db.close();
});

Deno.test("пруд: уточка раз в два часа, виды собираются, свой пруд и топ", async () => {
  const t = await makeBot({ named: true, seed: 9 });
  assertMatch(await say(t, A, "уточки"), /Пока пусто/);
  assertMatch(await say(t, A, "уточка"), /Новый вид!/);
  assertMatch(await say(t, A, "кря"), /Вам снова через/);
  for (let i = 0; i < 30; i++) { t.advance(121 * MIN); await say(t, A, "уточка"); }
  const s = await t.store.funTop(C, A, "duck", 5);
  assertEquals(Object.values(s.x).reduce((a, b) => a + b, 0), s.n);
  assert(Object.keys(s.x).length >= 4 && Object.keys(s.x).every((k) => DUCKS.some((d) => d.k === k)));
  const v = await say(t, A, "уточки");
  assertMatch(v, new RegExp(`видов ${Object.keys(s.x).length} из ${DUCKS.length}[\\s\\S]*Место в беседе: 1 из 1[\\s\\S]*К пруду через`));
  assertMatch(await say(t, A, "топ уточек"), /ПРУД БЕСЕДЫ/);
  assertNotMatch(v, / [-—] /);
  await t.db.close();
});
