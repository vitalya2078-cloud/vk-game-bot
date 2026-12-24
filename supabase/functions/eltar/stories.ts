// Истории группы по графику. Очередь в eltar.kv «story_queue»: JSON [{n, at, img, text, link}], ставится только из базы.
interface Vk { call<T>(method: string, params: Record<string, unknown>): Promise<T> }
interface Kv { kvGet(k: string): Promise<string | null | undefined>; kvSet(k: string, v: string): Promise<unknown>; logError(place: string, msg: string): Promise<unknown> }
/** at - unix-время; img - имя файла в assets/stories; text - вид кнопки ВК (read, play, open…); link - только адреса vk.com */
export interface QueuedStory { n: number; at: number; img: string; text: string; link: string; tries?: number }

const BASE = "https://raw.githubusercontent.com/vitalya2078-cloud/vk-game-bot/main/assets/stories";
const LATE = 6 * 3600, TRIES = 3;

/** Публикует одну наступившую историю. Пустая строка - сейчас нечего. */
export async function sendStory(vk: Vk, kv: Kv, gid: number, now: number, get: typeof fetch = fetch): Promise<string> {
  const raw = (await kv.kvGet("story_queue")) ?? "";
  if (!raw.trim()) return "";
  const list = JSON.parse(raw) as QueuedStory[], sec = Math.floor(now / 1000);
  const s = list.find((x) => x.at <= sec);
  if (!s) return "";
  const rest = list.filter((x) => x !== s);
  // снимаем с очереди до отправки: два запуска подряд не выложат одно и то же дважды
  await kv.kvSet("story_queue", rest.length ? JSON.stringify(rest) : "");
  if (sec - s.at > LATE) {
    await kv.logError("story", `история №${s.n} опоздала и пропущена`);
    return `история №${s.n}: опоздала`;
  }
  let saving = false;
  try {
    if (!/^[a-z0-9_-]+\.jpg$/.test(s.img)) throw new Error("странное имя файла");
    const img = await get(`${BASE}/${s.img}`);
    if (!img.ok) throw new Error(`файл ${s.img}: HTTP ${img.status}`);
    const server = await vk.call<{ upload_url: string }>("stories.getPhotoUploadServer", { group_id: gid, add_to_news: 1, link_text: s.text, link_url: s.link });
    const form = new FormData();
    form.append("file", new Blob([await img.arrayBuffer()], { type: "image/jpeg" }), s.img);
    const up = await (await get(server.upload_url, { method: "POST", body: form })).json();
    const res = up?.response?.upload_result ?? up?.upload_result;
    if (!res) throw new Error(`ВК не принял файл: ${JSON.stringify(up).slice(0, 200)}`);
    saving = true;
    const r = await vk.call<{ count: number; items: { id: number; owner_id: number }[] }>("stories.save", { upload_results: res });
    const it = r?.items?.[0];
    await kv.kvSet("story_done", `${(await kv.kvGet("story_done")) ?? ""}${s.n}:${it?.owner_id}_${it?.id} `);
    return `история №${s.n}: vk.com/story${it?.owner_id}_${it?.id}`;
  } catch (e) {
    const tries = (s.tries ?? 0) + 1, msg = (e as Error).message;
    // после stories.save история могла выйти, хоть ответ и потерялся: повторять нельзя
    if (!saving && tries < TRIES) await kv.kvSet("story_queue", JSON.stringify([...rest, { ...s, tries }]));
    await kv.logError("story", `история №${s.n}, попытка ${tries}: ${msg}`);
    return `история №${s.n}: ошибка - ${msg}`;
  }
}
