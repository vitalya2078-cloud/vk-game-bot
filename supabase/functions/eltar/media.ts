// Картинки бота: файлы лежат в репозитории (assets/media), при GET ?setup=1 загружаются в ВК
// как фото сообщений сообщества, id сохраняются в eltar.media. Карусели ВК требуют 13:8 - файлы 650×400.

import { CLASSES, LOCATIONS, TRIAL } from "./content.ts";
import { PETS, WORLD_BOSSES } from "./meta.ts";
import { RAID_BOSSES } from "./raid.ts";
import { SHORE } from "./shore.ts";
import { SIDES } from "./war.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";

export const MEDIA_KEYS: string[] = [
  ...Object.keys(CLASSES).map((c) => `cls_${c}`),
  ...LOCATIONS.map((l) => `loc_${l.id}`),
  `loc_${TRIAL.id}`, // Башня Испытаний
  "tavern", "shop", "forge", "alch", "market", "arena", "guild", "guard", "raid", "home", "fishing", "gather", "treasure", "quests", "fair",
  ...WORLD_BOSSES.map((b) => b.img), ...LOCATIONS.map((l) => `boss_${l.boss.key}`), ...PETS.map((x) => `pet_${x.id}`),
  // Раскол: широкие картинки, в карусели не участвуют
  ...SHORE.flatMap((l) => [`loc_${l.id}`, `boss_${l.boss.key}`]), ...RAID_BOSSES.map((b) => b.key), ...SIDES.map((_, i) => `side_${i}`), "raskol", "sides", "warmap", "warfight",
  "tree_0", "tree_1", "tree_2", "tree_3", "tree_4", // ёлка беседы
];

export const MEDIA_BASE = "https://raw.githubusercontent.com/vitalya2078-cloud/vk-game-bot/main/assets/media";

/** Загружает недостающие картинки (или все, если force). Возвращает строки отчёта. */
export async function uploadMedia(vk: VkApi, store: Store, force = false): Promise<string[]> {
  const have = force ? {} : await store.mediaList();
  const todo = MEDIA_KEYS.filter((k) => !have[k]);
  if (!todo.length) return [`картинки: все ${MEDIA_KEYS.length} уже загружены`];
  let ok = 0;
  const errors: string[] = [];
  for (const key of todo) {
    try {
      const img = await fetch(`${MEDIA_BASE}/${key}.jpg`);
      if (!img.ok) throw new Error(`файл ${key}.jpg: HTTP ${img.status}`);
      const bytes = await img.arrayBuffer();
      let last: unknown = null;
      // Адрес загрузки - на каждый файл свой; ВК иногда отвечает photo: "[]" - пробуем ещё раз.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const server = await vk.call<{ upload_url: string }>("photos.getMessagesUploadServer", { peer_id: 0 });
          const form = new FormData();
          form.append("photo", new Blob([bytes], { type: "image/jpeg" }), `${key}.jpg`);
          const up = await (await fetch(server.upload_url, { method: "POST", body: form })).json();
          if (!up?.photo || up.photo === "[]") throw new Error(`ВК не принял ${key}.jpg`);
          const saved = await vk.call<any[]>("photos.saveMessagesPhoto", { photo: up.photo, server: up.server, hash: up.hash });
          const ph = saved?.[0];
          if (!ph?.id) throw new Error(`saveMessagesPhoto без id для ${key}`);
          await store.mediaSet(key, `${ph.owner_id}_${ph.id}`, ph.access_key ?? null);
          ok++;
          last = null;
          break;
        } catch (e) {
          last = e;
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        }
      }
      if (last) throw last;
    } catch (e) {
      errors.push(`${key}: ${(e as Error).message}`);
    }
  }
  return [`картинки: загружено ${ok} из ${todo.length}`, ...errors.slice(0, 5)];
}

/** Версия обложки: поменять, чтобы ?setup=1 загрузил новую assets/cover.jpg. */
export const COVER_KEY = "cover_v2";
const COVER_URL = "https://raw.githubusercontent.com/vitalya2078-cloud/vk-game-bot/main/assets/cover.jpg";

/** Ставит обложку сообщества (1920×768), если эта версия ещё не стоит. */
export async function uploadCover(vk: VkApi, store: Store, gid: number, force = false): Promise<string> {
  if (!force && (await store.mediaList())[COVER_KEY]) return "обложка: уже стоит";
  const img = await fetch(`${COVER_URL}?${COVER_KEY}`); // параметр - мимо кеша raw.githubusercontent
  if (!img.ok) throw new Error(`cover.jpg: HTTP ${img.status}`);
  const bytes = await img.arrayBuffer();
  const server = await vk.call<{ upload_url: string }>("photos.getOwnerCoverPhotoUploadServer", {
    group_id: gid, crop_x: 0, crop_y: 0, crop_x2: 1920, crop_y2: 768,
  });
  const form = new FormData();
  form.append("photo", new Blob([bytes], { type: "image/jpeg" }), "cover.jpg");
  const up = await (await fetch(server.upload_url, { method: "POST", body: form })).json();
  if (!up?.hash || !up?.photo) throw new Error("ВК не принял обложку");
  await vk.call("photos.saveOwnerCoverPhoto", { hash: up.hash, photo: up.photo });
  await store.mediaSet(COVER_KEY, "cover", null);
  return "обложка: установлена";
}
