// Игра внутри ВКонтакте (мини-приложение): мост, отступы под кнопки ВК, вход по подписанным параметрам запуска.
const q = new URLSearchParams(location.search);
/** Запущены внутри ВК. Кому верить, решает сервер: он проверяет подпись. */
export const VK = q.has("vk_app_id") && q.has("sign") ? { user: q.get("vk_user_id") ?? "", platform: q.get("vk_platform") ?? "", query: location.search.slice(1) } : null;

const CLUB = 244347792;
const send = (m, p) => { try { return window.vkBridge.send(m, p); } catch (e) { return Promise.reject(e); } };
const can = (m) => Promise.resolve(window.vkBridge?.supportsAsync?.(m)).catch(() => false);

let ready = null;
/** ВК закрывает приложение, которое не поздоровалось, поэтому мост зовём раньше всего остального. */
export function vkInit() {
  if (!VK) return Promise.resolve(false);
  return ready ??= new Promise((done) => {
    const root = document.documentElement;
    root.classList.add("is-vk");
    // в приложении ВК поверх страницы лежат его кнопки: оставляем им полосу сверху
    if (/^mobile_(android|iphone|ipad)/.test(VK.platform)) root.classList.add("is-vk-app");
    const s = document.createElement("script");
    s.src = "js/vk-bridge.js";
    s.onerror = () => done(false);
    s.onload = () => {
      window.vkBridge.subscribe((e) => {
        const top = e.detail?.type === "VKWebAppUpdateConfig" && e.detail.data?.insets?.top;
        if (Number.isFinite(top)) root.style.setProperty("--vk-t", top + "px");
      });
      send("VKWebAppInit").then(() => done(true), () => done(false));
      if (VK.platform === "desktop_web") can("VKWebAppResizeWindow").then((ok) => ok && send("VKWebAppResizeWindow", { width: 1000, height: 780 })).catch(() => {});
      else can("VKWebAppSetViewSettings").then((ok) => ok && send("VKWebAppSetViewSettings", { status_bar_style: "light", action_bar_color: "#241f33" })).catch(() => {});
    };
    document.head.append(s);
  });
}

/** Разрешить сообществу присылать вести. true - разрешили. */
export const vkAllow = () => send("VKWebAppAllowMessagesFromGroup", { group_id: CLUB }).then((r) => !!r?.result, () => false);
