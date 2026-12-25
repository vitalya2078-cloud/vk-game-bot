// Команда или разговор: обычная речь ничего не меняет и никого не наказывает, короткие команды модерации работают как раньше.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { habit } from "../supabase/functions/eltar/habit.ts";
import { RP_LIST } from "../supabase/functions/eltar/rp.ts";
import { said, tidy } from "../supabase/functions/eltar/speech.ts";
import { kbPayloads, makeBot } from "./harness.ts";

const C = 2_000_000_071, ADMIN = 1, A = 10, B = 11;
type T = Awaited<ReturnType<typeof makeBot>>;

const TALK = `название дурацкое|название беседы придумали?|правила дороги выучил?|правила новые придумали|правила у нас простые|правила игры объясни|новые правила перевозки детей|приветствие было тёплым|приветствие удалось|прощание затянулось|прощание с летом
капча достала|капча вкл вчера была|капча|антимат бы сюда|антифлуд опять чудит|антиссылки зря поставили|настройки телефона сбились|доступ к сайту закрыли|лестница в доме сломана|автокик какой то|тихий режим на телефоне
развод на деньги|развод и девичья фамилия|развод это грустно|брак на заводе|брак по расчёту|брак это труд
бан бы тебе|бан это смешно|бан ему выпиши|бан вам всем|бан словил вчера|бан тебе за такое|бан?|бан 5 человек получили|бан 3 дня это жёстко|бан, ага|бан, это сильно|бан день рождения отметим|бан или не бан|бан 😂|бан за что|бан за спам был смешной|бан ни за что дали
кик его|кик оф в семь|кик бы его|кик 5 минут назад был|кик новых игроков надо|кик это что вообще|кик в живот
мут бы тебе|мут 2 часа это много|мут 30м бы ему|мут 10 минут прошло|мут тебе светит|мут какой-то|мут 30м за что?|мут неделю не слышно было
варн тебе|варн за шутку серьёзно|варн 3 предупреждение|пред тобой стена|варны достали|варны опять раздают
модер спит|модер от бога|модер бы пришёл|ранг в игре какой|ранг повысили на работе|разбан бы ему|размут когда|снять варн бы с него|закреп посмотри|закрепить надо бы|игнор полный|игнор мой любимый ответ|иммунитет слабый|повысить бы зарплату|понизить градус надо|масскик был вчера
[id11|Петя] бан тебе|[id11|Петя] кик в игре|бан [id11|Петя]?|[id11|Петя], бан тебе|чс [id11|Петя]?`.split(/[|\n](?![^\[]*\])/);
const CMDS = `мут 30м|мут|мут 1ч флуд|мут 30|мут 30 флуд|мут 2 часа|мут 30м, достал всех|мут 30м оскорбления в чате|мут 1д он достал всех|мут 30м за это|мут рандом 5м|мут час|мут на 2 часа|мут на сутки за спам|мут\nне буянь|мут [id11|Петя] 1ч|мут 30м [id11|Петя]|[id11|Петя] мут 2 часа|[id11|Петя] бан за спам|[id11|Петя] кик
бан|бан спам|бан за спам|бан, спам|бан 3д|бан 3д спам|бан навсегда|бан реклама чужих бесед|бан [id11|Петя]|бан [id11|Петя] это бот|бан\nдостал|бан мат и оскорбления|бан 7 дней нарушение правил|чс|чс [id11|Петя]|+бан 1д|бан 1ч п. 3 правил
кик|кик спам|кик бот|кик [id11|Петя]|кик собачек|кик молчунов 30|кик новых 1ч|кик меньше 10|кик вышедших|кик приглашённых|кикнуть|кик неактив
варн|варн спам|варн 7д спам|варн рандом|пред|пред мат|пред 1д флуд|пред-|варн- 2|снять варн|снять варн 2|снять 2 варна|снять все варны|варны|снять все варны [id11|Петя]
размут|разбан|мут-|анмут|размут [id11|Петя]|модер|размодер|ранг 2|ранг 1 [id11|Петя]|снять ранг|+модер 3|повысить|понизить|иммунитет 3|игнор 1д|игнор|снять игнор|закреп|пин|масскик [id11|Петя] [id12|Вася]
правила|правила выкл|+правила Не спамить|приветствие Привет, {имя}!|приветствие выкл|прощание Пока, {имя}|прощание вкл|капча вкл|антимат выкл|антифлуд вкл|антиссылки вкл|антирейд 7|автокик вкл|автокик новичков 7|автокик молчунов выкл|тихий режим вкл|лимит варнов 3|срок варнов 30д|лестница 1ч 1д бан|лестница выкл|настройки|доступ|доступ кик 3|развод|брак|брак [id11|Петя]|дк`.split(/[|\n](?![^\[]*\]|не буянь|достал)/);

