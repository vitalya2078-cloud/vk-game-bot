// Вторая игра при занятом месте и команда «стоп»: ни одна команда не молчит, чужая игра показывается с пояснением и кнопкой смены.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { GAMES, stopAsk } from "../supabase/functions/eltar/nowgame.ts";
import { kbPayloads, makeBot } from "./harness.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";

const C = 2_000_000_001, A = 1, B = 2, X = 3, ADM = 9, MIN = 60_000;
type T = Awaited<ReturnType<typeof makeBot>>;
let id = 7000;
const say = (t: T, u: number, text: string) => t.msg(u, text, { peer_id: C, conversation_message_id: ++id });
const active = async (t: T, kind?: string) => (await t.db.query<any>("select kind, id, state from eltar.chat_tables where status = 'active' order by id")).rows.filter((r) => !kind || r.kind === kind);
const start = async () => {
  const t = await makeBot({ named: true });
  t.vk.chatAdmins = [ADM];
  await say(t, ADM, "Эль, меню");
  for (const u of [A, B, X]) await say(t, u, "привет всем в этой беседе");
  return t;
};
/** «Эль, слова» без игры - меню слов и городов, поэтому сами слова начинаем кнопкой. */
const open = async (t: T, u: number, k: string) => {
  const n = t.vk.sent().length;
  await say(t, u, `Эль, ${GAMES[k].w}`);
  if (k === "w" && t.vk.sent().slice(n).some((x) => /^🔤 Слова и города/.test(x))) await t.press(u, { a: "wd", x: "w" }, C);
};
const KEYS = ["w", "c", "who", "tf", "gs", "nv", "bt", "fm", "st", "as", "tq", "croc", "case", "shadow", "chair", "find", "quiz"];

Deno.test("стоп: какие слова понимаем", () => {
  for (const w of ["стоп", "стоп игра", "закончить игру", "останови игру"]) assertEquals(stopAsk(w, false), { bare: true, kind: null });
  assertEquals([stopAsk("хватит", false), stopAsk("стоп машина", true), stopAsk("автостоп", true), stopAsk("сцена стоп", true), stopAsk("марафон стоп", true)], [null, null, null, null, null]);
  assertEquals([stopAsk("хватит", true)?.bare, stopAsk("крокодил стоп", false)?.kind, stopAsk("стоп города", false)?.kind, stopAsk("фильм стоп", false)?.kind], [true, "croc", "word", "party"]);
});

Deno.test("все сочетания игр: команда отвечает, своя игра показывается с пояснением, чужая - с кнопкой смены", async () => {
  const t = await start();
  for (const one of KEYS) {
    for (const two of KEYS) {
      await t.db.query("update eltar.chat_tables set status = 'done'");
      await t.db.query("update eltar.chats set ext = ext - 'wg' - 'fg' - 'pg' - 'cr' - 'vq' - 'fd'");
      t.advance(4 * MIN);
      await open(t, A, one);
      const was = await active(t);
      assertEquals(was.length, 1, one);
      t.vk.reset();
      await open(t, B, two);
      const m = t.vk.out().filter((p) => /уже|⏳/.test(p.message)).at(0) ?? t.vk.out().at(-1), all = await active(t), tag = `${one} → ${two}`;
      assert(m?.message, `${tag}: молчит`);
      for (const r of m.keyboard ? JSON.parse(typeof m.keyboard === "string" ? m.keyboard : JSON.stringify(m.keyboard)).buttons : []) assert(rowFits(r), `${tag}: подпись ${JSON.stringify(r.map((b: any) => b.action.label))}`);
      if (one === two) {
        assertMatch(m.message, /уже идёт|ещё ждёт|уже ищ/i, tag);
        assertEquals(all.length, 1, tag);
      } else if (GAMES[one].kind === GAMES[two].kind || (one === "as" && "wc".includes(two)) || (two === "as" && "wc".includes(one))) {
        assert(m.message.startsWith(`⏳ Сейчас идёт «${GAMES[one].n}»`), `${tag}: ${m.message.slice(0, 80)}`);
        const sw = kbPayloads(m).find((p) => p.x === "sw");
        assertEquals([sw?.n, sw?.i], [two, was[0].id], tag);
        assertEquals(all.map((x) => x.id), [was[0].id], tag);
      } else {
        assertEquals(all.length, 2, tag);
        assert(!/⏳/.test(m.message), tag);
      }
    }
  }
  await t.db.close();
});

