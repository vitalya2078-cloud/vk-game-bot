// Живая обложка: на основу (assets/cover.jpg) накладываются топ-3 героев и сводка дня.
// Перезаливается в ВК, только если текст изменился. Вызывается GET ?cover=live (раз в 15 минут из pg_cron).

import { isNpc } from "./npc.ts";
import { decode, Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";
import { eventActive } from "./event.ts";

const RAW = "https://raw.githubusercontent.com/vitalya2078-cloud/vk-game-bot/main/assets";
const GOLD = 0xe9c478ff, CREAM = 0xf5ecd2ff, DIM = 0xbdb3d6ff;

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
  /** идёт зимнее событие: снег и строка в сводке */
  winter?: boolean;
}

/** Строки, которые попадут на обложку (по ним же решаем, перезаливать ли). */
export function coverLines(d: CoverData): { left: string[]; right: string[]; boss: string | null } {
  const left = d.top.length
    ? d.top.slice(0, 3).map((t, i) => `${i + 1}. ${coverName(t.name)} · ${t.level} ур.`)
    : ["Пока пусто.", "Стань первым!"];
  const right = [`Героев: ${d.players}`, `Новых за день: ${d.newDay}`, `Играли сегодня: ${d.activeDay}`, `Гильдий: ${d.guilds}`];
  if (d.winter) right.push("Зимняя ночь!");
  const boss = d.boss ? `Мировой босс: ${d.boss.name.replace(/[^\p{L}\p{N} '\-]/gu, "")} · ${d.boss.pct}%` : null;
  return { left, right, boss };
}

function panel(w: number, h: number): Image {
  const border = new Image(w, h).fill(0x8a6a3aff).roundCorners(18);
  const inner = new Image(w - 4, h - 4).fill(0x0c0a1ee0).roundCorners(16);
  border.composite(inner, 2, 2);
  return border;
}

export async function renderCover(d: CoverData): Promise<Uint8Array> {
  baseCache ??= await bytes(`${RAW}/cover.jpg`);
  const img = await decode(baseCache) as Image;
  const [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  const { left, right, boss } = coverLines(d);
  if (d.winter) {
    // снег: одинаковый узор при каждой перерисовке (иначе обложка «мигает»)
    let s = 7;
    const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 260; i++) {
      const r = 2 + Math.floor(rnd() * 4);
      const a = 0x90 + Math.floor(rnd() * 0x60);
      img.composite(new Image(r * 2, r * 2).fill(0xffffff00 + a).roundCorners(r), Math.floor(rnd() * 1916), Math.floor(rnd() * 764));
    }
  }

  const draw = (x: number, y: number, title: string, rows: string[]) => {
    img.composite(panel(345, 64 + rows.length * 44 + 18), x, y);
    img.composite(Image.renderText(bold, 30, title, GOLD), x + 22, y + 16);
    rows.forEach((r, i) => img.composite(Image.renderText(regular, 26, r, CREAM), x + 22, y + 66 + i * 44));
  };
  draw(28, 250, "Топ героев", left);
  draw(1547, 250, "Эльтар сегодня", right);
  img.composite(Image.renderText(regular, 20, `обновлено ${d.time} мск`, DIM), 1572, 250 + 64 + right.length * 44 + 30);
  if (boss && d.boss) {
    // полоса здоровья мирового босса - внизу по центру, на тёмных горах
    const x = 560, y = 664, w = 800;
    img.composite(panel(w, 88), x, y);
    img.composite(Image.renderText(bold, 26, boss, GOLD), x + 24, y + 12);
    const bw = w - 48;
    img.composite(new Image(bw, 16).fill(0x2a2340ff).roundCorners(8), x + 24, y + 56);
    const fw = Math.max(16, Math.round(bw * Math.max(0, Math.min(100, d.boss.pct)) / 100));
    img.composite(new Image(fw, 16).fill(0xc0392bff).roundCorners(8), x + 24, y + 56);
  }
  return await img.encodeJPEG(88);
}

async function sha(text: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(h.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function refreshLiveCover(vk: VkApi, store: Store, gid: number, force = false): Promise<string> {
  const [top, stats, wb] = await Promise.all([store.top("level", 60).then((l) => l.filter((x) => !isNpc(x.id)).slice(0, 3)), store.stats(), store.wbState(0).catch(() => null)]);
  const time = new Date(Date.now() + 3 * 3600_000).toISOString().slice(11, 16);
  const data: CoverData = {
    top: top.map((t) => ({ name: t.name, level: t.level })),
    players: Number(stats.players ?? 0), newDay: Number(stats.new_day ?? 0),
    activeDay: Number(stats.active_day ?? 0), guilds: Number(stats.guilds ?? 0), time,
    boss: wb?.active ? { name: wb.name, pct: Math.max(1, Math.round((wb.hp / wb.max_hp) * 100)) } : null,
    winter: eventActive(Date.now()),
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
