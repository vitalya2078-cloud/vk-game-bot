// Картинки на лету: карточка героя и график активности беседы. Рисуются imagescript и
// загружаются в ВК как фото сообщения (photos.getMessagesUploadServer → saveMessagesPhoto).

import { decode, Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import { CLASSES, SLOT_INFO, Slot } from "./content.ts";
import { Player, power, stats } from "./engine.ts";
import type { VkApi } from "./vk.ts";

const RAW = "https://raw.githubusercontent.com/vitalya2078-cloud/vk-game-bot/main/assets";
const GOLD = 0xe9c478ff, CREAM = 0xf5ecd2ff, DIM = 0xbdb3d6ff, BG = 0x14102aff;
const RARITY_COLORS = [0xd8d8d8ff, 0x6fd46fff, 0x5aa7ffff, 0xc07bffff, 0xffa53dff, 0xff5a5aff, 0xffe066ff];

const cache: Record<string, Uint8Array> = {};

async function bytes(url: string): Promise<Uint8Array> {
  if (cache[url]) return cache[url];
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return (cache[url] = new Uint8Array(await r.arrayBuffer()));
}

const font = (name: string) => bytes(`${RAW}/fonts/${name}`);

/** Только то, что есть в шрифте: буквы, цифры, пробелы и простая пунктуация. */
export function plain(s: string, max = 40): string {
  const t = s.replace(/[^\p{L}\p{N} .,:;!?+%«»()'\-]/gu, "").replace(/\s+/g, " ").trim();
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
function frameOnly(w: number, h: number, color: number, t: number): Image {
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
export async function renderChart(days: { day: string; msgs: number }[], title: string): Promise<Uint8Array> {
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
    const lbl = Image.renderText(regular, 18, d.day.slice(8, 10) + "." + d.day.slice(5, 7), DIM);
    img.composite(lbl, bx + Math.round((bw * 0.7 - lbl.width) / 2), bottom + 12);
  });
  return await img.encodeJPEG(88);
}

export type PhotoUploader = (peer: number, jpg: Uint8Array) => Promise<string>;

/** Загрузить фото для сообщения: вернёт «photo<owner>_<id>[_<key>]». */
export function vkUploader(vk: VkApi): PhotoUploader {
  return async (peer, jpg) => {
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
