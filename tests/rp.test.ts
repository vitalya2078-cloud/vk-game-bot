// РП-действия: полнота списка, тексты, ответ и пересылка, падежи, всех, себя, бота, отключение, вкладки.
import { assert, assertEquals, assertMatch, assertNotMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot } from "./harness.ts";
import { RP_HOT_LIST, RP_LIST, rpBare, RP_TABS, rpFind, rpParse, rpView } from "../supabase/functions/eltar/rp.ts";
import { RP_ALSO, RP_SAME } from "../supabase/functions/eltar/rptext3.ts";
import { SWEAR_RE } from "../supabase/functions/eltar/meta.ts";
import { words } from "../docs/gaid/slova.ts";
import { habit } from "../supabase/functions/eltar/habit.ts";

const CHAT = 2_000_000_091, A = 601, B = 602, C = 603;
type T = Awaited<ReturnType<typeof makeBot>>;
const say = (t: T, from: number, text: string, extra: Record<string, unknown> = {}) => t.msg(from, text, { peer_id: CHAT, ...extra });
const reply = (id: number) => ({ reply_message: { from_id: id } });
const last = (t: T) => String(t.vk.last().message);
const sent = (t: T) => t.vk.calls.filter((c) => c.method === "messages.send").length;

Deno.test("рп: весь список со снимков владельца на месте", () => {
  const need = `Обнять|Поцеловать|Пнуть|Кусь|Укусить|Щечки|Погладить|Уебать|Ударить|Отшлепать|Убить|Переебать|Рамен|Покормить|Воскресить|Сварить|Котел|Благословить|Удачи|Сердце|Подножка|Трусики|Лизь|Лизнуть|Ручки|На Ручки|Тьмок|Чмок|Поклон|Дать пять|Пять|Пятюня|Закопать|Похоронить|Связать|Украсть|Похитить|Выкрасть|Торт|Тортик|Ножки|Лечь на Ножки|Пледик|Плед|Накрыть|Уложить|Спать|Чай|Чайку|Кофе|Кофейку|Пиво|Пивко|Свидание|Свиданка|Букет|Букетик|Проклясть|Прижать|Арест|Арестовать|Дурка|Вызвать Дурку|Пожать Руку|Респект|Щелбан|Дать щелбан|Полапать|Облапать|Выбросить|Мусорка|Отравить|Яд|Сесть на коленки|Мороженое|Испугать|Бу|Уточка|Съесть|Заплатить|Дать Денег|Выносить Мозг|Тюрьма|Танец|Сюрприз|Ущипнуть|Обидеться|Зарезать|Сдать на органы|Конфеты|Лекарство|Продать|Кинуть на Кровать|Сигарета|Подвал|Сжечь|Раздеть|Колечко|Ударить Словарем|Вино|Сбежать|Такси|Подарок|Душ|Ванна|Школа|Свеча|Взять за руку|Кот|Прочитать Сказку|Похлопать по Плечу|Кинуть в Сугроб|Кинуть Снежок`.split("|");
  for (const w of [...need]) assertEquals(rpFind(w)?.rest, "", w);
  assert(RP_LIST.length >= 600, String(RP_LIST.length));
});

