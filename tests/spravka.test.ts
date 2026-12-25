// «помощь мут», короткие слова РП и список того, чего людям не хватило.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { commands } from "../docs/gaid/komandy.ts";
import { shorts } from "../docs/gaid/kor.ts";
import { helpOn, Missed } from "../supabase/functions/eltar/missed.ts";
import { rpFind } from "../supabase/functions/eltar/rp.ts";
import { RP_SHORT } from "../supabase/functions/eltar/rpkor.ts";
import { slug } from "../supabase/functions/eltar/slug.ts";
import { CMDS } from "../supabase/functions/eltar/spravka.ts";
import { makeBot } from "./harness.ts";

const CHAT = 2_000_000_071, A = 901, B = 902, OWNER = 903, DAY = 86_400_000;

Deno.test("справка: собрана из свежей книги, у каждой команды своя страница", () => {
  assertEquals(CMDS as unknown, JSON.parse(JSON.stringify(commands().map((c) => [c.name, c.part, c.id, c.forms, c.sho, c.syn]))), "обновите: deno run -A docs/gaid/komandy.ts");
  assertEquals(new Set(CMDS.map((c) => c[2])).size, CMDS.length);
  for (const c of CMDS) assertMatch(c[2], /^[a-z0-9-]+$/);
  for (const c of CMDS) for (const x of [true, false]) {
    const v = helpOn(`помощь ${c[0]}`, x)!;
    assert(v?.text.length > 10 && v.text.length < 2500, `${c[0]}: ${v?.text.length}`);
  }
});

Deno.test("короткие слова РП: свежие, без повторов и не спорят с действиями", () => {
  assertEquals(shorts(RP_SHORT), RP_SHORT, "обновите: deno run -A docs/gaid/kor.ts");
  const l = Object.values(RP_SHORT);
  assertEquals(new Set(l).size, l.length);
  for (const [w, s] of Object.entries(RP_SHORT)) assert(!rpFind(s, true), `${s} уже действие, а короткое для «${w}»`);
  assertEquals(slug("дать пять"), "dat-pyat");
});

const start = async () => {
  const t = await makeBot({ seed: 3, owner: OWNER });
  t.bot.strict = true;
  t.vk.chatAdmins = [A];
  await t.msg(B, "всем привет", { peer_id: CHAT });
  t.vk.reset();
  return t;
};

Deno.test("«Эль, помощь мут» рассказывает о команде, «рп обн» обнимает, просто «обн» молчит", async () => {
  const t = await start(), last = () => t.vk.sent().at(-1) ?? "";
  await t.msg(B, "Эль, помощь мут", { peer_id: CHAT });
  assertMatch(last(), /Мут[\s\S]*мут 30м флуд[\s\S]*мьют[\s\S]*с ранга 1/);
  await t.msg(B, "/помощь рп обнять", { peer_id: CHAT });
  assertMatch(last(), /рп обн»/);
  await t.msg(B, "Эль, помощь", { peer_id: CHAT });
  assertMatch(last(), /Как обратиться/);
  t.vk.reset();
  await t.msg(B, "помощь мут нужна срочно", { peer_id: CHAT });
  const re = { reply_message: { from_id: A, id: 5, conversation_message_id: 5, text: "ура", peer_id: CHAT } };
  await t.msg(B, "обн", { peer_id: CHAT, ...re });
  assertEquals(t.vk.sent(), []);
  await t.msg(B, "рп обн с праздником", { peer_id: CHAT, ...re });
  assertMatch(last(), /обнима|объят|праздником/i);
  await t.press(B, { a: "cls", c: "mage" });
  await t.msg(B, "Мерлин");
  await t.msg(B, "помощь рынок");
  assertMatch(last(), /Рынок/);
  await t.db.close();
});

Deno.test("чего не хватило: копим только слово, в понедельник список владельцу, кнопка привязывает", async () => {
  const t = await start();
  const say = (u: number, x: string) => t.msg(u, x, { peer_id: CHAT });
  for (const x of ["Кай, бананометр", "!бананометр Маша", "ирис, ты опять молчишь", "кай, мут 30м", "Эль, бананометр Петя 5", "обычный разговор про бананометр", "[club77|@kai] викторино", "!!!", "...ну да"]) {
    await say(B, x);
    await say(A, x);
    t.advance(2 * 3_600_000);
  }
  assertEquals(await t.store.missTop(20), [{ word: "бананометр", n: 6 }, { word: "викторино", n: 2 }]);
  t.vk.reset();
  await t.bot.tick(); // первый запуск только ставит отметку
  assert(!t.vk.sent().some((x) => /Чего не хватило/.test(x)));
  t.advance(8 * DAY);
  await t.bot.tick();
  const got = t.vk.out().filter((x) => /Чего не хватило/.test(x.message));
  assertEquals(got.length, 1);
  assertEquals(Number(got[0].peer_id ?? got[0].user_id ?? got[0].peer_ids), OWNER);
  assertMatch(got[0].message, /бананометр: 6[\s\S]*викторино: 2, похоже на «викторина»/);
  assertNotMatch(got[0].message, /Маша|Петя/);
  assertEquals(await t.store.missTop(20), []);
  await t.press(B, { a: "ms", w: "викторино", t: "викторина" });
  assertEquals(await t.store.kvGet("own_words"), null); // чужому кнопка не поможет
  await t.press(OWNER, { a: "ms", w: "викторино", t: "викторина" });
  assertMatch(t.vk.sent().at(-1)!, /Готово/);
  t.advance(2 * 60_000);
  t.vk.reset();
  await say(B, "Эль, викторино");
  assertMatch(t.vk.sent().join("\n"), /Викторина Летописца/);
  await t.db.close();
});

Deno.test("слово из чужого бота: разговор и люди в список не попадают", async () => {
  const t = await makeBot({}), m = new Missed(t.store, () => 0);
  assertEquals(m.ask("[club5|@el] привет", 5), null);
  assertEquals(m.ask("кай красивый остров", 5), "красивый остров");
  assertEquals(m.word("репутомер Маше 500"), "репутомер");
  assertEquals(m.word("vk.com/id5"), null);
  assertEquals(m.word("ты где"), null);
  await t.db.close();
});
