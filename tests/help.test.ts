// «помощь» и «команды»: в личке и в беседе, с героем и без, без обращения, вкладки, длина, отключение.

import { rowFits } from "../supabase/functions/eltar/vk.ts";
import { EPIC_OPEN } from "../supabase/functions/eltar/epic.ts";
import { shelf, TALE_BOOK_AT, taleBook } from "../supabase/functions/eltar/help.ts";
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";

const CHAT = 2_000_000_060, A = 801, N = 802;

Deno.test("помощь и команды в личке: и новичку, и герою; вкладки", async () => {
  const t = await makeBot();
  for (const hero of [false, true]) {
    if (hero) await t.press(A, { a: "cls", c: "mage" });
    await t.msg(A, "помощь");
    assertMatch(t.vk.last().message, /С чего начать/);
    for (const [k, re] of [["power", /Как стать сильнее/], ["faq", /Частые вопросы/], ["start", /С чего начать/]] as const) {
      await t.press(A, { a: "hlp", t: k });
      const e = t.vk.last("messages.edit");
      assertMatch(e.message, re);
      assert(!/[—–]/.test(e.message));
    }
    await t.msg(A, "команды");
    assertMatch(t.vk.last().message, /Приключения[\s\S]*автобой/);
  }
  await t.press(A, { a: "cat", c: "more" });
  const more = kbPayloads(t.vk.last("messages.edit")).map((p) => p.a);
  assert(more.includes("hlp") && more.includes("help"));
  await t.db.close();
});

Deno.test("помощь и команды в беседе: без обращения и без героя, вкладки на месте", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [A];
  for (const w of ["помощь", "Эль, помощь", "/помощь"]) {
    t.vk.reset();
    await t.msg(N, w, { peer_id: CHAT });
    assertMatch(t.vk.last().message, /Как обратиться/, w);
  }
  for (const w of ["команды", "Эль, команды"]) {
    t.vk.reset();
    await t.msg(N, w, { peer_id: CHAT });
    assertMatch(t.vk.last().message, /^❓ Помощь[\s\S]*Эль, набег/, w);
  }
  t.vk.reset();
  await t.msg(N, "команды беседы", { peer_id: CHAT });
  assertMatch(t.vk.last().message, /Команды беседы[\s\S]*набег/);
  const tabs = kbPayloads(t.vk.last()).filter((p) => p.a === "cc" && p.n === undefined);
  assertEquals(tabs.map((p) => p.t), ["game", "ppl", "fun", "use"]);
  assert(tabs.every((p) => p.o === N), "без админской вкладки, кнопки только для вызвавшего");
  assertMatch(t.vk.last().message, /👆 Кнопки для: /);
  for (const p of tabs) {
    await t.press(N, p, CHAT, t.vk.cmid);
    assert(!/[—–]/.test(t.vk.last("messages.edit").message));
  }
  assertMatch(t.vk.last("messages.edit").message, /Полезное/);
  // слово внутри фразы разговору не мешает
  t.vk.reset();
  await t.msg(N, "нужна помощь с уроками", { peer_id: CHAT });
  await t.msg(N, "команды играют завтра", { peer_id: CHAT });
  assertEquals(t.vk.sent().length, 0);
  await t.db.close();
});

// Каждое слово из списка беседы бот должен понимать: справка не обещает лишнего.
Deno.test("команды из списка беседы действительно отвечают", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [A];
  await t.press(A, { a: "cls", c: "warrior" });
  await t.press(N, { a: "cls", c: "mage" });
  const words = ["набег", "охота", "добыча", "клад", "застава", "подземелье", "герой", "топ", "реп", "топ реп", "стата", "стата 30", "кто я", "актив", "актив день",
    "актив неделя", "актив 30", "рейтинг бесед", "браки", "награды", "дни рождения", "айди", "викторина", "рулетка", "пара дня", "герой дня", "монетка", "кубик",
    "кубики 2d6", "ролл 100", "шар да?", "кто герой", "шанс дождя", "выбери чай или сок", "выбери от 1 до 100", "напомни 30м чай", "напоминания",
    "опрос Идём? | да | нет", "заметки", "триггеры", "праздники", "правила", "онлайн", "население", "старожилы", "новички", "молчуны 7", "состав", "ранги",
    "почта", "мой др 12.05", "прозвище Лис", "о себе люблю чай", "команды модерации", "кости 10",
    "союз", "мир", "ивент", "казна", "казна положить 5"];
  const bad: string[] = [];
  for (const w of words) {
    t.advance(5000);
    t.vk.reset();
    await t.msg(A, `Эль, ${w}`, { peer_id: CHAT });
    const last = t.vk.sent().at(-1) ?? "";
    if (!last || /не понял|Меню беседы/.test(last)) bad.push(`${w}: ${last.slice(0, 60)}`);
  }
  assertEquals(bad, []);
  await new Promise((r) => setTimeout(r, 100));
  await t.db.close();
});