Deno.test("речь и команды: список живых фраз молчит, список настоящих команд работает", () => {
  assert(TALK.length >= 60 && CMDS.length >= 40, `${TALK.length} ${CMDS.length}`);
  const of = (x: string) => said(tidy(habit(x)), x);
  assertEquals(TALK.filter((x) => of(x) === "ok"), ["[id11|Петя], бан тебе"], "с запятой после имени это и раньше была не команда");
  assertEquals(CMDS.filter((x) => of(x) !== "ok"), []);
  for (const x of ["мут Анна Речная 1ч", "бан Анна спам", "кик Анна", "размут Анна", "ранг 2 Анна"]) assertEquals(of(x), "name", x);
  // остального правило не касается, в том числе РП
  for (const x of ["привет", "реп", "созыв Собираемся!", "банлист", "банан вкусный", "кикбоксинг", "преданный друг", "мутный тип", "роль рыбак", ...RP_LIST.flatMap((r) => r.words)]) assertEquals(said(habit(x), x), "ok", x);
  assertEquals([tidy("мут 30м, флуд"), tidy("мут на 2 часа"), tidy("бан на сутки за спам"), tidy("бан, спам"), tidy("бан, ага"), tidy("бан, ага", true), tidy("бан день рождения")],
    ["мут 30м  флуд", "мут 2 часа", "бан 1д за спам", "бан спам", "бан, ага", "бан ага", "бан день рождения"]);
});

const make = async () => {
  const t = await makeBot({ named: true });
  t.vk.chatAdmins = [ADMIN];
  t.vk.members = [{ id: A, first: "Анна", last: "Речная" }, { id: B, first: "Слава" }];
  for (const u of [ADMIN, A, B]) await t.msg(u, "всем привет", { peer_id: C });
  return t;
};
const say = async (t: T, u: number, text: string, from?: number) => {
  t.vk.reset();
  t.advance(20_000);
  await t.msg(u, text, { peer_id: C, conversation_message_id: 50, ...(from ? { reply_message: { from_id: from, text: "x", conversation_message_id: 5 } } : {}) });
  return t.vk.out().filter((x) => Number(x.peer_id ?? x.peer_ids) === C).map((x) => String(x.message));
};
const kicks = (t: T) => t.vk.calls.filter((c) => c.method === "messages.removeChatUser").length;

