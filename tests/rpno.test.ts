// Кнопка под РП-действием по смыслу: от удара уворачиваются, от розы отказываются, на вздох второй кнопки нет
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { escapeOf, RP_LIST, rpFind } from "../supabase/functions/eltar/rp.ts";
import { RP_CALM, RP_HARSH } from "../supabase/functions/eltar/rptext3.ts";
import { makeBot } from "./harness.ts";

const X = 2_000_000_078, A = 101, B = 102;
Deno.test("рп: «конфетка» ответом работает, а кнопка отказа подходит к действию", async () => {
  const all = new Set(RP_LIST.map((a) => a.words[0].toLowerCase().replace(/ё/g, "е")));
  assertEquals([...RP_CALM, ...RP_HARSH].filter((w) => !all.has(w)), [], "в списках только настоящие действия");
  assertEquals([...RP_CALM].filter((w) => RP_HARSH.has(w)), []);
  for (const [w, e] of [["роза", "no"], ["обнять", "no"], ["ударить", "dodge"], ["снежок", "dodge"], ["вздохнуть", null], ["привет", null]] as const) assertEquals(escapeOf(rpFind(w)!.act), e, w);
  const t = await makeBot({ named: true, }), reply = { reply_message: { from_id: B, conversation_message_id: 5, text: "Смотрите мне" } };
  const say = async (s: string) => { t.vk.reset(); await t.msg(A, s, { peer_id: X, ...reply }); return t.vk.out().at(-1) ?? {}; };
  const m = await say("Конфетка");
  assertMatch(m.message, /🍬/); assertMatch(JSON.stringify(m.keyboard), /Отказаться/); assert(!/Увернуться/.test(JSON.stringify(m.keyboard)));
  assertMatch(JSON.stringify((await say("ударить")).keyboard), /Увернуться/);
  const v = await say("рп вздохнуть"); assert(!/Увернуться|Отказаться/.test(JSON.stringify(v.keyboard))); assertMatch(JSON.stringify(v.keyboard), /В ответ/);
  const r = await say("рп роза"), kb = (typeof r.keyboard === "string" ? JSON.parse(r.keyboard) : r.keyboard).buttons.flat();
  t.vk.reset(); await t.press(B, typeof kb[1].action.payload === "string" ? JSON.parse(kb[1].action.payload) : kb[1].action.payload, X, 9);
  assertMatch(JSON.stringify(t.vk.calls), /🙅 /);
  await t.db.close();
});
