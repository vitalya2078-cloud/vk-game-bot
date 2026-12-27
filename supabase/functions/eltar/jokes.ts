// Мелочи беседы: гороскоп, статья дня, рифма, QR-код и обида в паре.
import qrcode from "npm:qrcode-generator@1.4.4";
import { Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { GameError } from "./engine.ts";
import { fetchPhoto, type Memes, openPhoto, photoUrl, vkPhoto } from "./memes.ts";
import { ACCESS } from "./chat2.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import { dayNo, seedRng } from "./riddles.ts";
import type { Store } from "./store.ts";
import { CITIES, WORDS } from "./words.ts";

// ---------------- гороскоп ----------------

/** Знак, эмодзи, с какого числа (ММ-ДД); год начинается с Козерога. */
export const ZODIAC: [string, string, string][] = [["Козерог", "♑", "12-22"], ["Водолей", "♒", "01-20"], ["Рыбы", "♓", "02-19"], ["Овен", "♈", "03-21"], ["Телец", "♉", "04-20"], ["Близнецы", "♊", "05-21"],
  ["Рак", "♋", "06-21"], ["Лев", "♌", "07-23"], ["Дева", "♍", "08-23"], ["Весы", "♎", "09-23"], ["Скорпион", "♏", "10-23"], ["Стрелец", "♐", "11-22"]];
export const signOf = (mmdd: string): number => (mmdd >= "12-22" || mmdd < "01-20" ? 0 : ZODIAC.findLastIndex(([, , d], i) => i > 0 && mmdd >= d));
const SIGN_RE = [/^козерог/, /^водоле/, /^рыб/, /^ов[ен]н?/, /^тел(?:ец|ьц)/, /^близнец/, /^рак/, /^л(?:ев|ьв)/, /^дев/, /^вес[ыа]/, /^скорпион/, /^стрел(?:ец|ьц)/];
const STARS = {
  day: ["Звёзды советуют не спешить. Чайник тоже.", "День хорош для начинаний, особенно для второго завтрака.", "Кто-то сегодня напишет первым. Возможно, это будет банк.", "Луна в хорошем настроении, пользуйтесь.",
    "Сегодня вы правы. Не злоупотребляйте этим.", "День пройдёт гладко, если не гладить кота против шерсти.", "Планеты выстроились в ряд и ждут, что вы скажете.", "Удача рядом, просто она тоже опаздывает.",
    "Хороший день, чтобы закончить то, что начали в октябре.", "Вас ждёт приятная мелочь. Проверьте карманы куртки.", "Небо обещает сюрприз. Небо не уточняет какой.", "Сегодня всё получится, если не читать инструкцию.",
    "День для великих дел. Или для сна, это тоже дело.", "Меркурий ни при чём, вы просто не выспались."],
  love: ["В любви: скажите прямо, намёки сегодня не ловятся.", "В любви: кто-то перечитывает ваши сообщения.", "В любви: поделитесь последним кусочком, это засчитают.", "В любви: отвечать «ок» сегодня опасно.",
    "В любви: звёзды молчат и загадочно улыбаются.", "В любви: шутка сработает лучше букета.", "В любви: обнимите того, кто ближе. Если это кот, тоже подойдёт.", "В любви: не проверяйте, когда человек был в сети."],
  money: ["В деньгах: корзина в магазине сама себя не оплатит, и хорошо.", "В деньгах: найдётся забытая купюра. Маленькая.", "В деньгах: сегодня лучше считать овец.", "В деньгах: не одалживайте тому, кто начинает со слов «слушай, тут такое дело».",
    "В деньгах: щедрость вернётся. Не сразу и печеньем.", "В деньгах: скидка на ненужное всё равно трата.", "В деньгах: звёзды рекомендуют ужин дома."],
  no: ["спорить с автокорректором", "открывать холодильник без цели", "стричь себе чёлку", "отвечать на сообщения до кофе", "говорить «я на минутку»", "собирать мебель без последнего винтика", "обещать начать с понедельника", "пересматривать старые фото после полуночи",
    "ставить пятый будильник", "верить прогнозу погоды", "читать комментарии", "мерить джинсы после обеда"],
  luck: ["чужой зонт", "тёплые носки", "третья чашка чая", "слово «внезапно»", "пакет с пакетами", "мандарин", "случайный попутчик", "синяя ручка", "собака на прогулке", "забытая песня", "первый снег на варежке", "кнопка лифта"],
};
const WHEN = { "-1": "вчера", "0": "сегодня", "1": "завтра" } as Record<string, string>;
export function horoscope(sign: number, now: number, shift = 0): string {
  const r = seedRng((dayNo(now) + shift) * 31 + sign * 7 + 5), pick = (l: string[]) => l[Math.floor(r() * l.length)], [n, e] = ZODIAC[sign];
  return [`${e} ${n}, гороскоп на ${shift < 0 ? "вчера: сверьте, сбылось ли" : WHEN[String(shift)]}`, "", pick(STARS.day), pick(STARS.love), pick(STARS.money), "", `🚫 Не стоит: ${pick(STARS.no)}`, `🍀 К удаче: ${pick(STARS.luck)}`, "", "Составил Эль. Звёзды он видел из окна."].join("\n");
}

// ---------------- статья дня ----------------

const LAW: [string, string][] = [
  ["Незаконное хранение мемов в особо крупном размере", "раздать мемы беседе до заката"], ["Чтение сообщений без ответа, совершённое повторно", "ответить всем по очереди, начиная с мамы"], ["Голосовое длиннее пяти минут без содержания", "прослушать его самому дважды"],
  ["Ложное обещание «я уже выхожу»", "выйти"], ["Кража одеяла у близкого человека", "неделя сна с краю"], ["Съедение чужого йогурта из общего холодильника", "два йогурта и честный взгляд"], ["Злостное «ха-ха» при каменном лице", "один искренний смех"],
  ["Отправка сообщения по одному слову", "написать абзац"], ["Покушение на последний кусок пиццы", "заказать новую"], ["Подделка фразы «я не обиделся»", "признаться и обняться"], ["Сокрытие спойлера с целью наживы", "рассказать финал, но шёпотом"],
  ["Хождение по кругу в поисках телефона с телефоном в руке", "три круга вокруг стола"], ["Незаконное начало новой жизни с понедельника", "перенос на вторник"], ["Групповой просмотр сериала без согласования с группой", "пересмотр с первой серии"],
  ["Уклонение от мытья посуды по предварительному сговору", "сковородка вне очереди"], ["Публичное пение без слуха и предупреждения", "концерт на бис в наушниках"], ["Применение слова «короче» перед длинной историей", "рассказать в трёх словах"],
  ["Превышение полномочий кота", "передать дело коту"], ["Контрабанда сладкого под одеяло", "поделиться с беседой"], ["Нарушение тишины шуршащим пакетом", "шуршать только в такт"], ["Угон темы разговора", "вернуть тему владельцу с извинениями"],
  ["Неоказание помощи другу в выборе из двух одинаковых футболок", "выбрать обе"], ["Умышленное «ну ты понял» без объяснений", "объяснить с рисунком"], ["Подстрекательство к ночному дожору", "приготовить на всех"],
  ["Самовольная перестановка будильника на пять минут", "встать сразу, хотя бы раз"], ["Мошенничество с фразой «я на диете»", "салат под присягой"], ["Дезертирство из общего звонка", "вести следующий"], ["Порча настроения понедельником", "принести печенье"],
  ["Распространение слухов, оказавшихся правдой", "молчать до ужина"], ["Приручение чужой зарядки", "вернуть с процентами"],
];
export function article(user: number, now: number): { no: string; what: string; fine: string } {
  const r = seedRng(dayNo(now) * 97 + (user % 1_000_003)), [what, fine] = LAW[Math.floor(r() * LAW.length)];
  return { no: `${1 + Math.floor(r() * 98)}.${1 + Math.floor(r() * 9)}`, what, fine };
}

// ---------------- рифма ----------------

const VOWEL = /[аеиоуыэюя]/, DEAF: Record<string, string> = { "б": "п", "в": "ф", "г": "к", "д": "т", "ж": "ш", "з": "с" };
/** Конец слова на слух: глухие на конце, «я» как «а», мягкий знак важен. */
const sound = (w: string) => w.replace(/([бвгджз])(ь?)$/, (_, c, m) => DEAF[c] + m).replace(/я/g, "а").replace(/ю/g, "у").replace(/э/g, "е").replace(/ы/g, "и");
let ends: Map<string, string[]> | null = null;
export function rhymes(word: string, n = 8): string[] {
  const w = word.toLowerCase().replace(/ё/g, "е"), s = sound(w);
  if (!ends) {
    ends = new Map();
    for (const x of new Set(`${WORDS} ${CITIES}`.split(" "))) if (x.length > 2 && x.length < 13 && !x.includes("-")) { const k = sound(x).slice(-2); ends.has(k) ? ends.get(k)!.push(x) : ends.set(k, [x]); }
  }
  const near: [number, string][] = [];
  for (const x of ends.get(s.slice(-2)) ?? []) {
    if (x === w || (w.length > 3 && x.endsWith(w)) || (x.length > 3 && w.endsWith(x)) || x.slice(0, 4) === w.slice(0, 4)) continue; // однокоренное не рифма
    const y = sound(x);
    let k = 2;
    while (k < y.length && k < s.length && y.at(-k - 1) === s.at(-k - 1)) k++;
    if (!VOWEL.test(y.slice(-k))) continue;
    near.push([k * 10 - Math.abs(x.length - w.length) * 2, x]);
  }
  const out: string[] = [];
  for (const [, x] of near.sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1]))) {
    if (!out.some((o) => o.slice(0, 5) === x.slice(0, 5) || o.endsWith(x) || x.endsWith(o))) out.push(x);
    if (out.length >= n) break;
  }
  return out;
}

