// «Своё дело»: кроны без героя, работа, ферма, бизнес, имущество, вещи, базар, артель. И полгода игры на числах.
import { assert, assertEquals, assertMatch, assertNotMatch } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import * as d from "../supabase/functions/eltar/delo.ts";
import { seedRng } from "../supabase/functions/eltar/riddles.ts";
import { rowFits } from "../supabase/functions/eltar/vk.ts";

const A = 971, B = 972, C = 973, CHAT = 2_000_000_097, HOUR = 3_600_000, DAY = 24 * HOUR;
type T = Awaited<ReturnType<typeof makeBot>>;
const said = (t: T) => t.vk.calls.filter((c) => (c.method === "messages.send" || c.method === "messages.edit") && c.params.message).map((c) => c.params);
const snack = (t: T) => JSON.stringify(t.vk.calls.filter((c) => c.method === "messages.sendMessageEventAnswer").at(-1)?.params.event_data ?? "");
const kit = (t: T) => {
  const ok = () => {
    const x = said(t).at(-1)!, k = x.keyboard, r = (typeof k === "string" ? JSON.parse(k) : k)?.buttons ?? [];
    assert(r.length <= 6 && r.flat().length <= 10 && r.every((y: any) => rowFits(y)), JSON.stringify(r));
    assert(!/undefined|NaN|\[object|[–—]/.test(x.message), x.message);
    return x.message as string;
  };
  return {
    say: async (u: number, x: string, e = {}) => { t.advance(3000); t.vk.reset(); await t.msg(u, x, e); return said(t).length ? ok() : ""; },
    go: async (u: number, x: string, e: Record<string, unknown> = {}) => { t.advance(3000); t.vk.reset(); await t.press(u, x ? { a: "bzx", x, ...e } : { a: "bz" }); return said(t).length ? ok() : snack(t); },
    rich: (u: number, cash: number, data = "{}") => t.db.query(`insert into eltar.purse (user_id, cash, data) values ($1, $2, $3) on conflict (user_id) do update set cash = $2, data = eltar.purse.data || $3::jsonb, version = eltar.purse.version + 1`, [u, cash, data]),
    cash: async (u: number) => Number((await t.store.bzGet(u))?.cash),
  };
};

Deno.test("кошелёк: без героя кроны, с героем ещё золото и кристаллы; слова не ведут куда попало", async () => {
  const t = await makeBot(), k = kit(t);
  for (const w of ["баланс", "Баланс", "кошелёк", "деньги", "золото", "счёт", "кристаллы", "сколько у меня денег?"]) {
    const x = await k.say(A, w);
    assertMatch(x, /Ваш кошелёк[\s\S]*Кроны: 100[\s\S]*герой не нужен/, w);
  }
  await t.press(B, { a: "cls", c: "mage" });
  await t.msg(B, "Мира");
  assertMatch(await k.say(B, "баланс"), /Кроны: 100[\s\S]*Золото: \d+[\s\S]*Кристаллы: \d+[\s\S]*Руда/);
  assertNotMatch(await k.say(B, "бонус"), /Паёк/); // у героя это «Дар»
  assertMatch(await k.say(A, "бонус"), /Паёк: \+50/);
  await t.db.close();
});

Deno.test("смена, улов, паёк: пауза, предел в день, звания и новые работы", async () => {
  const t = await makeBot({ seed: 3 }), k = kit(t);
  assertMatch(await k.go(A, ""), /Начните со смены/);
  assertMatch(await k.go(A, "sh"), /Грузчик: \+\d+/);
  assertMatch(await k.go(A, "sh"), /следующая смена через/);
  assertMatch(await k.go(A, "fish"), /🎣/);
  assertMatch(await k.go(A, "fish"), /не клюёт/);
  await k.rich(A, 100, JSON.stringify({ n: 14, sk: { load: 9 } }));
  t.advance(HOUR);
  assertMatch(await k.go(A, "sh"), /подмастерье[\s\S]*Возчик/);
  assertMatch(await k.go(A, "jobS", { k: "trade" }), /нужно смен 320/);
  assertMatch(await k.go(A, "jobS", { k: "cart" }), /Теперь вы возчик/);
  await k.rich(A, 100, JSON.stringify({ sh: { t: 0, d: new Date(t.now() + 3 * HOUR).toISOString().slice(0, 10), n: 10 } }));
  assertMatch(await k.go(A, "sh"), /уже 10 смен/);
  assertMatch(await k.go(A, "all"), /Паёк: \+50[\s\S]*случай/);
  assertMatch(await k.go(A, "case"), /Случай дня/);
  const was = await k.cash(A);
  await k.go(A, "caseA", { n: 0 });
  assertEquals(await k.cash(A), was + 30);
  assertMatch(await k.go(A, "caseA", { n: 0 }), /уже решили/);
  t.advance(DAY);
  assertMatch(await k.go(A, "ra"), /Паёк: \+60[\s\S]*подряд: 2/);
  await t.db.close();
});

Deno.test("ферма, бизнес, управляющий, имущество: покупка, доход, предел часов, поездки и ремонт", async () => {
  const t = await makeBot({ seed: 5 }), k = kit(t);
  assertMatch(await k.go(A, "farmB", { k: "bed" }), /Не хватает крон/);
  await k.rich(A, 1_000_000);
  assertMatch(await k.go(A, "farmB", { k: "bed" }), /Грядка: готово/);
  for (let i = 0; i < 4; i++) await k.go(A, "farmB", { k: "bed" });
  assertMatch(await k.go(A, "farmB", { k: "bed" }), /больше 5 не поместится/);
  t.advance(100 * HOUR);
  const p = await t.store.bzGet(A), due = d.farmDue(p!.data, t.now());
  assert(due >= 80 && due <= 100, String(due)); // 10 в час, не больше 8 часов
  assertMatch(await k.go(A, "farmG"), new RegExp(`\\+${due}`));
  assertMatch(await k.go(A, "bizV", { k: "bake" }), /Цена: 5 000/);
  assertMatch(await k.go(A, "bizB", { k: "bake" }), /Открыто: Пекарня/);
  assertMatch(await k.go(A, "bizB", { k: "bake" }), /Новая ступень/);
  assertMatch(await k.go(A, "bizM", { k: "bake" }), /Управляющий приступил/);
  assertMatch(await k.go(A, "bizM", { k: "mill" }), /Сначала откройте/);
  t.advance(24 * HOUR);
  const b = d.bizDue((await t.store.bzGet(A))!.data, t.now()), full = 64 * 24 * 0.85;
  assert(b >= Math.floor(full) - 1 && b <= full * 1.2 + 1, String(b));
  await k.go(A, "biz");
  await k.go(A, "bizG");
  assertMatch(await k.go(A, "propB", { k: "wagon" }), /теперь ваше/);
  assertMatch(await k.go(A, "propB", { k: "wagon" }), /уже есть/);
  assertMatch(await k.go(A, "propT", { k: "wagon" }), /Счастливого пути/);
  assertMatch(await k.go(A, "propM", { k: "wagon" }), /Ещё в пути/);
  t.advance(4 * HOUR);
  assertMatch(await k.go(A, "propM", { k: "wagon" }), /выручкой: \+1\d\d/);
  assertMatch(await k.go(A, "propV", { k: "wagon" }), /Состояние: 90%/);
  assertMatch(await k.go(A, "propR", { k: "wagon" }), /Как новое/);
  await k.rich(A, 1_000_000, JSON.stringify({ pr: { wagon: { w: 20 } } }));
  assertMatch(await k.go(A, "propT", { k: "wagon" }), /пора чинить/);
  for (const x of d.PROPS) await k.go(A, "propV", { k: x.k });
  for (const x of ["prop", "bank", "pat", "top", "lav", "baz", "my", "poz", "job", "farm"]) await k.go(A, x);
  assertMatch(await k.go(A, "patG"), /Даров всего: 1/);
  await t.db.close();
});

Deno.test("казначей: проценты с пределом, половина, всё, своя сумма; лишнего не взять", async () => {
  const t = await makeBot(), k = kit(t);
  await k.rich(A, 1000);
  await k.go(A, "bankG", { n: 1 });
  assertEquals(await k.cash(A), 500);
  assertMatch(await k.say(A, "казначей положить 500"), /Положили 500/);
  t.advance(100 * DAY);
  assertMatch(await k.say(A, "казначей взять 5000"), /нет/);
  await k.go(A, "bankG", { n: 3 });
  assertEquals(await k.cash(A), 1080); // не больше десяти дней
  assertMatch(await k.go(A, "bankG", { n: 3 }), /Сундук пуст/);
  await t.db.close();
});

Deno.test("вещи и базар: купить, продать скупщику, выставить, выкупить, вернуть; кроны из воздуха не берутся", async () => {
  const t = await makeBot(), k = kit(t);
  await k.rich(A, 1000, JSON.stringify({ it: { amber: 2, pearl: 1 } }));
  await k.rich(B, 1000);
  assertMatch(await k.go(A, "it", { k: "amber" }), /Берег/);
  await k.go(A, "itS", { k: "amber" });
  assertEquals(await k.cash(A), 1075);
  assertMatch(await k.go(A, "itL", { k: "amber", n: 999 }), /уже не работает/);
  assertMatch(await k.go(A, "itL", { k: "amber", n: 100 }), /на базаре за 150/);
  assertMatch(await k.go(A, "itL", { k: "amber", n: 100 }), /нет/);
  assertEquals((await t.store.bzLots(B, t.now(), 9, 0)).length, 1);
  const id = (await t.store.bzLots(B, t.now(), 9, 0))[0].id;
  assertMatch(await k.go(B, "lot", { n: id }), /Ваше: 🟠 Янтарь/);
  assertMatch(await k.go(B, "lot", { n: id }), /уже забрали/);
  assertEquals([await k.cash(A), await k.cash(B)], [1210, 850]);
  assertMatch(await k.go(A, ""), /На базаре купили «Янтарь с мошкой»: \+135/);
  assertNotMatch(await k.go(A, ""), /На базаре купили/);
  await k.go(A, "itL", { k: "pearl", n: 150 });
  const [lot] = await t.store.bzLots(-A, t.now(), 9, 0);
  assertMatch(await k.go(B, "lot", { n: lot.id }), /Не хватает крон/);
  assertMatch(await k.go(B, "lotX", { n: lot.id }), /уже нет/); // чужое не снять
  t.advance(4 * DAY);
  await k.go(A, "");
  assertEquals(d.have((await t.store.bzGet(A))!.data, "pearl"), 1);
  for (const x of d.TOOLS) { await k.rich(B, 5000); await k.go(B, "shopB", { k: x.k }); }
  await k.go(B, "sh");
  assertEquals((await t.store.bzGet(B))!.data.use!.glove, 29);
  await k.rich(B, 9000, JSON.stringify({ it: Object.fromEntries([...d.RARE, ...d.TOOLS].map((x) => [x.k, 1])) }));
  for (let n = 0; n < 5; n++) await k.go(B, "poz", { n });
  await t.db.close();
});

Deno.test("амбар: цена дня, предел, сразу всегда полная цена", async () => {
  const t = await makeBot(), k = kit(t);
  assertMatch(await k.go(A, "barn"), /собирать нечего/);
  await k.rich(A, 0, JSON.stringify({ f: { bed: 5, hen: 2 }, ft: t.now() }));
  t.advance(8 * HOUR);
  const due = d.farmDue((await t.store.bzGet(A))!.data, t.now());
  assertMatch(await k.go(A, "barn"), new RegExp(`В амбар убрано: ${due}[\\s\\S]*Продать запас|В амбар убрано: ${due}`));
  assertEquals((await t.store.bzGet(A))!.data.gr, due);
  assertEquals(await k.cash(A), 0);
  await k.go(A, "barnS");
  assertEquals(await k.cash(A), Math.floor(due * d.cropPrice(t.now()) / 100));
  assertMatch(await k.go(A, "barnS"), /пусто/);
  await k.rich(A, 0, JSON.stringify({ gr: 72 * 20, ft: 0 }));
  assertMatch(await k.go(A, "barn"), /Амбар полон/);
  const l = Array.from({ length: 400 }, (_, i) => d.cropPrice(i * DAY));
  assert(Math.min(...l) === 70 && Math.max(...l) === 150);
  assert(Math.abs(l.reduce((a, b) => a + b) / 400 - 104) < 5);
  await t.db.close();
});

Deno.test("улучшение повозки: рейс дороже, три ступени, в пути нельзя", async () => {
  const t = await makeBot({ seed: 6 }), k = kit(t);
  await k.rich(A, 50_000, JSON.stringify({ pr: { wagon: { w: 100 } } }));
  const w0 = d.worth({ cash: 50_000, data: (await t.store.bzGet(A))!.data });
  assertMatch(await k.go(A, "propV", { k: "wagon" }), /кованые колёса[\s\S]*188 за 1 200/);
  for (const n of ["кованые", "крытый", "вторая"]) assertMatch(await k.go(A, "propU", { k: "wagon" }), new RegExp(n));
  assertMatch(await k.go(A, "propU", { k: "wagon" }), /уже некуда/);
  const p = (await t.store.bzGet(A))!;
  assertEquals(p.cash, 50_000 - 1200 - 2400 - 3600);
  assertEquals(d.worth(p), w0);
  await k.go(A, "propT", { k: "wagon" });
  assertMatch(await k.go(A, "propU", { k: "wagon" }), /дождитесь/);
  t.advance(4 * HOUR);
  const pay = Number((await k.go(A, "propM", { k: "wagon" })).match(/\+(\d+)/)![1]);
  assert(pay >= 235 && pay <= 290 * 1.25, String(pay));
  await t.db.close();
});

Deno.test("заявки: кроны в залоге, вещь отдают один раз, снятие и срок возвращают всё", async () => {
  const t = await makeBot(), k = kit(t);
  await k.rich(A, 1000);
  await k.rich(B, 0, JSON.stringify({ it: { amber: 1 } }));
  assertMatch(await k.go(A, "askN"), /Берег/);
  assertMatch(await k.go(A, "askN", { k: "amber" }), /Янтарь/);
  assertMatch(await k.go(A, "askP", { k: "amber", n: 130 }), /Заявка висит/);
  assertEquals(await k.cash(A), 805);
  assertMatch(await k.go(A, "askP", { k: "pearl", n: 100 }), /Не хватает крон/);
  assertMatch(await k.go(A, "askP", { k: "glove", n: 100 }), /уже не работает/);
  assertMatch(await k.go(B, "ask"), /Янтарь.*195.*есть у вас/);
  assertMatch(await k.go(B, "it", { k: "amber" }), /ищут и дают 195/);
  const [a] = await t.store.bzAsks(B, null, t.now(), 9, 0);
  assertMatch(await k.go(A, "askS", { n: a.id }), /уже закрыли/); // свою не закрыть
  assertMatch(await k.go(C, "askS", { n: a.id }), /пока нет/);
  assertMatch(await k.go(B, "askS", { n: a.id }), /\+176/);
  assertMatch(await k.go(B, "askS", { n: a.id }), /уже закрыли/);
  assertEquals([await k.cash(A), await k.cash(B)], [805, 176]);
  assertEquals([d.have((await t.store.bzGet(A))!.data, "amber"), d.have((await t.store.bzGet(B))!.data, "amber")], [1, 0]);
  assertMatch(await k.go(A, ""), /По вашей заявке принесли «Янтарь/);
  for (const x of ["shell", "globe", "penny"]) await k.go(A, "askP", { k: x, n: 100 });
  assertMatch(await k.go(A, "askP", { k: "shell", n: 100 }), /уже 3 заявки/);
  const mine = await t.store.bzAsks(-A, null, t.now(), 9, 0);
  assertMatch(await k.go(B, "askX", { n: mine[0].id }), /уже нет/);
  assertMatch(await k.go(A, "askX", { n: mine[0].id }), /кроны вернулись/);
  t.advance(4 * DAY);
  await k.go(A, "");
  assertEquals(await k.cash(A), 805);
  await t.db.close();
});

Deno.test("деревушка: жители приносят кроны, мастера строят за кроны и не берут лишнего", async () => {
  const t = await makeBot(), k = kit(t), z = (x: string, e = {}) => { t.advance(3000); t.vk.reset(); return t.press(A, { a: "zx", x, ...e }).then(() => String(said(t).at(-1)?.message ?? snack(t))); };
  await z("vl");
  assertMatch(await z("vlG"), /Жители принесли крон: 6/);
  assertEquals(await k.cash(A), 106);
  await z("vlB", { i: 1, n: 1 });
  const x = await z("vlB", { i: 2, n: 1 });
  assertMatch(x, /нанять мастеров/);
  const c = Number(x.match(/возьмут ([\d ]+) /)![1].replace(/ /g, ""));
  assertMatch(await z("vlH", { i: 2, n: 1, c }), /Не хватает крон/);
  await k.rich(A, 5000);
  await z("vlH", { i: 2, n: 1, c: 40 });
  assertEquals(await k.cash(A), 5000);
  assertMatch(await z("vlH", { i: 2, n: 1, c }), /Новый житель/);
  assertEquals(await k.cash(A), 5000 - c);
  await z("vlH", { i: 2, n: 1, c });
  assertEquals(await k.cash(A), 5000 - c);
  await t.db.close();
});

Deno.test("беседа: короткие ответы без кнопок, болтовне не мешает, передача с пределами, выключатель", async () => {
  const t = await makeBot({ seed: 2 }), k = kit(t), at = { peer_id: CHAT };
  t.vk.chatAdmins = [C];
  t.bot.strict = true;
  await t.bot.chat.extra.setExt(CHAT, { told: true });
  assertMatch(await k.say(A, "улов", at), /🎣/);
  assertMatch(await k.say(A, "фарма", at), /клюёт/);
  assertEquals(said(t).at(-1)!.keyboard, undefined);
  for (const w of ["деньги", "работа", "бонус", "ферма у бабушки"]) assertEquals(await k.say(B, w, at), "", w);
  assertMatch(await k.say(B, "ферма", at), /Ферма/);
  assertMatch(await k.say(A, "Эль, баланс", at), /Кроны[\s\S]*Искры/);
  assertMatch(await k.say(A, "кошелёк", at), /Кроны/);
  assertMatch(await k.say(A, "Эль, бонус", at), /Паёк/);
  // разделы открываются здесь же, кнопки слушаются только того, кто позвал
  for (const [w, re] of [["ферма", /🌾 Ферма[\s\S]*👆 Кнопки для/], ["бизнес", /🏭 Бизнес/], ["имущество", /🏡 Имущество/], ["пожитки", /🧺/], ["казначей", /🏦 Казначей/], ["базар", /🏪 Базар/], ["работа", /🧰 Работа/], ["своё дело", /💼 Своё дело/]] as const) {
    assertMatch(await k.say(A, `Эль, ${w}`, at), re, w);
    assert(kbPayloads(said(t).at(-1)!).every((p) => p.o === A), w);
  }
  const press = async (u: number, p: Record<string, unknown>) => { t.advance(3000); t.vk.reset(); await t.press(u, p, CHAT); return String(said(t).at(-1)?.message ?? snack(t)); };
  await k.rich(A, 1000);
  assertMatch(await press(A, { a: "bzx", x: "farmB", k: d.FARM[0].k, o: A }), /готово, доход пошёл/);
  assertMatch(await press(B, { a: "bzx", x: "farmB", k: d.FARM[0].k, o: A }), /не ваша кнопка/);
  assertMatch(await press(A, { a: "bz", o: A }), /💼 Своё дело/);
  assertMatch(await k.say(A, "казначей положить 100", at), /Положили 100/);
  assertMatch(await k.say(A, "на смену", at), /Заказ беседы: 1 из 40/);
  assertMatch(await k.say(A, "топ богачей", at), /Богачи беседы[\s\S]*🥇/);
  const reply = { peer_id: CHAT, reply_message: { from_id: B, conversation_message_id: 5 } };
  assertMatch(await k.say(A, "передать 100 крон", reply), /после 20 смен/);
  await k.rich(A, 10_000, JSON.stringify({ n: 25 }));
  assertMatch(await k.say(A, "передать 1500 крон", reply), /передаёт/);
  assertEquals([await k.cash(A), await k.cash(B)], [10_000 - 1575, 1600]);
  assertMatch(await k.say(A, "передать 1500 крон", reply), /осталось 500/);
  assertMatch(await k.say(A, "передать 100 крон", at), /Кому/);
  assertMatch(await k.say(A, "артель вложить 5000", at), /1 уровня/);
  assertMatch(await k.say(A, "Эль, артель", at), /Уровень: 1 из 5[\s\S]*3%/);
  assertMatch(await k.say(B, "артель вложить 99999", at), /Не хватает/);
  await t.bot.chat.extra.setExt(CHAT, { dl: false });
  assertMatch(await k.say(A, "улов", at), /выключили/);
  assertNotMatch(await k.say(B, "Эль, своё дело вкл", at), /снова работает/);
  assertMatch(await k.say(C, "Эль, своё дело вкл", at), /снова работает/);
  assertMatch(await k.say(A, "улов", at), /клюёт/);
  assertMatch(await k.say(A, "профиль", at), /💼 .+💰/);
  await t.db.close();
});

Deno.test("заказ недели: платят один раз и только тем, кто вышел трижды", async () => {
  const t = await makeBot();
  for (const u of [A, B, C]) await t.store.bzSave(u, 0, 0, {}, -1);
  const r = [];
  for (const u of [A, A, A, B, B, B, C]) r.push(await t.store.artelShift(CHAT, u, 5, 7, 150, 3));
  assertEquals(r.map((x) => x.fresh), [false, false, false, false, false, false, true]);
  assertEquals(r.at(-1)!.who, 2);
  assert(!(await t.store.artelShift(CHAT, C, 5, 7, 150, 3)).fresh);
  assertEquals(await Promise.all([A, B, C].map(async (u) => Number((await t.store.bzGet(u))!.cash))), [150, 150, 0]);
  assertEquals((await t.store.artelShift(CHAT, C, 6, 7, 150, 3)).n, 1);
  assertEquals((await t.store.artel(CHAT, A, 5)).done, false); // неделя сменилась
  // двое сразу: ничего не теряется
  const x = (await t.store.bzGet(A))!;
  assert(await t.store.bzSave(A, 10, 10, {}, x.version));
  assert(!(await t.store.bzSave(A, 99, 99, {}, x.version)));
  await t.db.close();
});

Deno.test("полгода игры: первые дела на первой неделе, к концу суммы остаются в миллионах", () => {
  for (const [visits, soon] of [[[9, 20], 21], [[8, 12, 17, 22], 14]] as [number[], number][]) {
    const rng = seedRng(7), p: d.Purse = { cash: d.D.start, data: {} }, t0 = Date.UTC(2027, 0, 5) - 3 * HOUR;
    let first = 0;
    for (let day = 0; day < 180; day++) {
      for (const h of visits) {
        const now = t0 + day * DAY + h * HOUR, can = (f: () => unknown) => { try { f(); return true; } catch { return false; } };
        p.data.job = d.JOBS.findLast((j) => (p.data.n ?? 0) >= j.need)!.k;
        can(() => d.shift(p, now, rng));
        can(() => d.fish(p, now, rng));
        can(() => d.ration(p, now));
        can(() => d.decide(p, A, false, now, rng));
        d.reapFarm(p, now);
        d.reapBiz(p, now);
        for (const x of d.PROPS) if (x.go) { can(() => d.meet(p, x.k, now, rng)); can(() => { if (p.cash > 3 * d.levelCost(x, p.data.pr![x.k].l ?? 0)) d.upgrade(p, x.k); }); if ((p.data.pr?.[x.k]?.w ?? 100) <= 30) can(() => d.repair(p, x.k, now)); can(() => d.trip(p, x.k, now)); }
        for (let g = 0; g < 8; g++) if (![...d.BIZ.map((x) => () => d.buyBiz(p, x.k, now)), ...d.PROPS.map((x) => () => d.buyProp(p, x.k, now)), ...[...d.FARM].reverse().map((x) => () => d.buyFarm(p, x.k, now))].some(can)) break;
        assert(p.cash >= 0 && Number.isInteger(p.cash));
        if (!first && p.data.b) first = day + 1;
      }
    }
    assert(first > 0 && first <= soon, `первое дело: день ${first}`);
    const w = d.worth(p);
    assert(w > 300_000 && w < 60_000_000, String(w));
  }
});

Deno.test("своё дело: кнопка сайта и слово «дело» открывают его сразу, даже без героя", async () => {
  const t = await makeBot({ seed: 3 });
  for (const [u, text, extra] of [[7701, "Начать", { ref: "delo" }], [7702, "дело", {}]] as const) {
    t.vk.reset();
    await t.msg(u, text, extra);
    assertMatch(JSON.stringify(t.vk.calls), /Кроны: 100/);
  }
});
