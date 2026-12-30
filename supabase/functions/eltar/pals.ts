// Анкета за пределами текста: открытка картинкой для своей стены и подсказка, у кого в беседе общие интересы.
import { isChat } from "./peers.ts";
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { CLASSES } from "./content.ts";
import { GameError } from "./engine.ts";
import { type AnketaCard, renderAnketa } from "./images.ts";
import type { VkApi } from "./vk.ts";
import { fetchPhoto } from "./memes.ts";
import { bdLine } from "./chat3.ts";
import { type Ask, type Pack } from "./packs.ts";
import type { Store } from "./store.ts";
import { btn, fmt, inline, type Payload, tag } from "./vk.ts";

/** Фоны открытки: картинки уже есть в игре. */
export const BACKS: [key: string, name: string][] = [["loc_1", "Лес"], ["home", "Дом"], ["loc_4", "Вулкан"], ["tavern", "Таверна"], ["loc_8", "Небо"], ["fair", "Зима"], ["loc_12", "Осень"]];

/** Интересы узнаём по словам анкеты. Только увлечения: ни возраста, ни знакомств для пары. */
export const LIKES: [e: string, name: string, re: RegExp][] = [
  ["🎮", "Игры", /(^|[^а-яa-z])(игр[аыуе](?![лт])|игры|геймер|гейминг|дот[аеу]|кс(?![а-я])|майнкрафт|приставк|плойк|стим|steam|minecraft|dota|rpg|рпг)/],
  ["🎵", "Музыка", /музык|песн|меломан|рок(?![а-я])|рэп|рэпчик|концерт|плейлист/], ["🎸", "Играют и поют", /гитар|пианино|скрипк|барабан(?!и)|укулеле|вокал|пою(?![а-я])|петь(?![а-я])/],
  ["🎬", "Кино и сериалы", /кино|фильм|сериал|киноман|дорам/], ["🌸", "Аниме", /аниме|манг[аиуе]|анимешни|косплей/], ["📚", "Книги", /книг|чтени|читать|читаю|фэнтези|роман[ыо]в?(?![а-я])|поэзи|стих/],
  ["🎨", "Рисование", /рису|рисов|художни|живопис|скетч/], ["🧶", "Рукоделие", /вяза[тнл]|вяжу|шить(?![а-я])|шью(?![а-я])|вышива|бисер|рукодел|хендмейд/], ["📷", "Фото", /фото(?!шоп)|снимаю|фоткать/],
  ["💻", "Программирование", /программи|кодинг|кодер|разработ|питон|python|javascript|айти(?![а-я])/], ["⚽", "Футбол и хоккей", /футбол|хокке|баскетбол|волейбол/], ["🏋", "Спорт", /спорт|качалк|тренаж|фитнес|бег(?:аю|ать)?(?![а-я])|йог[аиу]|бокс(?![а-я])|плава(?:ю|ть|ни)/],
  ["🚲", "Велосипед и ролики", /велосипед|велик(?![а-я])|ролик(?:и|ах)|скейт|сноуборд|лыж/], ["⛺", "Походы", /поход(?!у|ка)|палатк|туризм|горы(?![а-я])|кемпинг/], ["🎣", "Рыбалка", /рыбалк|рыбач|рыбак/],
  ["✈", "Путешествия", /путешеств|поездк/], ["🚗", "Машины и мото", /машин[аыу]|авто(?![а-я])|тачк|мотоцикл|байк/], ["🐱", "Коты", /кошк|кошат|котик|котэ|(^|[^а-я])кот(?:ы|а|у|ов|ом|ами|ах)?(?![а-я])/], ["🐶", "Собаки", /собак|собач|щен[коя]/],
  ["🍳", "Готовка", /готовить|готовлю|кулинар|выпечк|печь(?![а-я])|пеку(?![а-я])/], ["🌱", "Растения", /растени|цвет(?:ы|оч)|огород|дач[аеу]/], ["🗣", "Языки", /английск|японск|корейск|немецк|изучаю язык|языки/],
  ["🔭", "Космос", /космос|астроном|звёзд|звезд/], ["🧠", "Психология", /психолог/], ["🎲", "Настолки", /настолк|настольн|шахмат|покер|мафи[яюи]/], ["🏛", "История", /истори[яюи](?![а-я])/], ["💃", "Танцы", /танц/],
];
export const likesOf = (t: string): number[] => {
  const s = t.toLowerCase().replace(/ё/g, "е").replace(/(?:не люблю|ненавижу|терпеть не могу)[^.,;\n]*/g, " ");
  return LIKES.flatMap(([, , re], i) => (re.test(s) ? [i] : []));
};
export const PALS = { groups: 3, names: 6, min: 30 };

export class Pals implements Pack {
  readonly id = "pal";
  constructor(private c: ChatModule, private st: Store, private vk: VkApi, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (/^(?:открытка|анкета картинкой|анкета открыткой|открытка из анкеты|моя открытка)$/.test(x.t)) return this.card(x.u, x.inChat ? x.peer : 0, -1, x.peer);
    if (!x.inChat) return null;
    if (/^(?:общие интересы|кто как я|знакомства|с кем поговорить)$/.test(x.t)) return this.mine(x.peer, x.u);
    const r = x.t.match(/^знакомства (вкл|выкл)$/);
    if (r) {
      await this.st.memberExt(x.peer, x.u, { pal: r[1] === "выкл" ? false : null });
      return { text: r[1] === "выкл" ? "🤝 Больше не показываю вас среди общих интересов этой беседы." : "🤝 Снова подскажу беседе, с кем у вас общее.", priv: true };
    }
    return null;
  }

  // ---------------- открытка ----------------