// ---------------- QR ----------------

function qrOf(text: string, level: "M" | "Q"): { n: number; dark: (x: number, y: number) => boolean } {
  // deno-lint-ignore no-explicit-any
  const lib = qrcode as any;
  lib.stringToBytes = (s: string) => [...new TextEncoder().encode(s)];
  const q = lib(0, level);
  q.addData(text, "Byte");
  q.make();
  const n = q.getModuleCount() as number;
  return { n, dark: (x, y) => x >= 0 && y >= 0 && x < n && y < n && q.isDark(y, x) };
}
export async function qrPic(text: string): Promise<Uint8Array> {
  const { n, dark } = qrOf(text, "M"), k = Math.max(6, Math.floor(600 / (n + 8))), size = (n + 8) * k, img = new Image(size, size).fill(0xffffffff);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (dark(x, y)) img.drawBox((x + 4) * k + 1, (y + 4) * k + 1, k, k, 0x14102aff);
  return await img.encode();
}
/** Код поверх фото: фото видно сквозь клетки, а разница светлого и тёмного остаётся такой, чтобы камера прочла. */
export async function qrOnPhoto(photo: Uint8Array, text: string): Promise<Uint8Array> {
  const img = await openPhoto(photo), up = 800 / Math.min(img.width, img.height);
  img.resize(Math.round(img.width * up), Math.round(img.height * up));
  if (img.width > 1200) img.crop((img.width - 1200) >> 1, 0, 1200, img.height);
  if (img.height > 1200) img.crop(0, (img.height - 1200) >> 1, img.width, 1200);
  const { n, dark } = qrOf(text, text.length > 120 ? "M" : "Q"), side = n + 4, k = Math.floor(740 / side), size = side * k, W = img.width;
  const x0 = (W - size) >> 1, y0 = (img.height - size) >> 1, px = img.bitmap, R = k * 2.5, eye = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  for (let y = 0; y < size; y++) {
    const my = Math.floor(y / k) - 2;
    for (let x = 0; x < size; x++) {
      const cx = Math.max(R - x, x - (size - 1 - R), 0), cy = Math.max(R - y, y - (size - 1 - R), 0);
      if (cx * cx + cy * cy > R * R) continue; // скруглённые углы поля
      const mx = Math.floor(x / k) - 2, i = ((y + y0) * W + x + x0) * 4, on = dark(mx, my), hard = eye(mx, my);
      const l = (px[i] * 3 + px[i + 1] * 6 + px[i + 2]) / 10;
      for (let c = 0; c < 3; c++) {
        const v = px[i + c];
        if (on) px[i + c] = hard ? [24, 16, 52][c] : Math.min(v, v * 62 / Math.max(62, l)) * 0.8;
        else px[i + c] = 255 - (255 - v) * 40 / Math.max(40, 255 - l);
      }
    }
  }
  return await img.encodeJPEG(90);
}

