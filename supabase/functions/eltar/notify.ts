// Расписание (GET ?tick=1 из pg_cron раз в 10 минут):
// мировой босс (уход по времени, награды, появление), закрытие сезона, напоминания игрокам.

import { SEASON_GEMS, seasonName } from "./meta.ts";
import { GUILD_WAR } from "./meta2.ts";
import { weekId } from "./event.ts";
import { dueNotices, markNotices, mskDay, mskHour, noticeText, quietHours, seasonId } from "./progress.ts";
import { weekLines, weekRoll } from "./bonds.ts";
import { finalizeBosses, maybeSpawn, sendTo, TickDeps } from "./world.ts";

const MAX_NOTICES = 150;
/** Тревога админам: столько ошибок за час, не чаще раза в 3 часа. */
const ALERT_ERRORS = 10;
const ALERT_EVERY = 3 * 3_600_000;

export async function runTick(d: TickDeps): Promise<string> {
  const log: string[] = [];
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      console.error("tick", name, e);
      log.push(`${name}: ошибка - ${(e as Error).message}`);
      await d.store.logError(`tick:${name}`, String((e as Error).stack ?? e)).catch(() => {});
    }
  };

  await step("босс", async () => {
    await d.store.wbExpire();
    log.push(...(await finalizeBosses(d)));
    const s = await maybeSpawn(d);
    if (s) log.push(s);
  });

  await step("сезон", async () => {
    const prev = seasonId(d.now()) - 1;
    const winners = await d.store.seasonClose(prev, SEASON_GEMS);
    if (!winners) return;
    log.push(`сезон ${seasonName(prev)} закрыт, наград: ${winners.length}`);
    for (const w of winners) {
      await sendTo(d.vk, d.store, [w.id], [
        `🏆 Сезон «${seasonName(prev)}» завершён!`,
        `Ваше место: ${w.rank} (${w.sp} очков). Награда: +${w.gems} 💎 и сезонный титул.`,
        "Выбрать титул: «титулы». Новый сезон уже начался!",
      ].join("\n"));
    }
  });

  await step("напоминания", async () => {
    const now = d.now();
    if (quietHours(now)) {
      log.push("напоминания: тихие часы");
      return;
    }
    let sent = 0;
    for (const p of await d.store.notifyCandidates()) {
      if (sent >= MAX_NOTICES) break;
      const kinds = dueNotices(p, now);
      if (!kinds.length) continue;
      const text = noticeText(p, kinds, now);
      markNotices(p, kinds, now);
      // сначала отметка (без гонок и повторов), потом сообщение
      if (!(await d.store.playerMark(p))) continue;
      sent += await sendTo(d.vk, d.store, [p.id], `${text}\n\nОтключить напоминания: «уведомления выкл».`);
    }
    log.push(`напоминания: отправлено ${sent}`);
  });

  await step("неделя", async () => {
    // личные итоги: понедельник, днём, один раз; кто не играл на прошлой неделе - не трогаем
    const now = d.now(), day = new Date(now + 3 * 3_600_000).getUTCDay();
    if (day !== 1 || mskHour(now) < 11 || mskHour(now) >= 22) return;
    let sent = 0;
    for (const p of await d.store.notifyCandidates()) {
      if (sent >= MAX_NOTICES) break;
      if (p.data.noN || p.data.nb) continue;
      weekRoll(p, now);
      const w = p.data.wkp;
      if (!w || w.s || w.i !== weekId(now) - 1) continue;
      w.s = 1;
      const lines = weekLines(w);
      if (!(await d.store.playerMark(p)) || !lines.length) continue;
      sent += await sendTo(d.vk, d.store, [p.id], ["📅 Ваша прошлая неделя", "", ...lines, "", "Новая неделя началась, удачи!", "Отключить: «уведомления выкл»."].join("\n"));
    }
    if (sent) log.push(`личные итоги: ${sent}`);
  });

  await step("война гильдий", async () => {
    const prev = weekId(d.now()) - 1;
    const res = await d.store.guildWeekClose(prev, GUILD_WAR.gems, GUILD_WAR.treasury);
    if (!res) return;
    log.push(`неделя войны гильдий закрыта, призёров: ${res.length}`);
    for (const g of res) {
      const text = [
        `⚔ Итоги недели войны гильдий: «${g.name}» на ${g.rank} месте (${g.wp} очков)!`,
        `Каждому участнику +${GUILD_WAR.gems[g.rank - 1]} 💎, в казну +${GUILD_WAR.treasury[g.rank - 1]} 🪙.`,
        "Новая неделя уже началась: «война».",
      ].join("\n");
      await sendTo(d.vk, d.store, g.members, text);
      if (g.peer_id) await sendTo(d.vk, d.store, [g.peer_id], text);
    }
  });

  if (d.captcha) {
    await step("капча", async () => {
      const n = await d.captcha!();
      if (n) log.push(`капча: исключено ${n}`);
    });
  }

  await step("тревога", async () => {
    if (!d.admins?.length) return;
    const n = await d.store.errorsSince(60);
    if (n < ALERT_ERRORS) return;
    const last = Number(await d.store.kvGet("alert_err") ?? 0);
    if (d.now() - last < ALERT_EVERY) return;
    await d.store.kvSet("alert_err", String(d.now()));
    await sendTo(d.vk, d.store, d.admins, `⚠ Бот: ${n} ошибок за последний час. Подробности: «adm-errors».`);
    log.push(`тревога: ${n} ошибок за час`);
  });

  await step("донат", async () => {
    if (!d.donut) return;
    const day = mskDay(d.now());
    if ((await d.store.kvGet("donut_rec")) === day) return;
    await d.store.kvSet("donut_rec", day);
    log.push(await d.donut());
  });

  await step("сводка", async () => {
    if (!d.report || mskHour(d.now()) < 9) return;
    const day = mskDay(d.now());
    if ((await d.store.kvGet("report_day")) === day) return;
    await d.store.kvSet("report_day", day);
    log.push(await d.report());
  });

  if (Math.random() < 0.2) await d.store.cleanup().catch(() => {});
  return log.join("\n") || "ok";
}
