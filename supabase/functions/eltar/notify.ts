// Расписание (GET ?tick=1 из pg_cron раз в 10 минут):
// мировой босс (уход по времени, награды, появление), закрытие сезона, напоминания игрокам.

import { SEASON_GEMS, seasonName } from "./meta.ts";
import { dueNotices, markNotices, noticeText, quietHours, seasonId } from "./progress.ts";
import { finalizeBosses, maybeSpawn, sendTo, TickDeps } from "./world.ts";

const MAX_NOTICES = 150;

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

  if (Math.random() < 0.2) await d.store.cleanup().catch(() => {});
  return log.join("\n") || "ok";
}
