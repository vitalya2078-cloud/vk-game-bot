// Картинки на лету: карточка героя и график активности беседы. Рисуются imagescript и
// загружаются в ВК как фото сообщения (photos.getMessagesUploadServer → saveMessagesPhoto).

import { ASSETS } from "./assets.ts";
import { decode, Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { CLASSES, SLOT_INFO, Slot } from "./content.ts";
import { Player, power, stats } from "./engine.ts";
import type { VkApi } from "./vk.ts";

const RAW = ASSETS;
const GOLD = 0xe9c478ff, CREAM = 0xf5ecd2ff, DIM = 0xbdb3d6ff, BG = 0x14102aff;
const RARITY_COLORS = [0xd8d8d8ff, 0x6fd46fff, 0x5aa7ffff, 0xc07bffff, 0xffa53dff, 0xff5a5aff, 0xffe066ff];

const cache: Record<string, Uint8Array> = {};

async function bytes(url: string): Promise<Uint8Array> {
  if (cache[url]) return cache[url];
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return (cache[url] = new Uint8Array(await r.arrayBuffer()));
}

export const font = (name: string) => bytes(`${RAW}/fonts/${name}`);

/** Картинка игры из assets/media. */
export const art = (name: string) => bytes(`${RAW}/media/${name}.jpg`);

/** Только то, что есть в шрифте: буквы, цифры, пробелы и простая пунктуация. От ссылки на человека остаётся имя. */
export function plain(s: string, max = 40): string {
  const t = s.replace(/\[(?:id|club|public)\d+\|([^\]]*)\]/g, "$1").replace(/[^\p{L}\p{N} .,:;!?+%«»()'\-]/gu, "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

export interface CardInfo {
  title: string | null;
  guild: string | null;
  pet: string | null;
  arena: number;
  ach: number;
  awaken: string | null;
  /** рамка пропуска (цвет RGBA) */
  frame?: number;
  /** строка пропуска на карточке */
  pass?: string | null;
}

/** Строки карточки (без картинки - их проверяют тесты). */
export function cardLines(p: Player, info: CardInfo): { head: string; sub: string; rows: string[]; gear: { text: string; rarity: number }[] } {
  const s = stats(p);
  const c = CLASSES[p.cls];
  const rows = [
    `Сила героя: ${power(p).toLocaleString("ru-RU")}`,
    `Атака: физ. ${s.atk}  ·  маг. ${s.matk}  ·  Здоровье ${s.maxHp}`,
    `Защита: физ. ${s.def}  ·  маг. ${s.mdef}  ·  Крит ${s.crit}%`,
    `Уклонение ${s.dodge}%  ·  Второй ход ${s.haste}%`,
    `Арена: ${info.arena}  ·  Достижений: ${info.ach}`,
    `Побед: ${p.data.wins}  ·  Боссов: ${p.data.bosses}`,
  ];
  if (info.guild) rows.push(`Гильдия: ${plain(info.guild, 24)}`);
  if (info.pet) rows.push(`Питомец: ${plain(info.pet, 26)}`);
  if (info.awaken) rows.push(plain(info.awaken, 34));
  if (info.pass) rows.push(plain(info.pass, 34));
  // на карточке помещаются 4 строки снаряжения: сначала самые редкие вещи
  const worn = (Object.keys(SLOT_INFO) as Slot[]).map((sl) => p.data.eq[sl]).filter((x) => !!x).sort((a, b) => b!.rarity - a!.rarity);
  const gear = worn.slice(0, worn.length > 4 ? 3 : 4).map((it) => ({ text: plain(`${it!.name}${it!.up ? ` +${it!.up}` : ""}`, 34), rarity: it!.rarity }));
  if (worn.length > 4) gear.push({ text: `и ещё ${worn.length - 3} вещи`, rarity: 0 });
  if (!gear.length) gear.push({ text: "Снаряжения пока нет", rarity: 0 });
  return {
    head: plain(p.name, 20),
    sub: `${c.name}, ${p.level} уровень${info.title ? ` · ${plain(info.title, 26)}` : ""}`,
    rows,
    gear,
  };
}

function panel(w: number, h: number, color = 0x8a6a3aff): Image {
  const border = new Image(w, h).fill(color).roundCorners(18);
  border.composite(new Image(w - 4, h - 4).fill(0x0c0a1eee).roundCorners(16), 2, 2);
  return border;
}

/** Прямоугольная рамка толщиной t. */
export function frameOnly(w: number, h: number, color: number, t: number): Image {
  const f = new Image(w, h);
  const hz = new Image(w, t).fill(color), vt = new Image(t, h).fill(color);
  f.composite(hz, 0, 0).composite(hz, 0, h - t).composite(vt, 0, 0).composite(vt, w - t, 0);
  return f;
}

export async function renderCard(p: Player, info: CardInfo, idNum?: number): Promise<Uint8Array> {
  const W = 1200, H = 640;
  const img = new Image(W, H).fill(BG);
  const [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  try {
    const art = await decode(await bytes(`${RAW}/media/cls_${p.cls}.jpg`)) as Image;
    const k = H / art.height;
    art.resize(Math.round(art.width * k), H);
    if (art.width > 460) art.crop(Math.round((art.width - 460) / 2), 0, 460, H);
    img.composite(art, 0, 0);
  } catch (e) {
    console.error("card art", e);
  }
  const L = cardLines(p, info);
  const x = 490;
  if (info.frame) {
    // рамка пропуска вокруг всей карточки
    img.composite(panel(W - x - 24, H - 48, info.frame), x - 10, 24);
    img.composite(frameOnly(W, H, info.frame, 6), 0, 0);
  } else img.composite(panel(W - x - 24, H - 48), x - 10, 24);
  img.composite(Image.renderText(bold, 48, L.head, GOLD), x + 14, 40);
  img.composite(Image.renderText(regular, 26, L.sub, CREAM), x + 16, 104);
  const step = L.rows.length > 7 ? 29 : 33;
  L.rows.forEach((r, i) => img.composite(Image.renderText(regular, 24, r, CREAM), x + 16, 156 + i * step));
  const gy = 156 + L.rows.length * step + 14;
  img.composite(Image.renderText(bold, 24, "Снаряжение", GOLD), x + 16, gy);
  L.gear.forEach((g, i) => img.composite(Image.renderText(regular, 22, g.text, RARITY_COLORS[g.rarity] ?? CREAM), x + 16, gy + 34 + i * 29));
  img.composite(Image.renderText(regular, 20, `Хроники Эльтара${idNum ? `  ·  ID ${idNum}` : ""}`, DIM), x + 16, H - 62);
  return await img.encodeJPEG(88);
}

export interface AnketaCard { name: string; nick: string; motto: string; about: string; rows: string[]; back: string; face: Uint8Array | null }
/** Открытка из анкеты: картинка земли, лицо, девиз, рассказ о себе. */
export async function renderAnketa(c: AnketaCard): Promise<Uint8Array> {
  const W = 1200, H = 700, img = new Image(W, H).fill(BG), [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  try {
    const art = await decode(await bytes(`${RAW}/media/${c.back}.jpg`)) as Image, k = Math.max(W / art.width, H / art.height);
    art.resize(Math.ceil(art.width * k), Math.ceil(art.height * k));
    img.composite(art.crop(Math.floor((art.width - W) / 2), Math.floor((art.height - H) / 2), W, H), 0, 0);
  } catch (e) {
    console.error("anketa art", e);
  }
  img.composite(new Image(W - 80, H - 80).fill(0x0c0a1edc).roundCorners(24), 40, 40);
  img.composite(frameOnly(W - 80, H - 80, GOLD, 3), 40, 40);
  const R = 200, ava = c.face ? await decode(c.face).catch(() => null) as Image | null : null;
  img.composite(new Image(R + 10, R + 10).fill(GOLD).cropCircle(), 75, 75);
  if (ava) img.composite(ava.resize(R, R).cropCircle(), 80, 80);
  else {
    img.composite(new Image(R, R).fill(0x3a2f66ff).cropCircle(), 80, 80);
    const l = Image.renderText(bold, 110, plain(c.name, 20).slice(0, 1).toUpperCase() || "?", GOLD);
    img.composite(l, 80 + Math.round((R - l.width) / 2), 80 + Math.round((R - l.height) / 2));
  }
  const text = (f: Uint8Array, size: number, s: string, color: number, x: number, y: number) => { if (s) img.composite(Image.renderText(f, size, s, color), x, y); };
  const name = plain(c.name, 30);
  text(bold, name.length > 20 ? 44 : 56, name, GOLD, 320, 84);
  text(regular, 28, plain(c.nick, 40), CREAM, 322, 156);
  wrapText(plain(c.motto, 120), 52, 2).forEach((l, i) => text(regular, 27, l, DIM, 322, (c.nick ? 200 : 166) + i * 34));
  img.composite(new Image(W - 160, 2).fill(GOLD), 80, 306);
  // рассказ о себе держим по его строкам: люди пишут столбиком
  const room = c.rows.length > 2 ? 6 : 7, about = c.about.split("\n").map((l) => plain(l, 400)).filter(Boolean).flatMap((l) => wrapText(l, 66, room)).slice(0, room);
  about.forEach((l, i) => text(regular, 29, l, CREAM, 82, 326 + i * 36));
  c.rows.slice(0, 4).forEach((r, i) => text(regular, 23, plain(r, 48), GOLD, i % 2 ? 620 : 82, 556 + Math.floor(i / 2) * 32));
  text(regular, 20, "Хроники Эльтара  ·  vk.com/eltarhroniks", DIM, 82, H - 72);
  return await img.encodeJPEG(88);
}

/** Победная карточка: картинка трофея во весь кадр, снизу подпись. */
/** foot - нижняя строка вместо имени и класса героя (для тех, у кого героя нет). */
export interface VictoryCard { head: string; sub: string; art: string; color: number; foot?: string }
export async function renderVictory(p: Player | null, b: VictoryCard): Promise<Uint8Array> {
  const W = 1200, H = 700, PH = 210;
  const img = new Image(W, H).fill(BG);
  const [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  try {
    const art = await decode(await bytes(`${RAW}/media/${b.art}.jpg`)) as Image;
    art.resize(W, Math.round(art.height * W / art.width));
    if (art.height > H) art.crop(0, Math.round((art.height - H) / 3), W, H);
    img.composite(art, 0, 0);
  } catch (e) {
    console.error("brag art", e);
  }
  img.composite(panel(W - 48, PH, b.color), 24, H - PH - 24);
  img.composite(frameOnly(W, H, b.color, 6), 0, 0);
  const y = H - PH - 24, mid = (t: Image, top: number) => img.composite(t, Math.round((W - t.width) / 2), y + top);
  const head = plain(b.head, 34);
  mid(Image.renderText(bold, head.length > 24 ? 44 : 56, head, b.color), head.length > 24 ? 26 : 18);
  mid(Image.renderText(regular, 28, plain(b.sub, 64), CREAM), 92);
  mid(Image.renderText(regular, 26, b.foot !== undefined || !p ? plain(b.foot ?? "", 40) : `${plain(p.name, 20)}, ${CLASSES[p.cls].name.toLowerCase()} ${p.level} уровня`, CREAM), 132);
  mid(Image.renderText(regular, 20, "Хроники Эльтара", DIM), 172);
  return await img.encodeJPEG(86);
}

/** График сообщений беседы по дням. */
export async function renderChart(days: { day: string; msgs: number; label?: string }[], title: string): Promise<Uint8Array> {
  const W = 1000, H = 520;
  const img = new Image(W, H).fill(BG);
  const [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  img.composite(Image.renderText(bold, 34, plain(title, 40), GOLD), 40, 24);
  const max = Math.max(1, ...days.map((d) => d.msgs));
  const left = 60, bottom = H - 70, top = 100;
  const bw = Math.floor((W - left - 40) / Math.max(1, days.length));
  img.composite(new Image(W - left - 30, 2).fill(0x5a4f80ff), left - 10, bottom);
  days.forEach((d, i) => {
    const h = Math.max(4, Math.round((bottom - top) * d.msgs / max));
    const bx = left + i * bw + Math.round(bw * 0.15);
    img.composite(new Image(Math.max(6, Math.round(bw * 0.7)), h).fill(0xc9a45cff).roundCorners(6), bx, bottom - h);
    const n = Image.renderText(regular, 20, String(d.msgs), CREAM);
    img.composite(n, bx + Math.round((bw * 0.7 - n.width) / 2), bottom - h - 28);
    const lbl = Image.renderText(regular, 18, d.label ?? d.day.slice(8, 10) + "." + d.day.slice(5, 7), DIM);
    img.composite(lbl, bx + Math.round((bw * 0.7 - lbl.width) / 2), bottom + 12);
  });
  return await img.encodeJPEG(88);
}

/** Разбить текст на строки не шире limit знаков. */
export function wrapText(s: string, limit: number, max: number): string[] {
  const out: string[] = [];
  for (const w of s.split(" ")) {
    const last = out.at(-1);
    if (last !== undefined && last.length + w.length + 1 <= limit) out[out.length - 1] = `${last} ${w}`;
    else out.push(w.slice(0, limit));
  }
  return out.length > max ? [...out.slice(0, max - 1), `${out[max - 1].slice(0, limit - 1)}…`] : out;
}

/** Газета беседы: шапка и до пяти заметок, первая крупная. */
export interface Paper { title: string; dates: string; year?: boolean; heads: { h: string; t: string }[]; foot: string }
export async function renderPaper(p: Paper): Promise<Uint8Array> {
  const W = 1000, INK = 0x2a2018ff, RED = 0x8c2f22ff, GREY = 0x6b5a48ff;
  const [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  const [first, ...rest] = p.heads;
  const wide = first ? wrapText(plain(first.t, 200), 56, 3) : [];
  const note = (x: { t: string }) => wrapText(plain(x.t, 200), 31, 6);
  // делим заметки так, чтобы столбцы вышли как можно ровнее: меньше пустого места
  const high = (c: { t: string }[]) => c.reduce((a, x) => a + 62 + note(x).length * 34 + 26, 0);
  let cols = [rest, [] as typeof rest];
  for (let i = 1; i < rest.length; i++) { const c = [rest.slice(0, i), rest.slice(i)]; if (Math.max(...c.map(high)) < Math.max(...cols.map(high))) cols = c; }
  const colH = Math.max(...cols.map(high));
  const top = 250 + (first ? 66 + wide.length * 38 + 30 : 0), H = top + colH + 90;
  const img = new Image(W, H).fill(0xf3e7cdff);
  const line = (y: number, h = 3) => img.composite(new Image(W - 80, h).fill(INK), 40, y);
  const put = (f: Uint8Array, size: number, t: string, color: number, x: number, y: number, mid = false) => {
    const s = plain(t, 80);
    if (!s) return;
    const i = Image.renderText(f, size, s, color);
    img.composite(i, mid ? Math.round((W - i.width) / 2) : x, y);
  };
  img.composite(frameOnly(W, H, INK, 5), 0, 0);
  put(regular, 26, p.year ? "Главное за год" : "Вести беседы", GREY, 0, 30, true);
  const name = plain(p.title, 34);
  put(bold, name.length > 24 ? 46 : name.length > 16 ? 60 : 74, name, INK, 0, name.length > 24 ? 86 : 70, true);
  line(172);
  put(regular, 26, p.year ? p.dates : `Неделя ${p.dates}`, GREY, 0, 184, true);
  line(226);
  if (first) {
    put(bold, 44, first.h, RED, 40, 250);
    wide.forEach((l, i) => put(regular, 30, l, INK, 40, 316 + i * 38));
    line(top - 16, 2);
  }
  cols.forEach((c, k) => {
    let y = top + 10;
    for (const x of c) {
      put(bold, 34, x.h, RED, k ? 520 : 40, y);
      note(x).forEach((l, i) => put(regular, 27, l, INK, k ? 520 : 40, y + 52 + i * 34));
      y += 62 + note(x).length * 34 + 26;
    }
  });
  if (cols[1].length) img.composite(new Image(2, colH).fill(GREY), 499, top + 10);
  line(H - 70);
  put(regular, 26, p.foot, GREY, 0, H - 54, true);
  return await img.encodeJPEG(86);
}

export type PhotoUploader = (peer: number, jpg: Uint8Array) => Promise<string>;

/** Загрузить фото для сообщения: вернёт «photo<owner>_<id>[_<key>]». */
export function vkUploader(vk: VkApi): PhotoUploader {
  return async (peer, jpg) => {
    const own = vk.photo?.(peer, jpg);
    if (own) return own;
    // сервер картинок ВК иногда отвечает страницей ошибки: берём новый адрес и пробуем ещё раз
    let up: any = null;
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, 400 * i));
      const server = await vk.call<{ upload_url: string }>("photos.getMessagesUploadServer", { peer_id: peer });
      const form = new FormData();
      form.append("photo", new Blob([jpg as BlobPart], { type: "image/jpeg" }), "image.jpg");
      up = await fetch(server.upload_url, { method: "POST", body: form, signal: AbortSignal.timeout(15_000) }).then((r) => r.json()).catch(() => null);
      if (up?.photo && up.photo !== "[]") break;
    }
    if (!up?.photo || up.photo === "[]") throw new Error("ВК не принял картинку");
    const saved = await vk.call<{ id: number; owner_id: number; access_key?: string }[]>("photos.saveMessagesPhoto", {
      photo: up.photo, server: up.server, hash: up.hash,
    });
    const ph = saved[0];
    return `photo${ph.owner_id}_${ph.id}${ph.access_key ? `_${ph.access_key}` : ""}`;
  };
}
