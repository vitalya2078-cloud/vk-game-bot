// Живая обложка: на основу (assets/cover.jpg) накладываются топ-3 героев и сводка дня.
// Перезаливается в ВК, только если текст изменился. Вызывается GET ?cover=live (раз в 15 минут из pg_cron).

import { ASSETS } from "./assets.ts";
import { isNpc } from "./npc.ts";
import { decode, Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";
import { eventActive, fair } from "./event.ts";
import { chatName, weekDays } from "./league.ts";
import { weekIndex } from "./weekfocus.ts";
import { COVER_BASE } from "./coverbase.ts";

const RAW = ASSETS;
const GOLD = 0xffd15cff, CREAM = 0xfff4d6ff;

let baseCache: Uint8Array | null = null;
const fontCache: Record<string, Uint8Array> = {};

async function bytes(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

async function font(name: string): Promise<Uint8Array> {
  return fontCache[name] ??= await bytes(`${RAW}/fonts/${name}`);
}

/** Имя для обложки: только буквы, цифры, пробел и дефис (у шрифта нет эмодзи), до 11 символов. */
export function coverName(name: string): string {
  const clean = name.replace(/[^\p{L}\p{N} \-]/gu, "").replace(/\s+/g, " ").trim() || "Герой";
  return clean.length > 11 ? clean.slice(0, 10) + "…" : clean;
}

export interface CoverData {
  top: { name: string; level: number }[];
  players: number;
  newDay: number;
  activeDay: number;
  guilds: number;
  time: string; // ЧЧ:ММ по Москве
  /** мировой босс, если сейчас идёт охота */
  boss?: { name: string; pct: number } | null;
  /** идёт зимняя ярмарка: снег */
  winter?: boolean;
  /** строка об идущем празднике */
  fair?: string;
  /** лидер Лиги бесед этой недели: встаёт на место строки о гильдиях */
  league?: string | null;
}

/** Строки, которые попадут на обложку (по ним же решаем, перезаливать ли). */
export function coverLines(d: CoverData): { left: string[]; right: string[]; boss: string | null } {
  const left = d.top.length
    ? d.top.slice(0, 3).map((t, i) => `${i + 1}. ${coverName(t.name)} · ${t.level} ур.`)
    : ["Пока пусто.", "Стань первым!"];
  const right = [`Героев: ${d.players}`, `Новых за день: ${d.newDay}`, `Играли сегодня: ${d.activeDay}`, d.league ? `Лига: ${coverName(d.league)}` : `Гильдий: ${d.guilds}`];
  if (d.fair ?? d.winter) right.push(d.fair ?? "Зимняя ночь!");
  const boss = d.boss ? `Мировой босс: ${d.boss.name.replace(/[^\p{L}\p{N} '\-]/gu, "")} · ${d.boss.pct}%` : null;
  return { left, right, boss };
}

const PAD = 34; // запас вокруг таблички на тень и звезду
const boards: Record<string, Uint8Array> = {};
/** Готовая табличка из assets (рисует scripts/cover2.py). */
async function board(name: string): Promise<Image> {
  return await decode(boards[name] ??= await bytes(`${RAW}/cover-${name}.png`)) as Image;
}

export async function renderCover(d: CoverData): Promise<Uint8Array> {
  // основа вшита в код (coverbase.ts, делает scripts/cover3.py): новый вид обложки приходит вместе с выкладкой
  baseCache ??= Uint8Array.from(atob(COVER_BASE), (c) => c.charCodeAt(0));
  const img = await decode(baseCache) as Image;
  const [head, bold] = await Promise.all([font("AlegreyaSC-ExtraBold.ttf"), font("Alegreya-Bold.ttf")]);
  const { left, right, boss } = coverLines(d);
  if (d.winter) {
    // снег: одинаковый узор при каждой перерисовке (иначе обложка «мигает»)
    let s = 7;
    const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 260; i++) {
      const r = 2 + Math.floor(rnd() * 4);
      const a = 0x90 + Math.floor(rnd() * 0x60);
      img.composite(new Image(r * 2 + 1, r * 2 + 1).drawCircle(r, r, r, 0xffffff00 + a), Math.floor(rnd() * 1916), Math.floor(rnd() * 764));
    }
  }

  const line = (f: Uint8Array, size: number, s: string, color: number) => Image.renderText(f, size, s, color);
  /** ряд: подпись слева, число справа золотом */
  const row = (x: number, y: number, a: string, b: string) => {
    img.composite(line(bold, 27, a, CREAM), x + 32, y);
    if (!b) return;
    const v = line(bold, 27, b, GOLD);
    img.composite(v, x + 345 - 32 - v.width, y);
  };
  const draw = async (x: number, y: number, name: string, title: string, rows: string[], cut: RegExp) => {
    img.composite(await board(name), x - PAD, y - PAD);
    const t = line(head, 33, title, GOLD);
    img.composite(t, x + Math.round((345 - t.width) / 2), y + 32);
    rows.forEach((r, i) => {
      const [a, b = ""] = r.split(cut);
      row(x, y + 84 + i * 40, a, b);
    });
  };
  // 2.01.2027: на ПК ВК прячет верх обложки (~130 px), на телефоне срезает бока: таблички ниже заголовка и дальше от краёв
  const LX = 70, RX = 1505, TY = 250;
  await draw(LX, TY, "top", "Топ героев", left, / · /);
  await draw(RX, TY, right.length > 4 ? "day5" : "day4", "Эльтар сегодня", right, /: /);
  const note = line(bold, 20, `обновлено ${d.time} мск`, 0xb9c6ffff);
  img.composite(note, RX + Math.round((345 - note.width) / 2), TY + (right.length > 4 ? 344 : 304) - 52);
  if (boss && d.boss) {
    // полоса здоровья мирового босса - внизу по центру
    const x = 560, y = 626, w = 800, pct = Math.max(0, Math.min(100, d.boss.pct)), n = line(head, 28, `${d.boss.pct}%`, CREAM);
    img.composite(await board("boss"), x - PAD, y - PAD);
    img.composite(line(head, 28, boss.replace(/ · \d+%$/, ""), GOLD), x + 34, y + 16);
    img.composite(n, x + w - 34 - n.width, y + 16);
    const bw = w - 68;
    img.composite(new Image(bw, 20).fill(0x0d1048ff).roundCorners(10), x + 34, y + 56);
    const fw = Math.max(20, Math.round(bw * pct / 100));
    img.composite(new Image(fw, 20).fill(0xd8372fff).roundCorners(10), x + 34, y + 56);
    if (fw > 24) img.composite(new Image(fw - 12, 5).fill(0xff8a70ff).roundCorners(2), x + 40, y + 59);
  }
  return await img.encodeJPEG(90);
}

async function sha(text: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(h.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function refreshLiveCover(vk: VkApi, store: Store, gid: number, force = false): Promise<string> {
  const { from, to } = weekDays(weekIndex(Date.now()));
  const [top, stats, wb, lg] = await Promise.all([
    store.top("level", 60).then((l) => l.filter((x) => !isNpc(x.id)).slice(0, 3)), store.stats(), store.wbState(0).catch(() => null),
    store.league(from, to, 1).catch(() => []),
  ]);
  const time = new Date(Date.now() + 3 * 3600_000).toISOString().slice(11, 16);
  const data: CoverData = {
    top: top.map((t) => ({ name: t.name, level: t.level })),
    players: Number(stats.players ?? 0), newDay: Number(stats.new_day ?? 0),
    activeDay: Number(stats.active_day ?? 0), guilds: Number(stats.guilds ?? 0), time,
    boss: wb?.active ? { name: wb.name, pct: Math.max(1, Math.round((wb.hp / wb.max_hp) * 100)) } : null,
    winter: eventActive(Date.now()) && fair(Date.now()).key === "winter",
    fair: eventActive(Date.now()) ? fair(Date.now()).cover : undefined,
    league: lg[0] ? chatName(lg[0].title) : null,
  };
  const key = await sha(JSON.stringify(coverLines(data)));
  const prev = (await store.mediaList())["cover_live"]?.p;
  if (!force && prev === key) return "живая обложка: без изменений";
  const jpg = await renderCover(data);
  const server = await vk.call<{ upload_url: string }>("photos.getOwnerCoverPhotoUploadServer", {
    group_id: gid, crop_x: 0, crop_y: 0, crop_x2: 1920, crop_y2: 768,
  });
  const form = new FormData();
  form.append("photo", new Blob([jpg as BlobPart], { type: "image/jpeg" }), "cover.jpg");
  const up = await (await fetch(server.upload_url, { method: "POST", body: form })).json();
  if (!up?.hash || !up?.photo) throw new Error("ВК не принял обложку");
  await vk.call("photos.saveOwnerCoverPhoto", { hash: up.hash, photo: up.photo });
  await store.mediaSet("cover_live", key, null);
  return "живая обложка: обновлена";
}