Deno.test("смена игры кнопкой: чужому нельзя, участник закрывает прежнюю с итогом и начинает новую", async () => {
  const t = await start();
  await say(t, A, "Эль, города");
  await t.db.query("update eltar.chat_tables set state = state || '{\"l\":\"м\"}'::jsonb");
  await say(t, A, "Москва");
  await say(t, B, "Эль, слова");
  const sw = kbPayloads(t.vk.last()).find((p) => p.x === "sw")!;
  await t.press(X, sw, C);
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /Закончить могут те, кто играет/);
  assertEquals((await active(t, "word"))[0].state.m, "c");
  t.vk.reset();
  await t.press(A, sw, C);
  assertEquals((await active(t, "word"))[0].state.m, "w");
  assert(t.vk.sent().some((x) => /Города» закончена/.test(x)) && t.vk.sent().some((x) => /^🔤 Слова/.test(x)), t.vk.sent().join("\n---\n"));
  // старая кнопка: той игры уже нет, показываем нынешнюю
  await t.press(A, sw, C);
  assertMatch(t.vk.last().message, /Эта игра уже идёт/);
  // просроченная игра места не занимает
  t.advance(16 * MIN);
  await say(t, B, "Эль, города");
  assertMatch(t.vk.last().message, /^🏙 Города/);
  await t.db.close();
});

Deno.test("«Эль, стоп» и «стоп»: закрывает участник или модератор, чужому объясняем, в разговоре молчим", async () => {
  const t = await start();
  for (const k of KEYS) {
    await open(t, A, k);
    if (k === "case") await t.press(A, kbPayloads(t.vk.last())[0], C); // взята улика: теперь у дела есть сыщик
    if (["who", "tf"].includes(k)) await t.press(A, kbPayloads(t.vk.last())[0], C);
    t.vk.reset();
    await say(t, X, "стоп");
    assertEquals(t.vk.out(), [], `${k}: чужое «стоп» без имени - разговор`);
    await say(t, X, "Эль, стоп");
    assertMatch(t.vk.last().message, /✋ Идёт «.+»\. Закончить мо/, k);
    assertEquals((await active(t)).length, 1, k);
    t.advance(4 * MIN);
    if (k === "quiz") await say(t, A, "Эль, викторина"); // за четыре минуты вопрос закрылся
    await say(t, A, "Стоп");
    assertEquals((await active(t)).length, 0, `${k}: ${t.vk.last().message}`);
    assert(t.vk.last().message.length > 10, k);
    t.vk.reset();
    await say(t, A, "стоп");
    assertEquals(t.vk.out(), [], `${k}: игры уже нет`);
  }
  await say(t, X, "Эль, стоп");
  assertMatch(t.vk.last().message, /Останавливать нечего/);
  await say(t, X, "Эль, крокодил стоп");
  assertMatch(t.vk.last().message, /сейчас не идёт/);
  // модератор закрывает любую; из двух - ту, что названа
  await say(t, A, "Эль, крокодил");
  await say(t, A, "Эль, фильм");
  await say(t, ADM, "Эль, крокодил стоп");
  assertEquals((await active(t)).map((x) => x.kind), ["party"]);
  await say(t, ADM, "Эль, стоп");
  assertEquals((await active(t)).length, 0);
  // набег и прочее «стоп» не трогает
  await say(t, A, "Эль, набег");
  await say(t, A, "Эль, стоп");
  assertMatch(t.vk.last().message, /Набег, клад и забег закончатся сами/);
  await t.db.close();
});

Deno.test("слова человека в ответе остаются как есть: без «Эль, …» внутри; «искры» объясняют, откуда они и куда", async () => {
  const t = await start();
  await t.msg(A, "обнять время не ждёт", { peer_id: C, conversation_message_id: ++id, reply_message: { from_id: B, id: 5, conversation_message_id: 5, text: "привет", peer_id: C } });
  const rp = t.vk.sent().find((x) => /💬/.test(x)) ?? "";
  assertMatch(rp, /💬 «время не ждёт»/);
  assert(!/[\u2060]/.test(t.vk.sent().join()), "служебный знак наружу не уходит");
  await say(t, A, "Эль, спорим 5 время лечит");
  assert(!/«Эль, время лечит»/.test(t.vk.sent().join()));
  await say(t, A, "Эль, искры");
  assertMatch(t.vk.last().message, /^🎇 Искры [^\n]+: \d+\n[\s\S]*Откуда искры:\n• сообщения[\s\S]*На что потратить:/);
  await t.db.close();
});

Deno.test("нет героя: отказы в беседе с кнопкой «Играть в личке»", async () => {
  const t = await start();
  for (const w of ["охота", "автобой", "сумка", "казино", "рейд", "подземелье", "турнир", "герой"]) {
    t.vk.reset();
    await say(t, A, `Эль, ${w}`);
    const m = t.vk.last();
    assertMatch(m.message, /геро/i, w);
    assertMatch(JSON.stringify(m.keyboard ?? ""), /Играть в личке/, w);
    t.advance(4 * MIN);
  }
  await t.db.close();
});