export class Jokes implements Pack {
  readonly id = "jok";
  constructor(private c: ChatModule, private st: Store, private now: () => number, private memes: Memes) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const { t, peer, u, raw } = x, to = x.to && x.to > 0 && x.to !== u ? x.to : null;
    if (/^(?:гороскоп|мой гороскоп)(?: |$)/.test(t)) {
      const shift = /(?:^| )вчера(?: |$)/.test(t) ? -1 : /(?:^| )завтра(?: |$)/.test(t) ? 1 : 0;
      const w = t.replace(/^(?:мой )?гороскоп\s*/, "").replace(/(?:^| )(?:на )?(?:вчера|завтра|сегодня)(?= |$)/, "").trim();
      let k = w ? SIGN_RE.findIndex((re) => re.test(w)) : -1;
      if (w && k < 0) return null;
      if (k < 0) {
        const bd = (await this.st.chatMember(peer, to ?? u)).ext?.bd;
        if (!bd) throw new GameError(to ? "Этот человек не говорил, когда у него день рождения. Можно по знаку: «гороскоп телец»." : "Назовите знак: «гороскоп телец». Или запишите день рождения: «мой др 12.05», и я запомню.");
        k = signOf(bd);
      }
      return { text: horoscope(k, this.now(), shift) };
    }
    if (/^(?:статья дня|моя статья)$/.test(t)) {
      const a = article(to ?? u, this.now());
      return { text: `⚖ ${await this.c.link(to ?? u)}, вот ваша статья на сегодня\n\nСтатья ${a.no} Кодекса беседы\n${a.what}\n\nПриговор: ${a.fine}.` };
    }
    const rh = t.match(/^рифма (?:к |к слову |на )?«?([а-я-]{2,20})»?$/);
    if (rh) {
      const l = rhymes(rh[1]);
      return { text: l.length ? `🎼 Рифмы к слову «${rh[1]}»:\n\n${l.map((y) => `• ${y}`).join("\n")}` : `🎼 К слову «${rh[1]}» рифмы не нашёл. Попробуйте другую форму: «ночь», «ночка».` };
    }
    const qr = raw.match(/^(?:qr|куар|кьюар)(?:[- ]?код)?(?:\s+([\s\S]+))?$/i);
    if (qr) {
      const url = photoUrl(x.m), chat = /^(?:(?:на |для )?(?:эт\S+ )?(?:бесед[аыу]|чат[ау]?)|приглашение)$/i.test((qr[1] ?? "").trim());
      let s = chat ? "" : (qr[1] ?? (url ? "" : x.m.reply_message?.text) ?? "").trim(), text = "";
      if (url && !s && !chat) {
        // фото без слов: код открывает саму картинку
        const big = photoUrl(x.m, true)!;
        if (!vkPhoto(big)) throw new GameError("Эту картинку в код не спрятать. Пришлите обычное фото.");
        return this.memes.drawn(peer, u, async () => qrPic(await this.c.shortLink(big)),
          "🖼 Картинка спрятана в код: наведите камеру, и она откроется. Увидит любой, у кого есть код.\n\nНужен код поверх фото? С ним же: «qr беседы» или «qr ваши слова».");
      }
      if (!s) {
        // слов нет: код самой беседы. Ссылку-приглашение раздают те же, кому можно «ссылка»
        const me = await this.c.perms(peer, u);
        if ((me.access.invite ?? ACCESS.invite.d) > me.rank) throw new GameError("Что спрятать в код? «qr Приходите в пять, будет пирог». Приложите фото, и код откроет его. Код самой беседы делают админы.");
        s = (await this.c.inviteLink(peer));
        text = "🔗 Код этой беседы: наведите камеру, и откроется приглашение.";
      } else {
        if (s.length > 300) throw new GameError("Для кода длинновато: до 300 знаков.");
        // код не должен проносить ссылки туда, где они запрещены
        const c = await this.st.chat(peer);
        if ((c.antilink || Object.keys(c.ext?.lb ?? {}).length) && /https?:|www\.|\p{L}\.\p{L}{2,}/iu.test(s)) throw new GameError("В этой беседе ссылки запрещены, и в коде тоже.");
      }
      return this.memes.drawn(peer, u, async () => url ? qrOnPhoto(await fetchPhoto(url), s) : qrPic(s), text);
    }
    if (/^(?:обидеться|обижаюсь|я обиделся|я обиделась|обида)$/.test(t)) return this.mad(peer, u, to, true);
    if (/^(?:помириться|мириться|мир|прощаю|простить)$/.test(t)) return this.mad(peer, u, to, false);
    return null;
  }

  /** Обида бывает только в паре; с остальными это обычное РП-действие. */
  private async mad(peer: number, u: number, to: number | null, on: boolean): Promise<View | null> {
    const me = await this.st.chatMember(peer, u), pair = me.partner ?? await this.st.loveOf(peer, u);
    if (!pair || (to && to !== pair)) return null;
    if (!(await this.st.bondMad(peer, u, pair, on))) {
      return on ? { text: "😤 Обида уже висит. Помирить может подарок или слово «помириться».", note: true } : null;
    }
    const a = await this.c.link(u), b = await this.c.link(pair, on ? "acc" : "ins");
    return { text: on ? `😤 ${a} обижается на ${b}.\n\nПока обида висит, привязанность от общих дел не растёт. Поможет подарок или «помириться». Через три дня забудется само.` : `🕊 ${a} мирится с ${b}. Привязанность снова растёт.` };
  }
}
