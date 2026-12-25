// Настройки беседы одним списком: раздел, название, варианты и как их применить.
// Из него пульт сам рисует разделы и кнопки. Новая настройка - новая строка здесь, пульт трогать не нужно.

import type { ChatModule } from "./chat.ts";
import type { ChatExt, ChatRow, Store } from "./store.ts";
import type { View } from "./bot.ts";
import { humanMinutes } from "./chat.ts";
import { NP_ACT } from "./newpage.ts";
import { LADDERS, stepName, stepOf } from "./warden.ts";

export interface OptCtx { peer: number; u: number; c: ChatRow; chat: ChatModule; store: Store; say: (peer: number, v: View) => Promise<unknown> }
export interface Opt {
  /** раздел; значок; короткое имя для кнопки; полное имя */
  s: string; e: string; b: string; n: string;
  /** зачем это: одна строка на странице выбора */
  why: string;
  /** варианты «значение, что будет»; первый - «выключено» (кроме always) */
  v: [string, string][];
  /** что включать одним нажатием */
  def?: string;
  /** выключить нельзя, только выбрать */
  always?: boolean;
  /** можно выбрать несколько */
  many?: boolean;
  /** свой вариант текстом: ключ ввода */
  own?: string;
  is: (c: ChatRow, v: string) => boolean;
  /** подпись, когда значение задали командой и среди вариантов его нет */
  now?: (c: ChatRow) => string;
  set: (x: OptCtx, v: string) => Promise<unknown>;
}

const ext = (x: OptCtx, p: Record<string, unknown>) => x.chat.extra.setExt(x.peer, p as Partial<ChatExt>);
const flag = (k: keyof ChatExt, onIs: boolean) => ({
  is: (c: ChatRow, v: string) => (onIs ? c.ext?.[k] === true : c.ext?.[k] !== false) === (v === "1"),
  set: (x: OptCtx, v: string) => ext(x, { [k]: onIs ? (v === "1" ? true : null) : (v === "1" ? null : false) }),
});
const col = (k: "antimat" | "captcha" | "antibots" | "leave_kick" | "antiflood") => ({
  is: (c: ChatRow, v: string) => !!c[k] === (v === "1"),
  set: (x: OptCtx, v: string) => x.store.chatSet(x.peer, k, v === "1" ? "on" : "off"),
});
const act = (k: "l" | "m" | "w") => ({
  is: (c: ChatRow, v: string) => (c.ext?.act?.[k] ?? "d") === v,
  set: (x: OptCtx, v: string) => {
    const a = { ...(x.c.ext?.act ?? {}) };
    if (v === "d") delete a[k]; else a[k] = v as "w" | "m";
    return ext(x, { act: Object.keys(a).length ? a : null });
  },
});
const ACT: [string, string][] = [["d", "удаляю"], ["w", "удаляю и варн"], ["m", "удаляю и мут 30 минут"]];
const yes = (off: string, on: string): [string, string][] => [["0", off], ["1", on]];
/** Порог и срок мута за флуд, пока админ не поменял. */
export const FLOOD = { n: 6, m: 10 };
const same = (a: string[] | undefined, b: string[]) => !!a && a.join() === b.join();

export const SECTIONS: Record<string, { b: string; t: string; about: string }> = {
  def: { b: "🛡 Защита", t: "🛡 Защита", about: "Что убирать самому и что делать с нарушителем. Админов и модераторов не трогаю." },
  pun: { b: "⚖ Наказания", t: "⚖ Наказания", about: "Варны, сроки и право возразить." },
  door: { b: "👋 Вход", t: "👋 Вход и выход", about: "Кого пускать и что просить у новичков. Свои слова встречи: раздел «Тексты»." },
  fun: { b: "💬 Общение", t: "💬 Общение", about: "Что присылать в беседу и что можно участникам." },
  live: { b: "🎉 Живое", t: "🎉 Живая беседа", about: "Чем Эль развлекает беседу сам и что можно делать участникам." },
  rp: { b: "💞 РП", t: "💞 РП-действия", about: "«обнять», «поцеловать» и ещё сотни действий." },
};