Deno.test("рп: слова не повторяются, тексты чистые, вкладки влезают", () => {
  const seen = new Set<string>();
  for (const a of RP_LIST) {
    for (const w of new Set(a.words.map((x) => x.replace(/ё/g, "е")))) { assert(!seen.has(w), `повтор: ${w}`); seen.add(w); }
    assert(a.to.length >= 1, a.words[0]);
    for (const t of [...a.to, ...a.solo]) {
      assert(t.startsWith("@ "), t);
      assertEquals(t.split("@").length, 2, t);
      assertNotMatch(t.replace(/#[gdip]?(?![a-z])/g, ""), /[—–#a-z|]/i, t);
      assert(!SWEAR_RE.test(t), t);
    }
  }
  for (const [k, p] of [...RP_TABS.map((x) => x[0]), "", "hot", "own"].flatMap((x) => [0, 1, 2, 3, 4, 5].map((i) => [x, i] as const))) {
    const v = rpView(k, true, p);
    assert(v.text.length < 2000, `${k}: ${v.text.length}`);
    assert(!SWEAR_RE.test(v.text), k);
    const kb = JSON.parse(typeof v.kb === "string" ? v.kb : JSON.stringify(v.kb));
    assert(kb.buttons.length <= 6 && kb.buttons.flat().length <= 10);
  }
});

Deno.test("рп: ответ, пересылка нескольких, упоминание, всех, себя, бота", async () => {
  const t = await makeBot();
  await say(t, A, "Рп Обнять", reply(B));
  assertMatch(last(t), /^🤗 \[id601\|Игрок601\] .*\[id602\|Игрок602\]/);
  await say(t, A, "рп торт", { fwd_messages: [{ from_id: B }, { from_id: C }, { from_id: B }] });
  assertMatch(last(t), /\[id602\|Игрок602\] и \[id603\|Игрок603\]/);
  await say(t, A, "рп погладить [id602|@vasya] с праздником!");
  assertMatch(last(t), /Игрок602[^]*💬 «с праздником!»/);
  await say(t, A, "рп обнять всех");
  assertMatch(last(t), /всю беседу/);
  await say(t, A, "рп обнять всех с пятницей", reply(B));
  assertMatch(last(t), /всю беседу[^]*💬 «с пятницей»/);
  assertNotMatch(last(t), /Игрок602/);
  await say(t, A, "рп поцеловать", reply(A));
  assertMatch(last(t), /себя/);
  await say(t, A, "рп щелбан", reply(-1));
  assertMatch(last(t), /Летописцу|\[club\d+\|Группа/);
  await say(t, A, "рп танец");
  assertMatch(last(t), /^🕺/);
  await say(t, A, "рп случайно", reply(B));
  assertMatch(last(t), /Игрок602/);
  await say(t, A, "рп похвалить @all [club1|x]", reply(B));
  assertNotMatch(last(t), /@all|\*all/);
  await t.db.close();
});

Deno.test("рп: каждое действие отвечает, все подстановки раскрыты", async () => {
  const t = await makeBot();
  for (const a of RP_LIST) {
    const v = await t.bot.chat.rp.command({ from_id: A, peer_id: CHAT, text: "", reply_message: { from_id: B } } as never, `рп ${a.words[0]}`, true);
    assertNotMatch(v!.text, /undefined|@|#/, a.words[0]);
    assertMatch(v!.text, /Игрок601/, a.words[0]);
  }
  await t.db.close();
});

Deno.test("рп: без цели, опечатка, обычный разговор, личка, отключение, вкладки", async () => {
  const t = await makeBot();
  await say(t, A, "рп обнятт", reply(B));
  assertMatch(last(t), /рп обнять/);
  await say(t, A, "рп ударить");
  assertMatch(last(t), /Кого\? Ответьте на сообщение или перешлите/);
  let n = sent(t);
  await say(t, A, "вызвать врача завтра надо");
  await say(t, A, "торт был вкусный", reply(B));
  assertEquals(sent(t), n, "без «рп» в разговор не лезем");
  await say(t, A, "рп");
  assertMatch(last(t), /РП-действия: \d+/);
  await t.press(A, { a: "rpl", t: "snow" }, CHAT, t.vk.cmid);
  assertMatch(String((t.vk.last("messages.edit") ?? t.vk.last()).message), /🎉 Магия/);
  assert(kbPayloads(t.vk.last("messages.edit") ?? t.vk.last()).some((p) => p.a === "rpl"));
  t.vk.chatAdmins = [A];
  await say(t, A, "отключить команду рп раздеть");
  n = sent(t);
  await say(t, B, "рп раздеть", reply(C));
  assertEquals(sent(t), n);
  await say(t, A, "отключить команду рп уебать");
  await say(t, B, "рп ударить", reply(C));
  assertMatch(last(t), /отключ/);
  await t.msg(B, "рп обнять");
  assertMatch(last(t), /работают в беседах/);
  await t.db.close();
});

Deno.test("рп 18: включено сразу, выключает админ, слова меняют смысл, отказ участника, тексты", async () => {
  const seen = new Set<string>();
  for (const a of RP_HOT_LIST) {
    for (const w of new Set(a.words.map((x) => x.replace(/ё/g, "е")))) { assert(!seen.has(w), `повтор: ${w}`); seen.add(w); }
    assert(a.to.length >= 1, a.words[0]);
    for (const x of [...a.to, ...a.solo]) {
      assert(x.startsWith("@ ") && x.split("@").length === 2, x);
      assertNotMatch(x.replace(/#[gdip]?(?![a-z])/g, ""), /[—–#a-z|]/i, x);
    }
  }
  const t = await makeBot();
  t.vk.chatAdmins = [A];
  await say(t, B, "рп засос", reply(C));
  assertMatch(last(t), /^💋/, "по умолчанию раздел работает");
  await say(t, B, "рп");
  assert(kbPayloads(t.vk.last()).some((p) => p.t === "hot"), "кнопка раздела видна сразу");
  await say(t, B, "рп 18 выкл");
  assertNotMatch(last(t), /18\+ выключен/);
  await say(t, A, "рп 18 выкл");
  await say(t, B, "рп засос", reply(C));
  assertMatch(last(t), /18\+ в этой беседе выключен/);
  await say(t, B, "рп раздеть", reply(C));
  assertMatch(last(t), /^🧥/, "без раздела - обычная шутка");
  await say(t, B, "рп 18 вкл");
  assertNotMatch(last(t), /включён/);
  await say(t, A, "рп 18 вкл");
  assertMatch(last(t), /включён/);
  for (const w of ["раздеть", "полапать", "трусики", "засос"]) {
    await say(t, B, `рп ${w}`, reply(C));
    assertEquals(last(t).split(" ")[0], rpFind(w, true)!.act.emoji);
    assertEquals(rpFind(w, true)!.act.group, "hot");
    assertMatch(last(t), /Игрок603/);
  }
  await say(t, B, "рп 18 случайно", reply(C));
  assertMatch(last(t), /Игрок603/);
  await say(t, B, "рп 18");
  assertMatch(last(t), /Только для взрослых/);
  assertEquals(kbPayloads(t.vk.last()).at(-1), { a: "rpl", t: "", o: B });
  await say(t, B, "рп");
  assert(kbPayloads(t.vk.last()).some((p) => p.t === "hot"));
  await say(t, B, "рп засос всех");
  assertMatch(last(t), /кого-то одного/);
  await say(t, C, "рп 18 без меня");
  await say(t, B, "рп засос", reply(C));
  assertMatch(last(t), /не участвует/);
  await say(t, C, "рп 18 со мной");
  await say(t, B, "рп засос", reply(C));
  assertMatch(last(t), /^💋/);
  await say(t, A, "рп 18 выкл");
  await say(t, B, "рп 18");
  assertMatch(last(t), /выключен/);
  assert(rpView("hot", true).text.length < 2500);
  await t.db.close();
});

Deno.test("рп: свои команды - создание, права, фильтры, удаление, жалобы", async () => {
  const t = await makeBot({ admins: [900], owner: 900 });
  t.vk.chatAdmins = [A];
  await say(t, B, "рп создать подкинуть = (кто) подкидывает (кого) до потолка");
  assertMatch(last(t), /для администраторов/);
  await say(t, A, "рп создать 🎈 Подкинуть = (кто) подкидывает (кого) до потолка. У (чей) шапка слетела, рад не рад");
  assertMatch(last(t), /Готово: «рп подкинуть»/);
  await say(t, B, "рп подкинуть за победу", reply(C));
  assertMatch(last(t), /^🎈 \[id602\|Игрок602\] подкидывает \[id603\|Игрок603\] до потолка[^]*💬 «за победу»/);
  await say(t, B, "рп свои");
  assertMatch(last(t), /🎈 подкинуть/);
  await say(t, A, "рп создать подкинуть = (кто) машет рукой");
  assertMatch(last(t), /уже есть/);
  for (const bad of ["обнять = (кто) машет", "топ = (кто) машет", "абв = (кто) зовёт на site.ru", "абв = [id1|Павел] привет", "абв = (кто) бля что", "абв без знака", "я = (кто) машет"]) assertThrows(() => rpParse(bad), Error);
  assertEquals(rpParse("абв = @all машет {кому} и *id5").body, "@ all машет #d и id5");
  await say(t, A, "рп создавать всем");
  await say(t, B, "рп создать сплясать = пляшет до утра");
  assertMatch(last(t), /Игрок602\] пляшет до утра/);
  await say(t, C, "рп удалить сплясать");
  assertMatch(last(t), /для администраторов/);
  await say(t, B, "рп удалить сплясать");
  assertMatch(last(t), /удалена/);
  for (const u of [B, B, C]) await say(t, u, "рп жалоба подкинуть");
  const rep = t.vk.calls.filter((c) => c.method === "messages.send" && /Жалоба на РП/.test(String(c.params.message)));
  assertEquals(rep.length, 1);
  await say(t, A, "рп жалоба подкинуть");
  assertMatch(last(t), /скрыта|Жалоба/);
  await say(t, B, "рп подкинуть", reply(C));
  assertMatch(last(t), /скрыли по жалобам/);
  const id = String(rep[0].params.message).match(/adm-rpdel (\d+)/)![1];
  await t.msg(900, `adm-rpdel ${id}`);
  assertMatch(last(t), /удалена/);
  await t.db.close();
});

Deno.test("рп: кнопки «в ответ» и «увернуться», счётчики, топ, поиск", async () => {
  const t = await makeBot();
  t.vk.chatAdmins = [A];
  await say(t, A, "рп обнять держись", reply(B));
  const line1 = last(t), kb = kbPayloads(t.vk.last()), cm = t.vk.cmid;
  assertEquals(kb.length, 2);
  assert(kb.every((p) => JSON.stringify(p).length < 255));
  await t.press(C, kb[0], CHAT, cm);
  assertMatch(JSON.stringify(t.vk.last("messages.sendMessageEventAnswer")), /не для вас/);
  await t.press(B, kb[0], CHAT, cm);
  const ed = String(t.vk.last("messages.edit").message);
  assert(ed.startsWith(line1), ed);
  assertMatch(ed, /↩ 🤗 \[id602[^]*\[id601/);
  assertEquals(kbPayloads(t.vk.last("messages.edit")).length, 0);
  await say(t, A, "рп щелбан", reply(B));
  await t.press(B, kbPayloads(t.vk.last())[1], CHAT, t.vk.cmid);
  assertMatch(String(t.vk.last("messages.edit").message), /\n💨 \[id602/);
  for (let i = 0; i < 9; i++) await say(t, A, "рп обнять", reply(B));
  assertMatch(last(t), /Уже 10-й раз/);
  await say(t, A, "рп счёт", reply(B));
  assertMatch(last(t), /\[id601\|Игрок601\] → \[id602\|Игрок602\]: 11[^]*обнять: 10[^]*\[id602\|Игрок602\] → \[id601\|Игрок601\]: 1/);
  await say(t, A, "рп топ");
  assertMatch(last(t), /РП-неделя беседы: 12[^]*обнять: 11[^]*🥇 \[id601\|Игрок601\]: 11[^]*Пары недели:\n🥇 \[id601\|Игрок601\] и \[id602\|Игрок602\]: 12/);
  await say(t, A, "рп мои");
  assertMatch(last(t), /Сделано: 11[^]*Любимые:\n🤗 обнять: 10/);
  await say(t, A, "рп найти кот");
  assertMatch(last(t), /нашлось \d+[^]*кот/);
  await say(t, A, "рп кнопки выкл");
  await say(t, A, "рп обнять", reply(B));
  assertEquals(kbPayloads(t.vk.last()).length, 0);
  await t.db.close();
});

Deno.test("рп найти: только с начала слова", async () => {
  const t = await makeBot();
  await say(t, A, "рп найти кот");
  assertMatch(last(t), /🐈 кот/);
  assertNotMatch(last(t), /скотч|апперкот|щекотать|казнить/);
  await say(t, A, "рп найти торт");
  assertMatch(last(t), /торт в лицо/);
  assertNotMatch(last(t), /сортир|портной/);
  await t.db.close();
});

Deno.test("рп без приписки: ответом и пересылкой, разговор и чужие команды не трогает", async () => {
  const cmd = new Set([...words().chat.flat(), ...words().game.flat()].map((w) => w.toLowerCase().replace(/ё/g, "е")));
  const clash = [...RP_LIST, ...RP_HOT_LIST].flatMap((a) => a.words).filter((w) => rpBare(w, true) && (cmd.has(w.toLowerCase().replace(/ё/g, "е")) || habit(w) !== w));
  assertEquals(clash, []);
  for (const s of ["привет", "не знаю", "обнять бы тебя", "обнять?", "торт вкусный был", "спокойной ночи?", "доброе утро уже было вчера и позавчера", "турнир", "ударить надо было раньше"]) assert(!rpBare(s, true), s);
  for (const s of ["Спокойной ночи", "спокойной ночи)", "Споки ноки 😴", "сладких снов, солнышко", "Доброе утро!", "приятного аппетита", "добрый вечер", "удачи", "с днём рождения!", "Обнять", "обнять с праздником!", "торт", "кусь", "щелбан", "дать пять"]) assert(rpBare(s, true), s);
  const t = await makeBot(), n = () => t.vk.out().length;
  t.vk.chatAdmins = [A];
  t.vk.members = [{ id: B }, { id: C }];
  await say(t, A, "обнять", reply(B));
  assertMatch(last(t), /^🤗 \[id601\|Игрок601\] .*\[id602\|Игрок602\]/);
  await say(t, A, "торт", { fwd_messages: [{ from_id: B }, { from_id: C }] });
  assertMatch(last(t), /\[id602\|Игрок602\] и \[id603\|Игрок603\]/);
  await say(t, A, "засос", reply(B));
  let k = n();
  assertMatch(last(t), /id602/);
  await say(t, A, "обнять");
  await say(t, A, "торт", reply(-1));
  await say(t, A, "привет", reply(B));
  assertEquals(n(), k);
  await say(t, A, "рп 18 выкл");
  k = n();
  await say(t, A, "засос", reply(B));
  assertEquals(n(), k, "18+ выключен");
  await say(t, A, "рп без приписки выкл");
  k = n();
  await say(t, A, "обнять", reply(B));
  assertEquals(n(), k);
  await say(t, A, "рп обнять", reply(B));
  assert(n() > k);
  await t.db.close();
});

Deno.test("рп: гадости отвечают шуткой, а слова из разговора без «рп» молчат", async () => {
  const t = await makeBot({ admins: [A] });
  t.vk.chatAdmins = [A];
  for (const w of ["обосрать", "обоссать", "унизить", "опозорить", "плюнуть в чай", "смыть в унитаз"]) {
    const n = sent(t);
    await say(t, B, w, reply(C));
    assert(sent(t) > n && /Игрок60[23]/.test(last(t)), w);
  }
  for (const w of ["обосраться", "помои", "зассал", "какашка", "унизить меня хочешь?"]) { const n = sent(t); await say(t, B, w, reply(C)); assertEquals(sent(t), n, w); }
  await say(t, B, "рп какашка", reply(C));
  assertMatch(last(t), /Игрок603/);
  for (let i = 0; i < 6; i++) { await say(t, B, "рп случайно", reply(C)); assert(!RP_LIST.some((a) => a.group === "rude" && a.emoji === "💩" && last(t).startsWith("💩")), last(t)); }
  await say(t, C, "рп 18 без меня");
  await say(t, B, "опозорить", reply(C));
  assertMatch(last(t), /не участвует в грубых шутках/);
  await say(t, C, "рп 18 со мной");
  await say(t, A, "рп 18 выкл");
  const off = sent(t);
  await say(t, B, "опозорить", reply(C));
  assertEquals(sent(t), off, last(t));
  await say(t, B, "рп опозорить", reply(C));
  assertMatch(last(t), /Раздел 18\+ в этой беседе выключен/);
  assertNotMatch(JSON.stringify(rpView("", false).kb), /Гадости/);
  assertNotMatch(rpView("rude", false).text, /опозорить/);
  await say(t, A, "рп 18 вкл");
  await say(t, C, "не трогать меня унизить");
  const n = sent(t);
  await say(t, B, "унизить", reply(C));
  assert(sent(t) === n || !/^🤏/.test(last(t)), last(t));
  await t.db.close();
});
Deno.test("рп: привычные слова из других ботов; грубое узнаём, но отвечаем своим текстом", async () => {
  for (const w of ["потрогать", "поцелуй в шею", "спрятаться", "поднять на руки", "отругать", "напоить", "покраснеть", "сводить в ресторан", "показать попку", "сделать массаж"]) assertEquals(rpFind(w)?.rest, "", w);
  for (const [w, list] of Object.entries(RP_ALSO)) for (const a of [w, ...list.split("|")]) assertEquals(rpFind(a, true)?.rest, "", a);
  const seen = new Set<string>();
  for (const a of RP_HOT_LIST) for (const w of new Set(a.words.map((x) => x.replace(/ё/g, "е")))) { assert(!seen.has(w), `повтор 18+: ${w}`); seen.add(w); }
  const shown = JSON.stringify(RP_HOT_LIST);
  for (const w of ["минет", "\"секс\"", "трахать", "анал", "кончить", "порно", "член"]) assert(!shown.includes(w), w);
  const t = await makeBot({ admins: [A] });
  t.vk.chatAdmins = [A];
  await say(t, B, "поднять на руки", reply(C));
  assertMatch(last(t), /Игрок602.*Игрок603/);
  let n = sent(t);
  await say(t, B, "секс", reply(C)); // слово в разговоре
  assertEquals(sent(t), n);
  await say(t, B, "рп сделать красивый торт", reply(C));
  assertMatch(last(t), /Может быть, «рп торт»/);
  await say(t, B, "рп сделатл", reply(C));
  assertNotMatch(last(t), /сбежать/);
  n = sent(t);
  await say(t, B, "подарить слона", reply(C));
  assertEquals(sent(t), n);
  await say(t, B, "подарить конфеты", reply(C));
  assertNotMatch(last(t), /кристалл/);
  await say(t, A, "рп 18 выкл");
  n = sent(t);
  await say(t, B, "потрогать за грудь", reply(C));
  assert(sent(t) === n || !/Игрок603/.test(last(t)));
  await t.db.close();
});

Deno.test("рп предложить: любой участник, на проверку владельцу; Эль здоровается", async () => {
  const t = await makeBot({ owner: 900 });
  await say(t, 900, "привет");
  await say(t, B, "рп предложить");
  assertMatch(last(t), /Предлагать может любой/);
  await say(t, B, "рп предложить жужелица = (кто) сажает на (кого) жужелицу");
  assertMatch(last(t), /«рп жужелица» отправлено на проверку/);
  assert(t.vk.calls.some((c) => c.method === "messages.send" && Number(c.params.peer_id) === 900 && /рп жужелица/.test(String(c.params.message))));
  for (const [w, re] of [["Эль, привет", /^🧠/], ["Эль, доброе утро!", /^🧠/], ["Эль, спокойной ночи", /^🧠/], ["Эль, как дела?", /^🧠/], ["Эль, спасибо", /^🧠/]] as const) { await say(t, C, w); assertMatch(last(t), re, w); }
  const n = sent(t);
  await say(t, C, "доброе утро");
  assertEquals(sent(t), n);
  await t.db.close();
});

Deno.test("слова из разговора ведут к готовым действиям, обычная речь - нет", () => {
  const seen = new Set<string>();
  for (const [w, list] of Object.entries(RP_SAME)) {
    const act = rpFind(w)?.act;
    assert(act, w);
    for (const a of list.split("|").map((x) => x.replace("!", ""))) {
      assert(!seen.has(a), `дважды: ${a}`);
      seen.add(a);
      assertEquals([rpFind(a)?.act, rpFind(a)?.rest], [act, ""], a);
      assertEquals(rpBare(a, true), true, a);
    }
  }
  assertEquals(rpFind("в лоб")?.act.words[0], "ударить по лбу");
  assertEquals(rpFind("стукнуть в лоб")?.act.words[0], "ударить по лбу");
  assertEquals([rpBare("стукнуть по башке", false), rpBare("налить воды в чайник", false), rpBare("выкинуть старый диван", false)], [true, false, false]);
});
