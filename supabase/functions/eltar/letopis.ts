// Карточки «Летопись на полях»: рисунок лежит готовой подложкой без слов (assets/letopis/fon), имена и цифры - настоящие,
// их бот пишет на месте для каждого человека и каждой беседы.

import { ASSETS } from "./assets.ts";
import { decode, Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { font, plain, wrapText } from "./images.ts";
import { fmt } from "./vk.ts";

const INK = 0x2b2118ff, RED = 0xb8321fff, GREY = 0x5a4a3aff;
const files = new Map<string, Uint8Array>();
async function bg(name: string): Promise<Image> {
  let b = files.get(name);
  if (!b) {
    const r = await fetch(`${ASSETS}/letopis/fon/${name}`);
    if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
    files.set(name, b = new Uint8Array(await r.arrayBuffer()));
  }
  return await decode(b) as Image;
}

/** Узорные буквы («𝐎𝐮𝐫 𝐖𝐨𝐫𝐥𝐝») превращаем в обычные, а чего нет в шрифте, не рисуем; ничего не осталось - запасное слово. */
const SMALL: Record<string, string> = Object.fromEntries([..."ᴀʙᴄᴅᴇғɢʜɪᴊᴋʟᴍɴᴏᴘʀᴛᴜᴠᴡʏᴢ"].map((c, i) => [c, "abcdefghijklmnoprtuvwyz"[i]]));
export const legible = (t: string, spare: string): string => {
  const bare = [...t.normalize("NFKC")].map((c) => SMALL[c] ?? (/[a-zA-Zа-яёА-ЯЁіїєґІЇЄҐ]/.test(c) ? c : /\p{L}/u.test(c) ? c.normalize("NFD").replace(/[^a-zA-Zа-яА-Я]/g, "") : c)).join("");
  const s = plain(bare, 60);
  return /[\p{L}\p{N}]/u.test(s) ? s : spare;
};

type Put = (t: string, size: number, x: number, y: number, o?: { col?: number; sc?: boolean; mid?: boolean; right?: boolean; max?: number }) => number;
async function sheet(name: string): Promise<{ img: Image; put: Put }> {
  const [img, bold, caps] = await Promise.all([bg(name), font("Alegreya-Bold.ttf"), font("AlegreyaSC-ExtraBold.ttf")]);
  const put: Put = (t, size, x, y, o = {}) => {
    const s = plain(t, 60);
    if (!s) return 0;
    let i = Image.renderText(o.sc ? caps : bold, size, s, o.col ?? INK);
    // длинное имя не вылезает за край: буквы мельче, а не обрезаны
    let drop = 0;
    if (o.max && i.width > o.max) {
      const less = Math.max(18, Math.floor(size * o.max / i.width));
      drop = Math.round((size - less) * 0.8);
      i = Image.renderText(o.sc ? caps : bold, less, s, o.col ?? INK);
    }
    img.composite(i, Math.round(o.mid ? x - i.width / 2 : o.right ? x - i.width : x), y + drop);
    return i.width;
  };
  return { img, put };
}

/** Правая колонка листа: имя киноварью, крупное число и под ним строки «название - значение» до самого низа. */
function column(put: Put, title: string, sub: string, big: string, rows: [string, string][]): void {
  let y = 66;
  for (const l of wrapText(title, 13, 2)) { put(l, 52, 820, y, { sc: true, col: RED, max: 390 }); y += 58; }
  put(sub, 28, 820, y + 4, { col: GREY, max: 390 });
  put(big, 128, 820, y + 20, { col: RED, max: 390 });
  y += 196;
  const step = Math.min(112, (656 - y) / Math.max(1, rows.length));
  for (const [k, v] of rows) { put(k, 29, 820, y, { col: GREY, max: 390 }); put(v, 46, 820, y + 30, { max: 390 }); y += step; }
}

export interface StataCard { chat: string; when: string; rows: { name: string; n: number }[]; days?: { name: string; n: number }[]; people: number; total: number }
/** Стата беседы: имена, черты по сообщениям и сами числа. Людей мало - остальные строки занимают последние дни (days). */
export async function stataCard(c: StataCard): Promise<Uint8Array> {
  const [{ img, put }, ink, red] = await Promise.all([sheet("stata.jpg"), bg("cherta.png"), bg("cherta-k.png")]);
  put(legible(c.chat, "Наша беседа"), 48, 640, 50, { sc: true, col: RED, mid: true, max: 1060 });
  put(c.when, 28, 640, 108, { col: GREY, mid: true });
  const folk = c.rows.slice(0, 6), l = [...folk, ...(c.days ?? []).slice(0, 6 - folk.length)], top1 = (x: { n: number }[]) => Math.max(1, ...x.map((y) => y.n));
  const most = [top1(folk), top1(l.slice(folk.length))], step = 372 / Math.max(3, l.length), top = 190 + (372 - step * l.length) / 2;
  // людей мало - строки крупнее, чтобы свиток не пустовал
  const size = Math.min(52, Math.round(step * 0.55)), mid = (step - size * 1.35) / 2;
  l.forEach((r, i) => {
    const y = Math.round(top + i * step + mid);
    const day = i >= folk.length, max = most[day ? 1 : 0];
    if (day) put(r.name, size, 130, y, { max: 380, col: GREY });
    else {
      put(`${i + 1}.`, size, 130, y, { col: i ? INK : RED });
      put(legible(r.name, "Участник"), size, 140 + size, y, { max: 330 });
    }
    // черта - не одно сообщение: у первого их сорок, у остальных по доле
    const k = !r.n ? 0 : Math.max(1, Math.round(Math.min(40, max) * r.n / max));
    for (let j = 0; j < k; j++) img.composite(i ? ink : red, 530 + j * 13, Math.round(y + size * 0.66 - 17));
    put(fmt(r.n), size, 1150, y, { right: true, col: i ? INK : RED });
  });
  put(`Писали: ${fmt(c.people)}`, 30, 110, 612);
  put(`Всего сообщений: ${fmt(c.total)}`, 30, 1170, 612, { right: true });
  return await img.encodeJPEG(88);
}

export interface RepCard { name: string; rep: number; rows: [string, string][] }
/** К какому числу идёт человек: к следующему десятку, а из минуса - к нулю. */
export const repGoal = (rep: number): number => rep < 0 ? 0 : (Math.floor(rep / 10) + 1) * 10;
/** Репутация человека: печать за каждый плюс нынешнего десятка, свободные места ждут следующих. Ровный десяток - ряд полон. */
export async function repCard(c: RepCard): Promise<Uint8Array> {
  const [{ img, put }, seal, free] = await Promise.all([sheet("rep.jpg"), bg("pechat.png"), bg("mesto.png")]);
  const n = c.rep > 0 ? (c.rep - 1) % 10 + 1 : 0, cx = 421, cy = 420;
  for (let i = 0; i < 10; i++) {
    const a = Math.PI * (0.92 - 0.84 * i / 9);
    img.composite(i < n ? seal : free, Math.round(cx + Math.cos(a) * 325 - 28), Math.round(cy - Math.sin(a) * 325 - 28));
  }
  column(put, legible(c.name, "Участник"), "Репутация в беседе", `${c.rep > 0 ? "+" : ""}${fmt(c.rep)}`, c.rows);
  return await img.encodeJPEG(88);
}

export interface LevelCard { name: string; level: number; rows: [string, string][] }
/** Новый уровень: на ступенях пять прошлых уровней и свой. */
export async function levelCard(c: LevelCard): Promise<Uint8Array> {
  const { img, put } = await sheet("uroven.jpg"), k = 0.88, sx = 60 - 130 * k, sy = (720 - 620 * k) / 2 - 330 * k + 6;
  for (let i = 0; i < 6; i++) {
    const v = c.level - 5 + i;
    if (v > 0) put(String(v), 36, sx + (216 + i * 132) * k, Math.round(sy + (925 - (i + 1) * 57 + 4) * k), { sc: true, mid: true, col: i === 5 ? RED : INK });
  }
  column(put, c.name, "Новый уровень", String(c.level), c.rows);
  return await img.encodeJPEG(88);
}

const MONTH_BG = (month: number) => `sezon-${String(month + 1).padStart(2, "0")}.jpg`;
export interface SeasonCard { month: number; name: string; title: string; gift: string; top: { name: string; n: number }[] }
/** Топ «Сезон»: рисунок месяца, что разыгрывают и первая тройка с очками. */
export async function seasonCard(c: SeasonCard): Promise<Uint8Array> {
  const { img, put } = await sheet(MONTH_BG(c.month)), x = 820, max = 390;
  put(c.name, 52, x, 66, { sc: true, col: RED, max });
  put("Титул за первое место", 27, x, 142, { col: GREY, max });
  put(c.title, 44, x, 172, { max });
  put("Десятке лучших", 27, x, 246, { col: GREY, max });
  put(c.gift, 36, x, 276, { max });
  put("Впереди", 34, x, 356, { sc: true, col: RED, max });
  if (!c.top.length) put("Пока никого, место свободно", 34, x, 410, { max });
  c.top.slice(0, 3).forEach((r, i) => {
    const y = 402 + i * 84, col = i ? INK : RED;
    put(`${i + 1}.`, 46, x, y + 8, { col });
    const w = put(fmt(r.n), 46, x + max, y + 8, { col, right: true });
    put(plain(legible(r.name, "Герой"), 16), 46, x + 50, y + 8, { col, max: max - 70 - w });
  });
  return await img.encodeJPEG(88);
}

export interface LeagueCard { when: string; rows: { name: string; score: number; people: number }[]; mine?: { place: number; name: string; score: number } }
/** Лига бесед недели: пять лучших бесед на свитке, для пересылки. Своя беседа ниже пятой - строкой снизу. */
export async function leagueCard(c: LeagueCard): Promise<Uint8Array> {
  const { img, put } = await sheet("stata.jpg");
  put("Лига бесед", 52, 640, 46, { sc: true, col: RED, mid: true });
  put(c.when, 28, 640, 108, { col: GREY, mid: true });
  const l = c.rows.slice(0, 5);
  if (!l.length) put("Пока никто не набрал очков. Место свободно!", 40, 640, 350, { mid: true, max: 1000 });
  const step = 372 / Math.max(4, l.length), top = 190 + (372 - step * l.length) / 2, size = Math.min(50, Math.round(step * 0.5)), mid = (step - size * 1.35) / 2;
  l.forEach((r, i) => {
    const y = Math.round(top + i * step + mid), col = i ? INK : RED;
    put(`${i + 1}.`, size, 130, y, { col });
    const w = put(fmt(r.score), size, 1150, y, { right: true, col });
    put(`людей ${fmt(r.people)}`, Math.round(size * 0.55), 1150 - w - 24, y + Math.round(size * 0.35), { right: true, col: GREY });
    put(legible(r.name, "Беседа"), size, 140 + size, y, { max: 1150 - w - 200 - (140 + size) });
  });
  put(c.mine ? `Ваша беседа: ${c.mine.place} место, ${fmt(c.mine.score)}` : "Очки - сообщения тех, кто писал 2 дня недели", 28, 110, 612, { max: 700 });
  put("Хроники Эльтара", 30, 1170, 612, { right: true, sc: true, col: RED });
  return await img.encodeJPEG(88);
}

export interface SeasonWinCard { month: number; season: string; name: string; rank: number; title: string; sp: number; prize: string }
/** Именная карточка первой тройке, когда месяц закончился. */
export async function seasonWinCard(c: SeasonWinCard): Promise<Uint8Array> {
  const { img, put } = await sheet(MONTH_BG(c.month));
  column(put, legible(c.name, "Герой"), `${c.season}, место в сезоне`, String(c.rank), [["Титул", c.title], ["Очков за месяц", fmt(c.sp)], ["Награда", c.prize]]);
  return await img.encodeJPEG(88);
}

export interface QuizCard { topic: string; price: number; q: string; word: string; open: number[]; rows: [string, string][] }
/** Вопрос викторины: буквы клетками, открытые подсказкой - киноварью. */
export async function quizCard(c: QuizCard): Promise<Uint8Array> {
  const [{ img, put }, cell] = await Promise.all([sheet("vikt.jpg"), bg("kletka.png")]);
  // короткий вопрос крупнее, чтобы доска не пустовала
  const mid = 421, big = c.q.length <= 52, lines = wrapText(c.q, big ? 27 : 35, 4), size = big ? 44 : 34, line = big ? 54 : 42;
  put(c.topic, 32, mid, 108, { sc: true, col: RED, mid: true, max: 600 });
  lines.forEach((l, i) => put(l, size, mid, 150 + i * line, { mid: true, max: 620 }));
  // длинный ответ из нескольких слов - по строкам, буквы сохраняют свои номера
  const rows: { c: string; i: number }[][] = [[]];
  let at = 0;
  for (const w of c.word.split(" ")) {
    const l = [...w].map((x, j) => ({ c: x, i: at + j })), last = rows[rows.length - 1];
    if (!last.length) last.push(...l);
    else if (last.length + l.length + 1 <= 11) last.push({ c: " ", i: at - 1 }, ...l);
    else rows.push(l);
    at += l.length + 1;
  }
  const top = 164 + lines.length * line, room = 426 - top, tall = Math.min(92, room / rows.length);
  const step = Math.min(tall * 0.9, 610 / Math.max(...rows.map((r) => r.length))), w = Math.round(step * 0.92), h = Math.round(w * 66 / 58), box = cell.resize(w, h);
  const y0 = top + (room - rows.length * (h + 6)) / 2;
  rows.forEach((r, k) => r.forEach((x, j) => {
    const cx = mid + (j - (r.length - 1) / 2) * step, y = Math.round(y0 + k * (h + 6));
    if (x.c === " ") return;
    const sign = /[\p{L}\p{N}]/u.test(x.c);
    if (sign) img.composite(box, Math.round(cx - w / 2), y);
    if (!sign || c.open.includes(x.i)) put(x.c, Math.round(h * 0.68), Math.round(cx), Math.round(y + h * 0.04), { mid: true, sc: true, col: sign ? RED : INK });
  }));
  column(put, "Викторина", "Цена вопроса", fmt(c.price), c.rows);
  return await img.encodeJPEG(88);
}