export const OPTS: Record<string, Opt> = {
  // ---------- защита ----------
  links: {
    s: "def", e: "🔗", b: "Ссылки", n: "Ссылки", why: "Какие ссылки нельзя присылать участникам. Можно отметить несколько видов.", def: "all", many: true,
    v: [["0", "можно"], ["all", "любые нельзя"], ["s", "нельзя на сайты"], ["g", "нельзя на группы ВК"], ["c", "нельзя в чужие беседы"]],
    is: (c, v) => v === "0" ? !c.antilink && !Object.keys(c.ext?.lb ?? {}).length : v === "all" ? c.antilink : !c.antilink && !!c.ext?.lb?.[v as "s"],
    set: async (x, v) => {
      const lb = { ...(x.c.ext?.lb ?? {}) } as Record<string, 1>;
      if (v === "s" || v === "g" || v === "c") { if (lb[v] && !x.c.antilink) delete lb[v]; else lb[v] = 1; }
      await x.store.chatSet(x.peer, "antilink", v === "all" ? "on" : "off");
      await ext(x, { lb: v === "0" || v === "all" || !Object.keys(lb).length ? null : lb });
    },
  },
  actl: { s: "def", e: "🔗", b: "За ссылку", n: "За ссылку", why: "Что делать, когда поймал запретную ссылку.", always: true, v: ACT, ...act("l") },
  mat: { s: "def", e: "🤬", b: "Мат", n: "Мат", why: "Сообщение с матом удаляю сразу.", def: "1", v: yes("можно", "удаляю"), ...col("antimat") },
  actm: { s: "def", e: "🤬", b: "За мат", n: "За мат", why: "Что делать с автором, если мат запрещён.", always: true, v: ACT, ...act("m") },
  actw: { s: "def", e: "🚫", b: "За слово", n: "За запретное слово", why: "Сами слова добавляют в разделе «Ещё».", always: true, v: ACT, ...act("w") },
  flood: {
    s: "def", e: "🌊", b: "Флуд", n: "Флуд", why: "Сколько сообщений за 10 секунд считать флудом.", def: "6",
    v: [["0", "не ловлю"], ["10", "мягко, от 10 сообщений"], ["6", "обычно, от 6 сообщений"], ["4", "строго, от 4 сообщений"]],
    is: (c, v) => v === "0" ? !c.antiflood : !!c.antiflood && (c.ext?.fl?.n ?? FLOOD.n) === Number(v),
    set: async (x, v) => {
      await x.store.chatSet(x.peer, "antiflood", v === "0" ? "off" : "on");
      if (v !== "0") await ext(x, { fl: { n: Number(v), m: x.c.ext?.fl?.m ?? FLOOD.m } });
    },
  },
  flmin: {
    s: "def", e: "🔇", b: "За флуд", n: "Мут за флуд", why: "На сколько замолчит тот, кто сыплет сообщениями.", always: true,
    v: [["10", "10 минут"], ["30", "30 минут"], ["60", "1 час"], ["1440", "1 день"]],
    is: (c, v) => (c.ext?.fl?.m ?? FLOOD.m) === Number(v),
    set: (x, v) => ext(x, { fl: { n: x.c.ext?.fl?.n ?? FLOOD.n, m: Number(v) } }),
  },
  bots: { s: "def", e: "🚷", b: "Чужие боты", n: "Чужие боты", why: "Бота, которого добавил не модератор, сразу исключаю.", def: "1", v: yes("пускаю", "не пускаю"), ...col("antibots") },

  // ---------- наказания ----------
  warns: {
    s: "pun", e: "⚠", b: "Варны", n: "Варнов до исключения", why: "На последнем варне человек вылетает. С лестницей решает её ступень.", always: true,
    v: ["2", "3", "4", "5", "7", "10"].map((n) => [n, n] as [string, string]),
    is: (c, v) => c.warn_limit === Number(v), now: (c) => String(c.warn_limit),
    set: (x, v) => x.store.chatSet(x.peer, "warn_limit", v),
  },
  wdays: {
    s: "pun", e: "⏳", b: "Сгорают", n: "Варны сгорают", why: "Через сколько варн спишется сам.", def: "43200",
    v: [["0", "никогда"], ["10080", "через 7 дней"], ["43200", "через 30 дней"], ["129600", "через 90 дней"]],
    is: (c, v) => (c.ext?.wmin ?? 0) === Number(v), now: (c) => `через ${humanMinutes(c.ext?.wmin ?? 0)}`,
    set: (x, v) => ext(x, { wmin: Number(v) || null }),
  },
  ladder: {
    s: "pun", e: "📶", b: "Лестница", n: "Лестница", why: "За каждый следующий варн наказание строже. Сколько ступеней, столько и варнов.", def: "mid", own: "ladder",
    v: [["0", "только считаю варны, на последнем исключаю"], ...Object.entries(LADDERS).map(([k, l]) => [k, l.map(stepName).join(", ")] as [string, string])],
    is: (c, v) => v === "0" ? !c.ext?.ld : same(c.ext?.ld, LADDERS[v] ?? []),
    now: (c) => Array.from({ length: c.warn_limit }, (_, i) => stepName(stepOf(c.ext?.ld, i + 1, c.warn_limit))).join(", "),
    set: (x, v) => x.chat.warden.setLadder(x.peer, LADDERS[v] ?? null),
  },
  apl: { s: "pun", e: "⚖", b: "Возражения", n: "Кнопка «Не согласен»", why: "Наказанный пишет одно объяснение, вы решаете кнопкой в личке.", def: "1", v: yes("нет", "есть под наказанием"), ...flag("apl", false) },
  silent: {
    s: "pun", e: "⏳", b: "Молчуны", n: "Чистка молчунов", why: "Предупрежу молчунов, а через сутки пришлю вам список с кнопкой. Сам никого не исключу.", def: "7", own: "silent",
    v: [["0", "выключена"], ["7", "раз в 7 дней"], ["14", "раз в 14 дней"], ["30", "раз в 30 дней"]],
    is: (c, v) => (c.ext?.sl?.d ?? 0) === Number(v), now: (c) => `раз в ${c.ext?.sl?.d} дн.`,
    set: (x, v) => x.chat.warden.setSilent(x.peer, Number(v)),
  },

  // ---------- вход ----------
  captcha: { s: "door", e: "🤖", b: "Капча", n: "Проверка кнопкой", why: "Новичок за 3 минуты нажимает кнопку, иначе исключаю.", def: "1", v: yes("нет", "нажать за 3 минуты"), ...col("captcha") },
  age: {
    s: "door", e: "🎙", b: "Возраст", n: "Возраст новичка", why: "Прошу назвать возраст. Решаете вы: кнопка «Есть 18» даёт награду «18+».", def: "24", own: "age",
    v: [["0", "не спрашиваю"], ["12", "за 12 часов"], ["24", "за сутки"], ["48", "за двое суток"]],
    is: (c, v) => (c.ext?.age?.h ?? 0) === Number(v), now: (c) => `за ${c.ext?.age?.h} ч.`,
    set: (x, v) => x.chat.warden.setAge(x.peer, Number(v)),
  },
  agev: {
    s: "door", e: "📝", b: "Ответ", n: "Чем назвать возраст", why: "Текстом проще, голосовым надёжнее: голос труднее подделать.", always: true,
    v: [["0", "голосовым или текстом"], ["1", "только голосовым"]],
    is: (c, v) => !!c.ext?.age?.v === (v === "1"),
    set: (x, v) => ext(x, { age: { h: x.c.ext?.age?.h ?? 24, ...(x.c.ext?.age?.k ? { k: 1 } : {}), ...(v === "1" ? { v: 1 } : {}) } }),
  },
  agek: {
    s: "door", e: "🎙", b: "Не назвал", n: "Кто не назвал возраст", why: "Что делать через 12 часов после напоминания.", always: true,
    v: [["0", "зову админов"], ["1", "исключаю"]],
    is: (c, v) => !!c.ext?.age?.k === (v === "1"),
    set: (x, v) => ext(x, { age: { h: x.c.ext?.age?.h ?? 24, ...(x.c.ext?.age?.v ? { v: 1 } : {}), ...(v === "1" ? { k: 1 } : {}) } }),
  },
  quiet: {
    s: "door", e: "⏳", b: "Тихие", n: "Молчит с входа", why: "Вошёл и ничего не написал: предупреждаю и исключаю.", def: "3",
    v: [["0", "не трогаю"], ["3", "исключаю через 3 дня"], ["7", "исключаю через 7 дней"], ["14", "исключаю через 14 дней"], ["30", "исключаю через 30 дней"]],
    is: (c, v) => (c.ext?.nk?.d ?? 0) === Number(v), now: (c) => `исключаю через ${c.ext?.nk?.d} дн.`,
    set: (x, v) => x.chat.news.setQuiet(x.peer, Number(v)),
  },
  card: { s: "door", e: "📇", b: "Карточка", n: "Карточка новичка", why: "Кто пригласил и какой у новичка герой.", def: "1", v: yes("не показываю", "показываю"), ...flag("card", false) },
  leave: { s: "door", e: "🚪", b: "Вышедшие", n: "Кто вышел сам", why: "Исключённый вернётся только по приглашению.", def: "1", v: yes("может вернуться сам", "только по приглашению"), ...col("leave_kick") },
  newp: {
    s: "def", e: "🆕", b: "Новые", n: "Новые страницы", why: "Замечаю на входе страницы, созданные недавно. Возраст примерный. Кого пригласил админ, не проверяю. Свой срок: «новые страницы 14 мут».", def: "m30",
    v: [["0", "не смотрю"], ["t30", "моложе месяца: сказать админам"], ["m7", "моложе недели: мут до решения"], ["m30", "моложе месяца: мут до решения"], ["m90", "моложе трёх месяцев: мут до решения"], ["k7", "моложе недели: исключить"], ["k30", "моложе месяца: исключить"], ["k90", "моложе трёх месяцев: исключить"]],
    is: (c, v) => (c.ext?.np ? `${c.ext.np.a}${c.ext.np.d}` : "0") === v, now: (c) => `моложе ${c.ext?.np?.d} дн.: ${NP_ACT[c.ext?.np?.a ?? "m"]}`,
    set: (x, v) => ext(x, { np: v === "0" ? null : { d: Number(v.slice(1)), a: v[0] as "t" | "m" | "k" } }),
  },
  raid: {
    s: "door", e: "🚨", b: "Антирейд", n: "Антирейд", why: "Если за минуту входит толпа, на время закрываю вход.", def: "10",
    v: [["0", "выключен"], ["5", "от 5 входов в минуту"], ["10", "от 10 входов в минуту"], ["20", "от 20 входов в минуту"]],
    is: (c, v) => (c.ext?.raid ?? 0) === Number(v), now: (c) => `от ${c.ext?.raid} входов в минуту`,
    set: (x, v) => ext(x, { raid: Number(v) || null }),
  },

  // ---------- общение ----------
  kb: {
    s: "fun", e: "⌨", b: "Кнопки", n: "Кнопки внизу беседы", why: "ВК меняет их только сообщением, поэтому в беседу придёт одна строка.", def: "four",
    v: [["off", "нет"], ["four", "четыре"], ["all", "все игры, пол-экрана"]],
    is: (c, v) => v === (c.ext?.kbAll ? "all" : c.ext?.kbNo || !c.ext?.kb ? "off" : "four"),
    set: async (x, v) => x.say(x.peer, await x.chat.setBottom(x.peer, v as "off" | "four" | "all")),
  },
  weekly: { s: "fun", e: "📅", b: "Итоги", n: "Итоги недели и года", why: "По понедельникам газета беседы, 31 декабря итоги года.", def: "1", v: yes("не присылаю", "присылаю"), ...flag("weekly", false) },
  lv: { s: "fun", e: "🎇", b: "Уровни", n: "Новые уровни", why: "Поздравляю, когда участник получил уровень за общение.", def: "1", v: yes("молчу", "поздравляю"), ...flag("lv", false) },
  bg: { s: "fun", e: "🎯", b: "Бинго", n: "Бинго недели", why: "Рассказываю, когда беседа закрыла строку карточки.", def: "1", v: yes("молчу", "рассказываю"), ...flag("bg", false) },
  anon: { s: "fun", e: "💌", b: "Записки", n: "Записки без подписи", why: "Участник пишет мне в личку, я передаю в беседу без имени. По жалобе записка исчезает.", def: "1", v: yes("выключены", "включены"), ...flag("anon", true) },
  mail: { s: "fun", e: "📮", b: "Почта", n: "Письма из других бесед", why: "Беседы могут писать друг другу.", def: "1", v: yes("закрыты", "принимаю"), ...flag("letters", false) },
  rep: {
    s: "fun", e: "👍", b: "Репутация", n: "Репутация", why: "«+» и «-» ответом на сообщение. Обычно: один голос за сообщение, до 20 в день от одного человека одному, голосуют после 5 своих сообщений.", def: "1",
    v: [["0", "выключена"], ["1", "обычная"], ["2", "без ограничений"]],
    is: (c, v) => (c.ext?.rep ?? 1) === Number(v), set: (x, v) => ext(x, { rep: v === "1" ? null : Number(v) }),
  },
  rating: {
    s: "fun", e: "🏆", b: "Рейтинг", n: "Рейтинг бесед", why: "Показывать ли вас в общем списке бесед.", def: "1", v: yes("скрыта", "участвует"),
    is: (c, v) => !c.hidden === (v === "1"), set: (x, v) => x.store.chatSet(x.peer, "hidden", v === "1" ? "off" : "on"),
  },
  calm: {
    s: "fun", e: "🗣", b: "Отклик", n: "Когда отвечать", why: "Модерация, репутация и РП работают без имени всегда, кроме тихого режима. В тихом я ещё и новичков не встречаю: он для бесед с другим ботом.", always: true,
    v: [["0", "обычно: «погода» и другие простые слова только с «Эль»"], ["all", "на все команды, даже без «Эль»"], ["1", "тихо: только на «Эль»"]],
    is: (c, v) => v === (c.ext?.quiet ? "1" : c.ext?.loose ? "all" : "0"),
    set: (x, v) => ext(x, { quiet: v === "1" || null, loose: v === "all" || null }),
  },

  // ---------- живая беседа ----------
  quick: {
    s: "live", e: "⚡", b: "Вопросы", n: "Вопрос на скорость", why: "Сам подкидываю задачку, первый верный ответ получает искры.", def: "200",
    v: [["0", "не задаю"], ["50", "раз в 50 сообщений"], ["100", "раз в 100 сообщений"], ["200", "раз в 200 сообщений"], ["500", "раз в 500 сообщений"]],
    is: (c, v) => (c.ext?.qq ?? 0) === Number(v), now: (c) => `раз в ${c.ext?.qq} сообщений`,
    set: (x, v) => ext(x, { qq: Number(v) || null }),
  },
  say: {
    s: "live", e: "💬", b: "Болтовня", n: "Болтливый Эль", why: "Запоминаю фразы беседы без имён, ссылок и мата и складываю из них свою чушь. Выключите, и я всё забуду.", def: "50",
    v: [["0", "молчу и не запоминаю"], ["30", "раз в 30 сообщений"], ["50", "раз в 50 сообщений"], ["100", "раз в 100 сообщений"], ["200", "раз в 200 сообщений"]],
    is: (c, v) => (c.ext?.say ?? 0) === Number(v), now: (c) => `раз в ${c.ext?.say} сообщений`,
    set: async (x, v) => {
      await ext(x, { say: Number(v) || null });
      if (!Number(v)) await x.store.phrasesDrop(x.peer);
      else if (!x.c.ext?.say) await x.say(x.peer, { text: "👂 Эль прислушивается к беседе и скоро начнёт вставлять своё. Запоминаю только слова, без имён, ссылок и авторов.\n\nНе хотите, чтобы запоминал вас: «не запоминай меня».\nСтереть всё, для админов: «забудь всё»." });
    },
  },
  mara: { s: "live", e: "🏃", b: "Марафон", n: "Кто запускает марафон", why: "«марафон» задаёт вопросы один за другим. Остановить может тот, кто начал, или админ.", def: "1", v: yes("только админы", "все участники"), ...flag("mra", true) },
  term: {
    s: "live", e: "💍", b: "Срок брака", n: "Срок брака", why: "Брак живёт заданный срок, продлить можно за искры: «продлить брак». За три дня напомню. Нынешним парам срок начнётся сегодня.", def: "30",
    v: [["0", "браки навсегда"], ["30", "30 дней"], ["90", "90 дней"], ["180", "полгода"]],
    is: (c, v) => (c.ext?.mt ?? 0) === Number(v),
    set: async (x, v) => { await ext(x, { mt: Number(v) || null }); await x.store.wedTerm(x.peer, Number(v)); },
  },
  snow: { s: "live", e: "❄", b: "Снежки", n: "Снежки", why: "С декабря по февраль: «снежок» ответом. В десять вечера называю самого меткого.", def: "1", v: yes("не бросаем", "бросаем"), ...flag("snow", false) },
  pal: { s: "live", e: "🤝", b: "Интересы", n: "Общие интересы", why: "По четвергам подсказываю по анкетам, у кого общие увлечения.", def: "1", v: yes("не подсказываю", "подсказываю"), ...flag("pal", false) },
  music: { s: "live", e: "🎵", b: "Музыка", n: "Полка музыки", why: "Песни из беседы встают на её полку. «музыка» достаёт случайную.", def: "1", v: yes("выключена", "собираю песни"), ...flag("mus", false) },
  memes: { s: "live", e: "🖼", b: "Мемы", n: "Мемы и картинки", why: "«мем», «демотиватор», «грамота», «цитата картинкой», «фото чб», «qr».", def: "1", v: yes("выключены", "рисую по просьбе"), ...flag("mem", false) },
  show: {
    s: "live", e: "🚪", b: "Витрина", n: "Витрина бесед", why: "Беседа выпадает тем, кто ищет компанию. Описание: «витрина вкл Уютные и добрые».", def: "1", v: yes("вас там нет", "беседа на витрине после проверки"),
    is: (c, v) => !!c.ext?.show === (v === "1"),
    set: async (x, v) => { await x.chat.offers?.show(x.peer, x.u, v === "1", ""); },
  },

  // ---------- РП ----------
  rpic: { s: "rp", e: "🖼", b: "Картинки", n: "Картинки к действиям", why: "Иногда к действию прилагается картинка из общей копилки. К 18+ их нет.", def: "1", v: yes("без картинок", "иногда"), ...flag("rpic", false) },
  hot: { s: "rp", e: "🔞", b: "Раздел 18+", n: "Раздел 18+", why: "Откровенные действия и их кнопка в списке.", def: "1", v: yes("закрыт", "открыт"), ...flag("rp18", false) },
  bare: { s: "rp", e: "💬", b: "Без «Эль»", n: "Действия без «Эль»", why: "Достаточно ответить на сообщение словом «обнять».", def: "1", v: yes("нужно «Эль»", "хватает ответа"), ...flag("rpb", false) },
  rpkb: {
    s: "rp", e: "🔘", b: "Кнопки", n: "Кнопки под действием", why: "«Ответить тем же» под каждым действием.", def: "1", v: yes("нет", "есть"),
    is: (c, v) => !c.ext?.rpnk === (v === "1"), set: (x, v) => ext(x, { rpnk: v === "1" ? null : true }),
  },
  rpall: { s: "rp", e: "✏", b: "Свои всем", n: "Свои действия", why: "Кто может придумывать новые действия.", def: "1", v: yes("создают админы", "создают все"), ...flag("rpall", true) },
};

