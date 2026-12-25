// Что бот отвечает на каждую команду книги и какой доступ спрашивает: гоняем их в учебной беседе.
// Запуск: deno run -A docs/gaid/otvety.ts   (пишет dostup.json и черновик ответов в папку из первого довода)
import { makeBot } from "../../tests/harness.ts";
import { norm } from "./slova.ts";
import type { Cmd } from "./komandy.ts";

const url = (f: string) => new URL(f, import.meta.url);
const list = JSON.parse(Deno.readTextFileSync(url("komandy.json"))) as Cmd[];
const CHAT = 2_000_000_061, A = 811, B = 812, C = 813;
const dost: Record<string, string> = {}, otv: Record<string, string[]> = {};
const t = await makeBot({ seed: 7 });
t.vk.chatAdmins = [A];
for (const u of [A, B]) await t.press(u, { a: "cls", c: "mage" });
await t.msg(A, "Рина");
await t.msg(B, "Тихон");
// deno-lint-ignore no-explicit-any
const asked = (t.bot as any).chat.asked as Map<string, string>;
for (const c of list) for (const [forms, , adm] of c.forms) for (const f of forms) {
  t.advance(c.part === "igra" ? 2 * 3_600_000 : 5 * 60_000);
  if (c.part !== "igra") await t.msg(B, "привет всем", { peer_id: CHAT });
  t.vk.reset();
  asked.clear();
  if (c.part === "igra") await t.msg(A, f);
  else {
    const r = f.startsWith("Эль") || f.startsWith("/") ? f : `Эль, ${f}`;
    await t.msg(A, r, { peer_id: CHAT, reply_message: { from_id: B, id: 5, conversation_message_id: 5, text: "Сдал экзамен", peer_id: CHAT } });
  }
  const got = t.vk.sent(), key = asked.get(`${CHAT}:${A}`);
  if (key) { // спрашивают ли этот доступ с обычного участника на самом деле
    t.vk.reset();
    t.advance(5 * 60_000);
    await t.msg(C, /^(?:Эль|\/)/.test(f) ? f : `Эль, ${f}`, { peer_id: CHAT, reply_message: { from_id: B, id: 6, conversation_message_id: 6, text: "Сдал экзамен", peer_id: CHAT } });
    if (/только для администраторов|Нужен ранг|только админ/i.test(t.vk.sent().join(" ")) || adm) dost[norm(f)] = key;
  }
  otv[`${c.id}|${f}`] = [...(adm ? ["#admin"] : []), ...got];
}
Deno.writeTextFileSync(url("dostup.json"), JSON.stringify(dost, null, 1) + "\n");
Deno.writeTextFileSync(`${Deno.args[0]}/otvety-syroe.json`, JSON.stringify(otv, null, 1));
console.log(Object.keys(dost).length, "с доступом,", Object.keys(otv).length, "ответов");
Deno.exit(0);