Deno.test("беседа: админ отвечает на сообщение живой фразой, и ничего не меняется; даже сразу после «Эль»", async () => {
  const t = await make();
  await t.bot.chat.extra.setExt(C, { loose: true }); // даже когда отклик на всё
  await say(t, ADMIN, "Эль, правила Не спамить");
  const was = JSON.stringify([await t.store.chat(C), (await t.store.chatMember(C, A)).role, (await t.store.chatMember(C, A)).ext]);
  const noisy: string[] = [];
  for (const x of TALK) {
    await say(t, ADMIN, "Эль, ролл 6");
    const r = await say(t, ADMIN, x, A);
    if (r.length || kicks(t)) noisy.push(`${x}: ${r[0]}`);
    if (!/\[id/.test(x) && (await say(t, B, x)).length) noisy.push(`участник: ${x}`);
  }
  assertEquals(noisy, []);
  const m = await t.store.chatMember(C, A);
  assertEquals([JSON.stringify([await t.store.chat(C), m.role, m.ext]), m.banned, m.warns, m.muted_until ?? null], [was, false, 0, null]);
  await t.db.close();
});

Deno.test("беседа: команды без имени работают, по имени человека тоже, с «Эль» любая причина", async () => {
  const t = await make();
  assertMatch((await say(t, ADMIN, "мут 30м, достал", A))[0], /в муте на 30 мин\.\nПричина: достал/);
  assertMatch((await say(t, ADMIN, "размут", A))[0], /снова может писать/);
  assertMatch((await say(t, ADMIN, "мут на 2 часа", A))[0], /в муте на 2 ч/);
  assertMatch((await say(t, ADMIN, "размут Анна"))[0], /снова может писать/);
  assertMatch((await say(t, ADMIN, "варн 7д спам", A))[0], /варн 1\/3, сгорит через 7 дн[\s\S]*спам/);
  assertMatch((await say(t, ADMIN, "мут Анна Речная 1ч"))[0], /id10[\s\S]*в муте на 1 ч/);
  assertMatch((await say(t, ADMIN, "мут Пётр 1ч"))[0], /Укажите участника/);
  assertEquals(await say(t, ADMIN, "бан слава богу"), [], "Слава в беседе есть, но это не команда");
  assertEquals(await say(t, ADMIN, "кик россия"), []);
  assertMatch((await say(t, ADMIN, "бан\nнадоел", B))[0], /забанен[\s\S]*Причина: надоел/);
  assertMatch((await say(t, ADMIN, "Эль, варн достал всех", A))[0], /Причина: достал всех/);
  assertMatch((await say(t, ADMIN, "/кик, ну всё", A))[0], /исключён из беседы[\s\S]*ну все|исключён из беседы[\s\S]*ну всё/);
  assertMatch((await say(t, ADMIN, "мут Анна 1ч шумит"))[0], /Причина: шумит/);
  // непонятная причина без имени: в беседе тишина, админу один раз подсказка в личке
  assertEquals(await say(t, ADMIN, "варн достал", A), []);
  assertMatch(String(t.vk.out()[0]?.message), /никого не тронул[\s\S]*«Эль, варн достал»/);
  assertEquals(await say(t, ADMIN, "варн надоел", A), []);
  assertEquals(t.vk.out().length, 0);
  // своё слово беседы - команда, а с продолжением уже фраза
  await t.bot.chat.extra.setExt(C, { aliases: { "тишина": "мут 5м", "банька": "бан" } } as any);
  assertMatch((await say(t, ADMIN, "тишина", A))[0], /в муте на 5 мин/);
  assertEquals(await say(t, ADMIN, "банька затоплена", A), []);
  await t.db.close();
});

Deno.test("тексты беседы: прежние возвращает кнопка, один раз, только с правами; развод по точному слову", async () => {
  const t = await make();
  const kb = () => kbPayloads(t.vk.out().at(-1)!).find((p) => p.a === "txB")!;
  await say(t, ADMIN, "Эль, правила Старые правила");
  await say(t, ADMIN, "Эль, правила дороги выучил");
  const old = kb();
  await t.press(A, old, C);
  assertEquals((await t.store.chat(C)).rules, "дороги выучил", "участнику нельзя");
  await t.press(ADMIN, old, C);
  assertEquals((await t.store.chat(C)).rules, "Старые правила");
  await say(t, ADMIN, "Эль, правила Третьи");
  await t.press(ADMIN, old, C);
  assertEquals((await t.store.chat(C)).rules, "Третьи", "старая кнопка новое не трогает");
  await t.press(ADMIN, kb(), C);
  await say(t, ADMIN, "Эль, приветствие Привет, {имя}!");
  await say(t, ADMIN, "Эль, приветствие выкл");
  await t.press(ADMIN, kb(), C);
  assertEquals([(await t.store.chat(C)).welcome, (await t.store.chat(C)).ext?.hi ?? null], ["Привет, {имя}!", null]);
  await say(t, ADMIN, "Эль, прощание Пока, {имя}");
  await t.press(ADMIN, kb(), C);
  assertEquals((await t.store.chat(C)).ext?.bt ?? null, null);
  // из личного пульта тоже можно вернуть
  await t.msg(ADMIN, "Эль, настройки", { peer_id: C });
  await t.press(ADMIN, { a: "ck", k: "in:rules", c: C });
  await t.msg(ADMIN, "Из личного пульта");
  assertEquals((await t.store.chat(C)).rules, "Из личного пульта");
  await t.press(ADMIN, kb());
  assertEquals((await t.store.chat(C)).rules, "Старые правила");
  const pr = await t.store.propose(C, A, B);
  await t.press(B, { a: "mA", p: pr.id }, C);
  await say(t, A, "Эль, развод на деньги");
  assert(!t.vk.out().some((x) => kbPayloads(x).some((p) => p.a === "dv")));
  assertEquals((await t.store.chatMember(C, A)).partner, B);
  await t.db.close();
});

Deno.test("мелочи: снимать нечего, марафон участнику, «шанс что»", async () => {
  const t = await make();
  const log = async () => (await t.store.modLogList(C, 50)).filter((x) => x.action === "unwarn").length;
  for (const x of ["снять варн", "снять варн 2", "снять все варны"]) assertMatch((await say(t, ADMIN, x, A))[0], /варнов и так нет: 0\/3/);
  assertEquals(await log(), 0);
  await say(t, ADMIN, "варн спам", A);
  assertMatch((await say(t, ADMIN, "снять варн 5", A))[0], /снято варнов: 1\. Осталось: 0\/3/);
  assertMatch((await say(t, A, "Эль, марафон"))[0], /Марафон запускают админы беседы/);
  assertMatch((await say(t, A, "Эль, шанс что завтра дождь?"))[0], /^🎲 Шанс того, что завтра дождь, - \d+%$/);
  assertMatch((await say(t, A, "Эль, шанс дождя"))[0], /Шанс того, что дождя, /);
  await t.db.close();
});

Deno.test("созыв и возраст: рассказ и вопрос командой не считаются", () => {
  for (const x of ["созыв был вчера", "созыв не нужен", "созыв надоел", "созыв это что?", "возраст", "возраст?", "возраст у него какой"]) assertEquals(said(x), "talk", x);
  for (const x of ["созыв", "созыв Собираемся!", "созыв в 8 у ворот", "созыв активных", "созыв\nВсем быть", "возраст текстом 24", "возраст выкл"]) assertEquals(said(x), "ok", x);
});