export const optsOf = (s: string) => Object.entries(OPTS).filter(([, o]) => o.s === s);
/** Как настроено сейчас, словами. */
export function optNow(o: Opt, c: ChatRow): string {
  const on = o.v.filter(([v]) => o.is(c, v)).map(([, l]) => l);
  return on.length ? on.join(", ") : o.now?.(c) ?? "своё";
}
/** Пороги защиты: в беседе их не называем, чтобы нарушитель не подстроился. */
const SECRET = new Set(["flood", "raid", "newp"]);
/** Как сказать о настройке всей беседе. */
export const optOpen = (id: string, c: ChatRow) => SECRET.has(id) && optOn(OPTS[id], c) ? "включено" : optNow(OPTS[id], c);
/** Полный список по разделам: включённое строками, выключенное одной строкой. */
export function optAll(c: ChatRow): string[] {
  const on = (id: string) => id === "mara" || optOn(OPTS[id], c), skip: Record<string, boolean> = {
    actl: !on("links"), actm: !on("mat"), actw: !c.ext?.words?.length, flmin: !on("flood"), wdays: false, agev: !on("age"), agek: !on("age"),
  };
  return Object.entries(SECTIONS).flatMap(([s, x]) => {
    const l = optsOf(s).filter(([id]) => !skip[id]), off = l.filter(([id]) => !on(id));
    return ["", x.t, ...l.filter(([id]) => on(id)).map(([id, o]) => `${o.e} ${o.n}: ${optOpen(id, c)}`), ...(off.length ? [`▫ ${s === "def" ? "Не слежу" : "Выключено"}: ${off.map(([, o]) => o.n[0].toLowerCase() + o.n.slice(1)).join(", ")}`] : [])];
  });
}
export const optOn = (o: Opt, c: ChatRow) => !!o.always || !o.is(c, o.v[0][0]);