Deno.test("ссылка на «Книгу Летописца» есть в «помощь» и «команды», у каждого места свой раздел", async () => {
  const t = await makeBot();
  const link = () => (JSON.stringify(t.vk.last()).match(/eltar\.gitverse\.site\/kniga\.html#(igra|beseda)/) ?? [])[1];
  for (const w of ["помощь", "команды"]) {
    await t.msg(A, w);
    assertEquals(link(), "igra", w);
    await t.msg(N, w, { peer_id: CHAT });
    assertEquals(link(), "beseda", w);
  }
  await t.press(A, { a: "help", t: "chat" });
  assertMatch(JSON.stringify(t.vk.last("messages.edit")), /eltar\.gitverse\.site\/kniga\.html#beseda/);
  await t.db.close();
});

Deno.test("инструкции в PDF: в личке и в беседе, кнопки ведут на файлы, которые есть", async () => {
  const t = await makeBot();
  const links = (m: { keyboard?: unknown }) => {
    const k = typeof m.keyboard === "string" ? JSON.parse(m.keyboard) : m.keyboard as { buttons: { action: { link?: string } }[][] };
    return k.buttons.flat().map((b: { action: { link?: string } }) => b.action.link).filter((x?: string) => x?.includes("chitat.html?k=")) as string[];
  };
  for (const w of ["инструкции", "книжка", "пдф"]) {
    await t.msg(N, w);
    assertEquals(links(t.vk.last()).length, 6, w);
  }
  for (const u of links(t.vk.last())) await Deno.stat(new URL(`../docs/gaid/knizhki/${u.split("=").pop()}.pdf`, import.meta.url));
  t.vk.reset();
  await t.msg(N, "Эль, инструкция", { peer_id: CHAT });
  assertEquals(links(t.vk.last()).length, 6);
  t.vk.reset();
  await t.msg(N, "инструкция", { peer_id: CHAT }); // слово из разговора бот не подхватывает
  assert(!t.vk.out().some((m: { message?: string }) => /Инструкции в PDF/.test(m.message ?? "")));
  await t.bot.chat.extra.setExt(CHAT, { rp18: false }); // раздел 18+ закрыт: книжки 18+ на полке нет
  t.vk.reset();
  await t.msg(N, "Эль, книжка", { peer_id: CHAT });
  assert(!/18\+/.test(t.vk.last().message));
  await t.press(N, { a: "bks" });
  assertMatch(t.vk.last("messages.edit").message, /Книга Летописца[\s\S]*18\+/);
  await t.db.close();
});

Deno.test("повесть по саге: кнопка появляется через час после последней главы, не раньше", () => {
  assertEquals(TALE_BOOK_AT, EPIC_OPEN[4] + 3_600_000);
  const has = (now: number) => /k=sorok-tri-fonarya/.test(JSON.stringify(shelf(true, now)));
  assert(!has(TALE_BOOK_AT - 1) && has(TALE_BOOK_AT));
  assert(rowFits(taleBook(TALE_BOOK_AT)[0]));
});

Deno.test("слова о книгах: полка, повесть и сага вместо конюшни", async () => {
  const t = await makeBot();
  await t.press(A, { a: "cls", c: "mage" });
  await t.press(A, { a: "nmK" });
  const say = async (w: string, peer?: number) => { t.vk.reset(); await t.msg(A, w, peer ? { peer_id: peer } : {}); return t.vk.out().map((m: { message?: string; keyboard?: unknown }) => `${m.message} ${JSON.stringify(m.keyboard)}`).join("\n"); };
  for (const w of ["книга", "Книги", "полка", "сайт", "читать", "почитать", "Эль книга"]) assertMatch(await say(w), /Инструкции в PDF[\s\S]*Сайт/, w);
  assertMatch(await say("почитать"), /«сага»/);
  assertMatch(await say("фонари"), /🏮 Сага «/);
  assertMatch(await say("Эль, книга", CHAT), /Инструкции в PDF/);
  assert(!/Инструкции/.test(await say("книга", CHAT)));
  assertMatch(await say("повесть"), /откроется 4 января/);
  assertMatch(await say("конь"), /Конюшня/);
  t.advance(TALE_BOOK_AT - t.now() + 1000);
  assertMatch(await say("повесть"), /Читать повесть/);
  assertMatch(await say("Эль, повесть", CHAT), /Читать повесть/);
  assertMatch(await say("книга"), /k=sorok-tri-fonarya/);
  await t.db.close();
});
