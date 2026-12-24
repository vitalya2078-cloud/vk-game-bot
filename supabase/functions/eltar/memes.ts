// Картинки из фото и слов: мем, демотиватор, зеркало, «испортить», цитата и свидетельство о браке.
import { decode, Image } from "https://deno.land/x/imagescript@1.3.0/mod.ts";
import type { IncomingMessage, View } from "./bot.ts";
import { ChatModule } from "./chat.ts";
import { GameError } from "./engine.ts";
import { plural } from "./foes.ts";
import { font, frameOnly, plain, wrapText } from "./images.ts";
import { SWEAR_RE } from "./meta.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";
import type { VkApi } from "./vk.ts";

const WHITE = 0xffffffff, BLACK = 0x000000ff, GOLD = 0xe9c478ff, CREAM = 0xf5ecd2ff, DIM = 0xbdb3d6ff, NIGHT = 0x14102aff;
/** Картинок в день: человеку и всей беседе. */
export const PICS = { u: 15, chat: 150 };
const HOSTS = /(?:^|\.)(?:userapi\.com|vk\.com|vk\.ru|vkuser\.net|vkuserphoto\.ru|vk-cdn\.net|mycdn\.me|okcdn\.ru)$/;
const MAX_SIDE = 1000, MAX_BYTES = 4_000_000;

/** Адрес фото: из самого сообщения, из ответа или пересланного. Берём размер поменьше: рисовать быстрее. */
export function photoUrl(m: IncomingMessage): string | null {
  for (const x of [m, m.reply_message, ...(m.fwd_messages ?? [])]) {
    for (const a of ((x as any)?.attachments ?? []) as Record<string, any>[]) {
      const s = a?.type === "photo" ? ((a.photo?.sizes ?? []) as { url: string; width: number; height: number }[]).filter((y) => y?.url && y.width) : [];
      if (!s.length) continue;
      const fit = s.filter((y) => Math.max(y.width, y.height) <= MAX_SIDE).sort((p, q) => q.width * q.height - p.width * p.height)[0];
      return (fit ?? s.sort((p, q) => p.width * p.height - q.width * q.height)[0]).url;
    }
  }
  return null;
}
/** Скачать фото, только с серверов ВК. */
export async function fetchPhoto(url: string): Promise<Uint8Array> {
  const u = URL.canParse(url) ? new URL(url) : null;
  if (!u || u.protocol !== "https:" || !HOSTS.test(u.hostname)) throw new GameError("Эту картинку открыть не могу. Пришлите обычное фото.");
  const r = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: "error" }).catch(() => null);
  const b = r?.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  if (!b?.length || b.length > MAX_BYTES) throw new GameError("ВК не отдал картинку. Попробуйте ещё раз или пришлите другую.");
  return b;
}
async function open(b: Uint8Array): Promise<Image> {
  let i: unknown;
  try { i = await decode(b); } catch { /* ниже */ }
  if (!(i instanceof Image)) throw new GameError("Не смог открыть картинку. Подойдёт обычное фото.");
  const k = 800 / Math.max(i.width, i.height);
  if (k < 1) i.resize(Math.round(i.width * k), Math.round(i.height * k));
  return i;
}
/** Строка по центру, не шире max. */
function put(img: Image, f: Uint8Array, size: number, s: string, color: number, y: number, max: number, edge = false): number {
  if (!s.trim()) return 0;
  const t = Image.renderText(f, size, s, color), d = edge ? Image.renderText(f, size, s, BLACK) : null, k = Math.min(1, max / t.width);
  if (k < 1) for (const x of [t, d]) x?.resize(Math.max(1, Math.round(x.width * k)), Math.max(1, Math.round(x.height * k)));
  const x = Math.round((img.width - t.width) / 2), w = Math.max(2, Math.round(size / 18));
  if (d) for (const [p, q] of [[-w, 0], [w, 0], [0, -w], [0, w], [-w, -w], [w, w], [-w, w], [w, -w]]) img.composite(d, x + p, y + q);
  img.composite(t, x, y);
  return t.height;
}