/** Проверка беседы: что стоит включить почти любой. Правила отдельно: их пишет человек. */
export const CHECKS = ["links", "flood", "bots", "raid", "ladder", "kb"];
export const checkMiss = (c: ChatRow) => CHECKS.filter((id) => !optOn(OPTS[id], c));

/** Готовые наборы: одно нажатие вместо десяти. Тексты, баны, ранги и слова не трогают. */
export const PRESETS: Record<string, { b: string; what: string[]; set: Record<string, string> }> = {
  ord: { b: "🛡 Порядок", what: ["ссылки, мат и флуд убираю", "чужих ботов не пускаю", "варны: мут, мут на день, бан"], set: { links: "all", mat: "1", flood: "6", bots: "1", ladder: "mid", apl: "1", leave: "1" } },
  fun: { b: "🎮 Игры", what: ["сообщения не удаляю", "внизу четыре кнопки с играми"], set: { links: "0", mat: "0", flood: "0", bots: "0", captcha: "0", kb: "four" } },
  talk: { b: "🔞 Общение", what: ["возраст новичка за сутки", "молчунам напоминаю раз в 7 дней", "ссылки, флуд и чужих ботов убираю"], set: { links: "all", mat: "0", flood: "6", bots: "1", age: "24", silent: "7", leave: "1", hot: "1", bare: "1" } },
  all: { b: "✨ Всё сразу", what: ["ссылки и флуд убираю", "чужих ботов не пускаю", "внизу четыре кнопки с играми"], set: { links: "all", mat: "0", flood: "6", bots: "1", kb: "four", weekly: "1" } },
};
