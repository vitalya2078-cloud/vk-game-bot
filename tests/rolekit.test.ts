// «+роль»: создать и выдать одним сообщением, готовые роли и наборы прав, отмена.
import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { ROLE_KEYS } from "../supabase/functions/eltar/person.ts";
import { KITS, parseKeys, SETS } from "../supabase/functions/eltar/rolekit.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";

const C = 2_000_000_095, A = 1, B = 11, D = 12;

Deno.test("готовые роли: названия разные, права настоящие, подписи влезают", () => {
  const l = KITS.flatMap((g) => g.l);
  assertEquals(new Set(l.map((x) => x[1])).size, l.length);
  for (const [b, n, k] of l) {
    assert(n.length <= 20 && b, n);
    for (const y of k.split(" ").filter(Boolean)) assert(ROLE_KEYS.includes(y), `${n}: ${y}`);
  }
  for (const [, k] of Object.values(SETS)) for (const y of k.split(" ").filter(Boolean)) assert(ROLE_KEYS.includes(y), y);
  assertEquals(parseKeys("созыв, заметки и награды"), ["call", "notes", "award"]);
  assertEquals(parseKeys("всё").length, ROLE_KEYS.length);
  assertThrows(() => parseKeys("мут"), Error, "по рангу");
  assertThrows(() => parseKeys("летать"), Error, "Не знаю права");
});

Deno.test("+роль: создать, выдать, поменять права, отменить, удалить", async () => {
  const t = await makeBot({ named: true, start: Date.now() });
  t.vk.chatAdmins = [A];
  const run = async (f: () => Promise<unknown>) => {
    t.vk.reset(); t.advance(3000); await f();
    const l = t.vk.calls.filter((c) => /^messages\.(send|edit)$/.test(c.method) && c.params.message), p: any = l.at(-1)?.params ?? {};
    const kb: any = typeof p.keyboard === "string" ? JSON.parse(p.keyboard) : p.keyboard;
    if (kb?.inline) for (const r of kb.buttons) assert(rowFits(r), JSON.stringify(r.map((b: any) => b.action.label)));
    keys = kb?.inline ? kb.buttons.flat().map((b: any) => ({ l: b.action.label, p: typeof b.action.payload === "string" ? JSON.parse(b.action.payload) : b.action.payload })) : [];
    return String(p.message ?? "");
  };
  let keys: { l: string; p: any }[] = [];
  const say = (u: number, w: string, to?: number) => run(() => t.msg(u, w, { peer_id: C, ...(to ? { reply_message: { from_id: to, text: "x" } } : {}) }));
  const tap = (u: number, w: string) => run(() => { const k = keys.find((x) => x.l.includes(w)); if (!k) throw new Error(`нет кнопки ${w}: ${keys.map((x) => x.l)}`); return t.press(u, k.p, C); });
  const rl = async (u: number) => (await t.store.chatMember(C, u)).ext?.rl ?? null, ro = async () => (await t.store.chat(C)).ext?.ro ?? {}, rights = async (id: string) => (await t.store.chat(C)).ext?.roles?.[id];
  for (const u of [A, B, D]) await say(u, "привет");

  // имя из готовых: права подставились, роль сразу у человека
  assertMatch(await say(A, "+роль диджей", B), /Роль создана и выдана\n\n🎧 Диджей: \[id11\|[^\]]+\]\nМожет: созыв, ивенты/);
  const id = Object.keys(await ro())[0];
  assertEquals(await rl(B), [id]);
  assertMatch(await tap(A, "Отменить"), /Отменено/);
  assertEquals([Object.keys(await ro()).length], [0]);

  // своё имя: предложит наборы прав
  assertMatch(await say(A, "+роль 🐱 Котовод", B), /🐱 Котовод[\s\S]*Прав не даёт[\s\S]*Выберите набор/);
  assertEquals(keys.length, 10);
  const cat = Object.keys(await ro())[0];
  await tap(B, "Тексты"); // обычный участник права не раздаёт
  assertEquals(await rights(cat), undefined);
  await say(A, "+роль Котовод", D);
  assertEquals(await rl(D), [cat]);
  await tap(A, "Права"); assertMatch(await tap(A, "Ивенты"), /Может: созыв, ивенты/);
  assertEquals(await rights(cat), ["call", "event"]);
  assertMatch(await say(A, "+роль Котовод: награды, заметки"), /Права роли обновлены[\s\S]*Может: заметки, награды/);
  assertMatch(await say(A, "+роль Судья ночи: бан"), /по рангу/);
  // забрать у одного и удалить совсем
  await say(A, "-роль котовод", D);
  assertEquals([await rl(D), await rl(B)], [null, [cat]]);
  assertMatch(await say(A, "-роль котовод"), /Удалить роль «Котовод»\?/);
  assertMatch(await tap(A, "Удалить"), /удалена/);
  assertEquals(Object.keys(await ro()).length, 0);

  // по темам
  assertMatch(await say(A, "+роль", B), /Новая роль[\s\S]*сразу получит \[id11/);
  for (const g of KITS) { await tap(A, g.n); assertEquals(keys.length, g.l.length + 1); await tap(A, "Темы"); }
  await tap(A, "Звания"); assertMatch(await tap(A, "Легенда"), /👑 Легенда: \[id11/);
  assertEquals((await rl(B))!.length, 1 + 0);
  // обычному участнику нельзя, в разговоре молчит
  assert(!/Роль создана/.test(await say(B, "+роль Король", D)));
  assertEquals(Object.keys(await ro()).length, 1);
  await t.db.close();
});