export async function meme(b: Uint8Array, top: string, bottom: string): Promise<Uint8Array> {
  const img = await open(b), f = await font("Philosopher-Bold.ttf");
  if (img.width < 500) img.resize(500, Math.round(img.height * 500 / img.width));
  const size = Math.round(img.width / 13), step = Math.round(size * 1.15), lines = (s: string) => wrapText(plain(s, 120).toUpperCase(), 20, 3).filter((x) => x);
  const up = lines(top), low = lines(bottom), max = img.width - 30;
  up.forEach((l, i) => put(img, f, size, l, WHITE, 10 + i * step, max, true));
  low.forEach((l, i) => put(img, f, size, l, WHITE, img.height - 20 - (low.length - i) * step, max, true));
  return await img.encodeJPEG(86);
}
export async function demotivator(b: Uint8Array, title: string, sub: string): Promise<Uint8Array> {
  const pic = await open(b), [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  const k = Math.min(640 / pic.width, 640 / pic.height);
  pic.resize(Math.round(pic.width * k), Math.round(pic.height * k));
  const W = Math.max(620, pic.width + 120), a = wrapText(plain(title, 70), 24, 2).filter((x) => x), s = wrapText(plain(sub, 160), 46, 3).filter((x) => x);
  const H = 50 + pic.height + 40 + a.length * 58 + s.length * 36 + 40, img = new Image(W, H).fill(BLACK), x = Math.round((W - pic.width) / 2);
  img.composite(frameOnly(pic.width + 16, pic.height + 16, WHITE, 2), x - 8, 42);
  img.composite(pic, x, 50);
  let y = 50 + pic.height + 28;
  for (const l of a) { put(img, bold, 46, l, WHITE, y, W - 40); y += 58; }
  for (const l of s) { put(img, regular, 26, l, WHITE, y, W - 40); y += 36; }
  return await img.encodeJPEG(86);
}
export async function mirror(b: Uint8Array): Promise<Uint8Array> {
  const img = await open(b), w = img.width, px = new Uint32Array(img.bitmap.buffer, img.bitmap.byteOffset, w * img.height);
  for (let y = 0; y < img.height; y++) px.subarray(y * w, (y + 1) * w).reverse();
  return await img.encodeJPEG(86);
}
/** Как после ста пересылок: мелко, грязно, крупно. */
export async function spoil(b: Uint8Array): Promise<Uint8Array> {
  const img = await open(b), w = img.width, h = img.height;
  img.resize(Math.max(40, Math.round(w * 0.3)), Math.max(40, Math.round(h * 0.3)));
  const bad = await decode(await img.encodeJPEG(6)) as Image;
  bad.resize(w, h);
  return await bad.encodeJPEG(8);
}
export async function quoteCard(text: string, who: string, day: string, face: Uint8Array | null): Promise<Uint8Array> {
  const [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  const s = plain(text, 400), big = s.length < 90, size = big ? 42 : 32, step = Math.round(size * 1.25), lines = wrapText(s, big ? 27 : 36, 13);
  const W = 1000, H = Math.max(420, 150 + lines.length * step + 90), img = new Image(W, H).fill(NIGHT);
  img.composite(frameOnly(W - 24, H - 24, GOLD, 3), 12, 12);
  const R = 210, cy = Math.round((H - R) / 2);
  let ava: Image | null = null;
  try { if (face) ava = await decode(face) as Image; } catch { /* без фото */ }
  if (ava) { ava.resize(R, R).cropCircle(); img.composite(ava, 50, cy); } else {
    img.composite(new Image(R, R).fill(0x3a2f66ff).cropCircle(), 50, cy);
    const l = Image.renderText(bold, 110, plain(who, 20).slice(0, 1).toUpperCase() || "?", GOLD);
    img.composite(l, 50 + Math.round((R - l.width) / 2), cy + Math.round((R - l.height) / 2));
  }
  img.composite(Image.renderText(regular, 26, "Цитата беседы", DIM), 310, 48);
  const y0 = Math.round((H - lines.length * step - 50) / 2) + 10;
  lines.forEach((l, i) => l && img.composite(Image.renderText(regular, size, l, CREAM), 310, y0 + i * step));
  const name = plain(`${who}, ${day}`, 40);
  img.composite(Image.renderText(bold, 30, name, GOLD), 310, y0 + lines.length * step + 14);
  return await img.encodeJPEG(88);
}
export async function wedCard(a: string, b: string, since: string, days: string, chat: string): Promise<Uint8Array> {
  const [bold, regular] = await Promise.all([font("Philosopher-Bold.ttf"), font("Philosopher-Regular.ttf")]);
  const W = 1000, H = 700, PAPER = 0xf6ecd4ff, INK = 0x3a2a20ff, RED = 0x8c2f22ff, GR = 0xc9973fff, img = new Image(W, H).fill(PAPER);
  img.composite(frameOnly(W - 30, H - 30, GR, 6), 15, 15).composite(frameOnly(W - 54, H - 54, GR, 2), 27, 27);
  for (const x of [455, 545]) { img.drawCircle(x, 130, 56, GR); img.drawCircle(x, 130, 44, PAPER); }
  // кольца сцеплены: левое целиком сверху, а внизу правое проходит над ним
  const arc = (x: number, from: number, to: number) => { for (let t = from; t < to; t += 0.01) img.drawCircle(Math.round(x + 50 * Math.cos(t)), Math.round(130 + 50 * Math.sin(t)), 6, GR); };
  arc(455, -1.1, 1.1);
  arc(545, 2.4, 3.0);
  put(img, bold, 58, "Свидетельство о браке", RED, 205, W - 120);
  put(img, regular, 28, "Летописец подтверждает, что", INK, 296, W - 120);
  put(img, bold, 50, `${plain(a, 22)} и ${plain(b, 22)}`, INK, 345, W - 120);
  put(img, regular, 30, `вместе с ${since}`, INK, 430, W - 120);
  put(img, bold, 34, days, RED, 480, W - 120);
  if (plain(chat)) put(img, regular, 26, `Беседа «${plain(chat, 36)}»`, INK, 555, W - 120);
  put(img, regular, 24, "Записал Эль, хранитель хроник", 0x7a6650ff, 610, W - 120);
  return await img.encodeJPEG(88);
}

export class Memes implements Pack {
  readonly id = "mem";
  constructor(private c: ChatModule, private st: Store, private vk: VkApi, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat) return null;
    const { t, peer, u, raw, m } = x, to = x.to && x.to > 0 ? x.to : null;
    if (/^(?:цитата картинкой|цитату картинкой|цитата картинка)$/.test(t)) {
      const r = m.reply_message ?? m.fwd_messages?.[0], body = (r?.text ?? "").replace(/\s+/g, " ").trim();
      if (!r || r.from_id <= 0 || body.length < 3) throw new GameError("Ответьте на сообщение с текстом: «цитата картинкой».");
      if (body.length > 400) throw new GameError("Для картинки длинновато: до 400 знаков.");
      if (await this.c.extra.barred(peer, u, r.from_id, "цитаты")) return { text: `🙅 ${await this.c.link(r.from_id)} просит себя не цитировать.`, note: true };
      await this.spend(peer, u);
      const p = (await this.vk.call<{ first_name: string; last_name?: string; photo_200?: string }[]>("users.get", { user_ids: r.from_id, fields: "photo_200" }).catch(() => []))?.[0];
      const face = p?.photo_200 ? await fetchPhoto(p.photo_200).catch(() => null) : null;
      return this.out(peer, await quoteCard(body, [p?.first_name, p?.last_name].filter(Boolean).join(" ") || `id${r.from_id}`, date(mskDay(this.now())), face));
    }
    if (/^свидетельство(?: о браке)?$/.test(t)) {
      const who = to ?? u, me = await this.st.chatMember(peer, who);
      if (!me.partner || !me.since) throw new GameError(who === u ? "Сначала свадьба: ответьте на сообщение словом «брак»." : "Этот человек в браке не состоит.");
      await this.spend(peer, u);
      const n = await this.c.names([who, me.partner]), d = Math.max(0, Math.floor((this.now() - Date.parse(me.since)) / 86_400_000));
      return this.out(peer, await wedCard(n.get(who)!, n.get(me.partner)!, date(mskDay(Date.parse(me.since))), d ? `${d} ${plural(d, "день", "дня", "дней")} вместе` : "Первый день вместе", ChatModule.safeTitle((await this.st.chat(peer)).title)));
    }
    const r = raw.match(/^(мем|демотиватор|дем|отзеркалить|зеркало фото|испортить фото|испортить картинку)(?:\s+([\s\S]+))?$/i);
    if (!r) return null;
    const op = r[1].toLowerCase(), url = photoUrl(m), body = (r[2] ?? "").trim();
    if (!url) {
      // «мем» без фото бывает и просто словом в разговоре
      if (!body && (op === "мем" || op === "дем")) return null;
      throw new GameError(op === "мем" || op.startsWith("дем") ? "А где фото? Приложите его или ответьте на сообщение с ним: «мем текст сверху | текст снизу»." : `А где фото? Ответьте на сообщение с ним: «${op}».`);
    }
    if ((op === "мем" || op.startsWith("дем")) && !body) throw new GameError("Что написать? «мем текст сверху | текст снизу» или «демотиватор Заголовок | подпись».");
    const [a, b = ""] = body.split(/\s*\|\s*|\n+/);
    if (body && (await this.st.chat(peer)).antimat && SWEAR_RE.test(body)) throw new GameError("В этой беседе договорились без мата.");
    await this.spend(peer, u);
    const pic = await fetchPhoto(url);
    return this.out(peer, await (op === "мем" ? meme(pic, b ? a : "", b || a) : op.startsWith("дем") ? demotivator(pic, a, b) : op.startsWith("испортить") ? spoil(pic) : mirror(pic)));
  }

  private async out(peer: number, jpg: Uint8Array): Promise<View> {
    return { text: "🖼 Готово", photo: await this.c.upload(peer, jpg), fresh: true };
  }
  private async spend(peer: number, u: number): Promise<void> {
    if ((await this.c.extra.ext(peer)).mem === false) throw new GameError("Картинки в этой беседе выключены.");
    const day = mskDay(this.now());
    if (await this.st.use(peer, u, "картинки", PICS.u, 0, day, this.now())) throw new GameError(`На сегодня ваши ${PICS.u} картинок нарисованы. Завтра снова можно.`);
    if (await this.st.use(peer, 0, "картинки", PICS.chat, 0, day, this.now())) throw new GameError("Беседа сегодня нарисовала уже очень много. Завтра продолжим.");
  }
}
const date = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