  private async card(u: number, chat: number, back: number, peer: number): Promise<View> {
    const p = chat ? await this.st.cardOf(chat, u).then((x) => ({ about: x.about, nick: x.nick, motto: x.ext?.motto, bd: x.ext?.bd, by: x.ext?.by, rep: x.rep }))
      : await this.st.saved(u, 0).then((x) => ({ ...(x ?? {}), rep: 0 } as { about?: string | null; nick?: string | null; motto?: string; bd?: string; by?: number; rep: number }));
    if (!p.about && !p.motto && !p.nick) throw new GameError("Сначала анкета: напишите в беседе «анкета Имя, город, чем увлекаетесь». Из неё и соберу открытку.");
    if (!(await this.st.claimEvent(`otk:${u}:${Math.floor(this.now() / 20_000)}`))) throw new GameError("Рисую прошлую открытку. Подождите полминуты.");
    const [who, n, h] = await Promise.all([
      this.vk.call<{ first_name: string; last_name?: string; photo_200?: string }[]>("users.get", { user_ids: u, fields: "photo_200" }).then((r) => r?.[0]).catch(() => undefined), this.st.newcomer(u), this.st.getPlayer(u),
    ]);
    const face = who?.photo_200 ? await fetchPhoto(who.photo_200).catch(() => null) : null, i = back >= 0 ? back % BACKS.length : u % BACKS.length;
    const c: AnketaCard = {
      name: [who?.first_name, who?.last_name].filter(Boolean).join(" ") || `id${u}`, nick: p.nick ?? "", motto: p.motto ?? "", about: p.about ?? "", face, back: BACKS[i][0],
      rows: [
        ...(p.bd ? [`День рождения: ${bdLine(p.bd, p.by, this.now())}`] : []), ...(h && !h.banned ? [`Герой: ${h.name}, ${CLASSES[h.cls].name.toLowerCase()}, ${h.level} уровень`] : []),
        ...(n.all ? [`Сообщений в беседах: ${fmt(n.all)}`] : []), ...(p.rep > 0 ? [`Репутация: +${p.rep}`] : []),
      ],
    };
    const photo = await renderAnketa(c).then((jpg) => this.c.upload(peer, jpg)).catch((e) => (console.error("anketa", e), undefined));
    if (!photo) throw new GameError("Открытка не нарисовалась. Попробуйте ещё раз чуть позже.");
    return {
      text: "🖼 Открытка из анкеты\n\nНа свою стену: откройте картинку, «Поделиться», «На своей странице».", photo, fresh: true,
      kb: inline([[btn.cb(`🎨 Другой фон: ${BACKS[(i + 1) % BACKS.length][1]}`, { a: "pk", m: this.id, k: "bg", i: (i + 1) % BACKS.length, o: u })]]),
    };
  }

  async press(u: number, peer: number, p: Payload): Promise<View> {
    if (p.o && Number(p.o) !== u) return { text: "", snack: "Это чужая открытка. Своя: «Эль, открытка»" };
    if (p.k === "mk") return this.card(u, isChat(peer) ? peer : 0, -1, peer);
    if (p.k === "bg") return { ...(await this.card(u, isChat(peer) ? peer : 0, Number(p.i), peer)), fresh: undefined };
    throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
  }

  // ---------------- общие интересы ----------------

  private async groups(peer: number): Promise<Map<number, number[]>> {
    const by = new Map<number, number[]>();
    for (const x of await this.st.abouts(peer)) for (const i of likesOf(x.t)) by.set(i, [...(by.get(i) ?? []), x.u]);
    return by;
  }
  private async mine(peer: number, u: number): Promise<View> {
    const g = [...await this.groups(peer)].filter(([, l]) => l.includes(u) && l.length > 1).sort((a, b) => b[1].length - a[1].length).slice(0, 8);
    const n = await this.c.names(g.flatMap(([, l]) => l.filter((x) => x !== u).slice(0, 8)));
    return {
      text: g.length
        ? ["🤝 С кем у вас общее", "", ...g.flatMap(([i, l]) => [`${LIKES[i][0]} ${LIKES[i][1]}`, `      ${l.filter((x) => x !== u).slice(0, 8).map((x) => tag(n, x)).join(", ")}`]), "", "Не показывать меня: «знакомства выкл»."].join("\n")
        : "🤝 Пока ни с кем не совпало.\n\nНапишите в анкете, чем увлекаетесь: «анкета Аня, Тверь, люблю кино, настолки и котов». Чем больше анкет в беседе, тем чаще находятся свои.",
      priv: true,
    };
  }
  /** Раз в неделю: до трёх общих интересов, каждую неделю другие. null - совпадений нет. */
  async week(peer: number, week: number): Promise<View | null> {
    const g = [...await this.groups(peer)].filter(([, l]) => l.length > 1).sort((a, b) => a[0] - b[0]);
    if (!g.length) return null;
    const from = (week * PALS.groups) % g.length, l = Array.from({ length: Math.min(PALS.groups, g.length) }, (_, k) => g[(from + k) % g.length]);
    const n = await this.c.names(l.flatMap(([, x]) => x.slice(0, PALS.names)));
    return {
      text: ["🤝 Вам есть о чём поговорить", "", ...l.flatMap(([i, x]) => [`${LIKES[i][0]} ${LIKES[i][1]}`, `      ${x.slice(0, PALS.names).map((u) => tag(n, u)).join(", ")}${x.length > PALS.names ? ` и ещё ${x.length - PALS.names}` : ""}`]), "",
        "Узнаю по анкетам. Своя: «анкета Имя, город, увлечения». С кем совпали вы: «общие интересы»."].join("\n"),
    };
  }
}
