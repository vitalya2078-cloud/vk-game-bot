// Управление сообществом ключом админа: вход через VK ID (OAuth 2.1 + PKCE), хранение и продление ключа,
// описание и статус группы, посты на стене. Ключ сохраняется только для админов игры.
// Документация VK ID: id.vk.ru/about/business/go/docs → «Авторизация без SDK для Web», «API VK ID».

import type { Store } from "./store.ts";
import { VkApi, VkClient } from "./vk.ts";

const VKID = "https://id.vk.ru";
/** ID приложения VK ID (не секрет). Можно переопределить секретом ELTAR_VKID_APP. */
export const DEFAULT_APP_ID = "54977945";
export const DEFAULT_SCOPE = "groups wall photos status";

export const STATUS = "⚔ Напиши «Начать» - и твоя история в Эльтаре начнётся";
export const DESCRIPTION = [
  "Хроники Эльтара - фэнтези-RPG прямо в сообщениях ВКонтакте.",
  "",
  "Королевство Эльтар пало сто лет назад. Из Бездны ползёт Тьма, и только герои могут её остановить.",
  "",
  "⚔ 8 классов: воин, маг, следопыт, паладин, разбойник, некромант, друид, берсерк",
  "🗺 5 земель с монстрами и боссами",
  "🎒 добыча пяти редкостей, кузница до +15, алхимия",
  "⛏ промыслы, 🎁 ежедневные награды",
  "🏰 гильдии с общей казной",
  "🤺 дуэли и 🍺 кости в беседах",
  "🏛 бот для бесед: репутация, браки, модерация",
  "",
  "Как начать: напишите сообществу «Начать».",
  "Добавьте бота в беседу и сделайте администратором, тогда заработают мут, варны и баны.",
].join("\n");

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(n: number): string {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}

async function challenge(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

/** Ссылка на вход VK ID; verifier сохраняется в базе по state. */
export async function authStartUrl(store: Store, appId: string, redirectUri: string, scope = DEFAULT_SCOPE): Promise<string> {
  const verifier = randomToken(48); // 64 символа a-z A-Z 0-9 _ -
  const state = randomToken(32); // 43 символа
  await store.oauthPut(state, verifier, scope);
  const q = new URLSearchParams({
    response_type: "code", client_id: appId, redirect_uri: redirectUri, state,
    code_challenge: await challenge(verifier), code_challenge_method: "S256", ...(scope === "site" ? {} : { scope, prompt: "consent" }), // вход на сайт прав не просит
  });
  return `${VKID}/authorize?${q.toString().replace(/\+/g, "%20")}`; // пробелы как %20, как в документации VK ID
}

export async function tokenRequest(params: Record<string, string>): Promise<any> {
  const res = await fetch(`${VKID}/oauth2/auth`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error || !json.access_token) {
    throw new Error(`VK ID: ${json.error ?? res.status} ${json.error_description ?? ""}`.trim());
  }
  return json;
}

/** Погасить ключ, который больше не нужен. */
export async function dropToken(appId: string, token: string): Promise<void> {
  await fetch(`${VKID}/oauth2/logout`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: appId, access_token: token }),
  }).then((r) => r.body?.cancel()).catch(() => {});
}

/** Возврат с VK ID: обмен кода на ключ. Параметры бывают простыми или в JSON «payload». */
export async function authFinish(
  store: Store, appId: string, redirectUri: string, url: URL, isAdmin: (id: number) => Promise<boolean>,
): Promise<string> {
  let p: Record<string, string> = Object.fromEntries(url.searchParams);
  if (p.payload) {
    try {
      p = { ...p, ...JSON.parse(p.payload) };
    } catch { /* payload не JSON */ }
  }
  if (p.error) return `ВК отказал: ${p.error} ${p.error_description ?? ""}`.trim();
  if (!p.code || !p.state || !p.device_id) return "Нет данных входа. Откройте ссылку входа ещё раз.";
  const pending = await store.oauthTake(p.state);
  if (!pending) return "Ссылка входа устарела. Откройте её ещё раз.";
  const t = await tokenRequest({
    grant_type: "authorization_code", code: p.code, code_verifier: pending.verifier,
    client_id: appId, device_id: p.device_id, redirect_uri: redirectUri, state: p.state,
  });
  const userId = Number(t.user_id);
  if (!userId || !(await isAdmin(userId))) {
    await dropToken(appId, t.access_token);
    return "Этот аккаунт не админ игры. Ключ не сохранён.";
  }
  await store.tokenSave(userId, t.access_token, t.refresh_token, p.device_id, t.scope ?? pending.scope, Number(t.expires_in) || 3600);
  return `Готово: доступ к управлению сообществом подключён (права: ${t.scope ?? pending.scope}). Вкладку можно закрыть.`;
}

/**
 * Клиент VK API с ключом админа. null - ключа нет.
 * VK ID привязывает ключ к IP, с которого его получили, а функции Supabase выходят в сеть с разных адресов.
 * Поэтому перед работой ключ всегда продлевается: новый ключ выдаётся на текущий адрес.
 */
export async function userVk(store: Store, appId: string): Promise<VkApi | null> {
  const tok = await store.tokenGet();
  if (!tok) return null;
  let claim = await store.tokenClaim(tok.user_id);
  for (let i = 0; !claim && i < 4; i++) {
    // ключ сейчас продлевает параллельный запрос - ждём своей очереди
    await new Promise((r) => setTimeout(r, 1500));
    claim = await store.tokenClaim(tok.user_id);
  }
  if (!claim) throw new Error("ключ админа занят другим запросом, повторите через минуту");
  const t = await tokenRequest({
    grant_type: "refresh_token", refresh_token: claim.refresh_token, client_id: appId,
    device_id: claim.device_id, state: randomToken(32),
  });
  await store.tokenSave(tok.user_id, t.access_token, t.refresh_token, claim.device_id, t.scope ?? null, Number(t.expires_in) || 3600);
  return new VkClient(t.access_token);
}

/** Описание и статус сообщества. */
export async function applyInfo(uvk: VkApi, gid: number): Promise<string[]> {
  const log: string[] = [];
  try {
    await uvk.call("groups.edit", { group_id: gid, description: DESCRIPTION });
    log.push("описание: обновлено");
  } catch (e) {
    log.push(`описание: ошибка - ${(e as Error).message}`);
  }
  try {
    await uvk.call("status.set", { group_id: gid, text: STATUS });
    log.push("статус: обновлён");
  } catch (e) {
    log.push(`статус: ошибка - ${(e as Error).message}`);
  }
  return log;
}
