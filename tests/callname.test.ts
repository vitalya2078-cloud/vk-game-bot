// В беседе бот зовёт людей по прозвищу, а там, где важно, кто это, пишет имя из ВК.
import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import { callable, type Case, decline } from "../supabase/functions/eltar/callname.ts";
import { makeBot } from "./harness.ts";

Deno.test("склонение прозвищ", () => {
  const f = (n: string) => (["gen", "dat", "acc", "ins", "abl"] as Case[]).map((c) => decline(n, c)).join(" ");
  const t: Record<string, string> = {
    "Сабля": "Сабли Сабле Саблю Саблей Сабле", "Боец": "Бойца Бойцу Бойца Бойцом Бойце", "Тень": "Тени Тени Тень Тенью Тени", "Лев": "Льва Льву Льва Львом Льве",
    "Герой": "Героя Герою Героя Героем Герое", "Рыжий": "Рыжего Рыжему Рыжего Рыжим Рыжем", "Виталий": "Виталия Виталию Виталия Виталием Виталии", "Киви": "Киви Киви Киви Киви Киви",
  };
  for (const [k, v] of Object.entries(t)) assertEquals(f(k), v);
  assertEquals(decline("Тёмный Лорд", "acc"), "Тёмного Лорда");
  assertEquals(decline("Повелитель тьмы", "acc"), "Повелителя тьмы");
  for (const n of ["Dark Lord", "x1", "ТЬМА", "🔥"]) assertEquals(decline(n, "gen"), n);
  assertEquals([callable("🔥"), callable("Лис"), callable("")], [false, true, false]);
});

Deno.test("ответы беседы: прозвище вместо имени, из общей анкеты тоже; в списке прозвищ - настоящее имя", async () => {
  const t = await makeBot({ named: true }), C = 2_000_000_061, D = 2_000_000_062;
  t.vk.chatAdmins = [1];
  const say = async (u: number, w: string, to?: number, peer = C) => {
    t.vk.reset(); t.advance(120_000);
    await t.msg(u, w, { peer_id: peer, ...(to ? { reply_message: { from_id: to, text: "х" } } : {}) });
    return t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n");
  };
  for (const u of [1, 2, 3]) await say(u, "привет");
  assertMatch(await say(2, "+ник Сабля"), /\[id2\|(?!Сабля)[^\]]+\] теперь зовётся «Сабля»/);
  assertMatch(await say(1, "Толкнуть", 2), /\[id2\|Сабл[юеией]+\]/);
  assertMatch(await say(2, "Толкнуть", 1), /\[id2\|Сабля\]/);
  assertMatch(await say(1, "мут 5м", 2), /\[id2\|Сабля\] в муте/);
  assertMatch(await say(1, "размут", 2), /Сабля/);
  assertMatch(await say(1, "Эль, ники"), /Сабля: \[id2\|(?!Сабля)/);
  // другая беседа своих прозвищ не знает
  for (const u of [1, 2]) await say(u, "привет", undefined, D);
  assertMatch(await say(1, "Толкнуть", 2, D), /\[id2\|(?!Сабл)/);
  // прозвище из общей анкеты работает везде
  await t.store.personSet(3, { nick: "Чернокнижник" });
  t.bot.chat.calls.forget(C);
  assertMatch(await say(1, "Толкнуть", 3), /\[id3\|Чернокнижник[ауом]+\]/);
  // сняли - снова имя
  await say(2, "-ник");
  assertMatch(await say(1, "Толкнуть", 2), /\[id2\|(?!Сабл)/);
  // «+прозвище»; мат можно, пока его не запретили в беседе
  assertMatch(await say(2, "+прозвище Таракан"), /теперь зовётся «Таракан»/);
  assertMatch(await say(1, "Толкнуть", 2), /\[id2\|Таракан/);
  assertMatch(await say(2, "+прозвище Хуеплёт"), /теперь зовётся/);
  assertMatch(await say(1, "Толкнуть", 2), /\[id2\|Хуепл/);
  await say(1, "-мат");
  t.bot.chat.calls.forget(C);
  assertMatch(await say(1, "Толкнуть", 2), /\[id2\|(?!Хуепл)/);
  assertMatch(await say(1, "+прозвище Хуеплёт"), /Такое прозвище здесь нельзя: админы запретили мат/);
  for (let i = 0; i < 2; i++) assertMatch(await say(3, "+прозвище Хуеплёт"), /\[id3\|[^\]]+\], такое прозвище здесь нельзя/);
  assertMatch(await say(2, "+ник 🔥"), /хотя бы одна буква/);
  await say(2, "-прозвище");
  assertEquals((await t.store.chatMember(C, 2)).nick || null, null);
  // чужое прозвище обычный участник не меняет
  assertMatch(await say(3, "+прозвище Кот", 2), /только админы/);
  assertMatch(await say(1, "+прозвище Кот", 2), /теперь зовётся «Кот»/);
  await t.db.close();
});
