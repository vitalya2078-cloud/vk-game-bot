// Картинки бота: файлы лежат в репозитории (assets/media), при GET ?setup=1 загружаются в ВК
// как фото сообщений сообщества, id сохраняются в eltar.media. Карусели ВК требуют 13:8 — файлы 650×400.

import { CLASSES, LOCATIONS } from "./content.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";

export const MEDIA_KEYS: string[] = [
  ...Object.keys(CLASSES).map((c) => `cls_${c}`),
  ...LOCATIONS.map((l) => `loc_${l.id}`),
  "tavern",
];

export const MEDIA_BASE = "https://raw.githubusercontent.com/vitalya2078-cloud/vk-game-bot/main/assets/media";

/** Загружает недостающие картинки (или все, если force). Возвращает строки отчёта. */
export async function uploadMedia(vk: VkApi, store: Store, force = false): Promise<string[]> {
  const have = force ? {} : await store.mediaList();
  const todo = MEDIA_KEYS.filter((k) => !have[k]);
  if (!todo.length) return [`картинки: все ${MEDIA_KEYS.length} уже загружены`];
  const server = await vk.call<{ upload_url: string }>("photos.getMessagesUploadServer", { peer_id: 0 });
  let ok = 0;
  const errors: string[] = [];
  for (const key of todo) {
    try {
      const img = await fetch(`${MEDIA_BASE}/${key}.jpg`);
      if (!img.ok) throw new Error(`файл ${key}.jpg: HTTP ${img.status}`);
      const form = new FormData();
      form.append("photo", new Blob([await img.arrayBuffer()], { type: "image/jpeg" }), `${key}.jpg`);
      const up = await (await fetch(server.upload_url, { method: "POST", body: form })).json();
      if (!up?.photo || up.photo === "[]") throw new Error(`ВК не принял ${key}.jpg`);
      const saved = await vk.call<any[]>("photos.saveMessagesPhoto", { photo: up.photo, server: up.server, hash: up.hash });
      const ph = saved?.[0];
      if (!ph?.id) throw new Error(`saveMessagesPhoto без id для ${key}`);
      await store.mediaSet(key, `${ph.owner_id}_${ph.id}`, ph.access_key ?? null);
      ok++;
    } catch (e) {
      errors.push(`${key}: ${(e as Error).message}`);
    }
  }
  return [`картинки: загружено ${ok} из ${todo.length}`, ...errors.slice(0, 5)];
}
