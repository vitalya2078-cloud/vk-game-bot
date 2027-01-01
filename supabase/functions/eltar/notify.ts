// Расписание (GET ?tick=1 из pg_cron раз в 10 минут):
// мировой босс (уход по времени, награды, появление), закрытие сезона, напоминания игрокам.

import { CHAT_ALIVE, CHAT_INVITE, CHAT_START, SEASON_GEMS, SEASON_GIFT_MIN, SEASON_GIFTS, seasonName, seasonTheme } from "./meta.ts";
import { GUILD_WAR } from "./meta2.ts";
import { weekId } from "./event.ts";
import { dueNotices, markNotices, NOTICE_GO, mskDay, mskHour, noticeText, quietHours, seasonId, seasonTitle } from "./progress.ts";
import { weekLines, weekRoll } from "./bonds.ts";
import type { Player } from "./engine.ts";
import { btn, fmt, inline } from "./vk.ts";
import { LEAGUE, leagueClose, weekDays } from "./league.ts";
import { LAMPS, lampTick, PAGES } from "./lamps.ts";
import { weekIndex } from "./weekfocus.ts";
import { topLinkTick } from "./toplink.ts";
import { comebackDue, comebackMark, comebackView, longGone } from "./comeback.ts";
import { npcCall } from "./npclife.ts";
import { drain, pool, sendChunk } from "./outbox.ts";
import { finalizeBosses, maybeSpawn, sendTo, TickDeps } from "./world.ts";

/** За один проход: сколько героев просмотреть на странице, сообщений одновременно, сколько секунд. */
const PAGE = 300, AT_ONCE = 8, NOTICE_MS = 25_000;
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
    const kind = seasonTheme(prev)?.gift, gift = kind ? SEASON_GIFTS[kind] : null;
    const winners = await d.store.seasonClose(prev, SEASON_GEMS, kind ? { min: SEASON_GIFT_MIN, kind, n: gift!.n } : null);
    if (!winners) return;
    log.push(`сезон ${seasonName(prev)} закрыт, наград: ${winners.length}`);
    // имена лучших для итогов на стене группы (autopost.ts)
    const best = await Promise.all(winners.filter((w) => w.rank <= 3).sort((a, b) => a.rank - b.rank).map((w) => d.store.getPlayer(w.id).then((p) => p?.name ?? "")));
    await d.store.kvSet("season_last", JSON.stringify({ sid: prev, at: d.now(), l: best.filter(Boolean) })).catch((e) => console.error("season_last", e));
    for (const w of winners) {
      const photo = w.rank <= 3 && kind ? await d.seasonCard?.(w, prev).catch((e) => (console.error("season card", e), "")) : "";
      await sendTo(d.vk, d.store, [w.id], [
        `🏆 Сезон «${seasonName(prev)}» завершён!`,
        `Ваше место: ${w.rank}, очков: ${w.sp}`,
        `Награда: +${w.gems} 💎${w.gift && gift ? ` и +${w.gift} ${gift.icon}` : ""}`,
        `Титул: «${seasonTitle(`${w.rank === 1 ? "c" : w.rank <= 3 ? "p" : "t"}:${prev}`)}»`,
        "",
        "Надеть титул: «титулы». Новый сезон уже начался!",
      ].join("\n"), photo || undefined);
    }
  });

  await step("напоминания", async () => {
    const now = d.now();
    if (quietHours(now)) {
      log.push("напоминания: тихие часы");
      return;
    }
    let sent = 0, back = 0, week = 0, calls = 0;
    // личные итоги: понедельник, днём, один раз; кто не играл на прошлой неделе - не трогаем
    const day = new Date(now + 3 * 3_600_000).getUTCDay(), weekly = day === 1 && mskHour(now) >= 11 && mskHour(now) < 22;
    const one = async ({ p, seen }: { p: Player; seen: number }) => {
      const k = comebackDue(p, seen, now);
      if (k) {
        comebackMark(p, k, seen, now);
        if (!(await d.store.playerMark(p))) return;
        const v = comebackView(p, k, await (d.news?.() ?? Promise.resolve([])).catch(() => []), now);
        back += await sendChunk(d.vk, d.store, [p.id], v.text, v.kb);
        return;
      }
      const kinds = longGone(seen, now) ? [] : dueNotices(p, now);
      if (kinds.length) {
        const text = noticeText(p, kinds, now);
        markNotices(p, kinds, now);
        // сначала отметка (без гонок и повторов), потом сообщение
        if (await d.store.playerMark(p)) sent += await sendChunk(d.vk, d.store, [p.id], `${text}\n\nОтключить напоминания: «уведомления выкл».`, inline(kinds.slice(0, 6).map((k) => [btn.cb(...NOTICE_GO[k], "positive")])));
        return;
      }
      weekRoll(p, now);
      const w = p.data.wkp;
      if (!weekly || !w || w.s || w.i !== weekId(now) - 1) {
        // странник зовёт сам: не чаще раза в сутки (npclife.ts)
        const v = d.npc ? await npcCall(d.store, p, seen, now, d.rng) : null;
        if (v && await d.store.playerMark(p)) calls += await sendChunk(d.vk, d.store, [p.id], v.text, v.kb);
        return;
      }
      w.s = 1;
      const lines = weekLines(w);
      if (!(await d.store.playerMark(p)) || !lines.length) return;
      week += await sendChunk(d.vk, d.store, [p.id], ["📅 Ваша прошлая неделя", "", ...lines, "", "Новая неделя началась, удачи!", "Отключить: «уведомления выкл»."].join("\n"));
    };
    // идём по страницам и помним место: при любом числе игроков очередь дойдёт до каждого
    const end = Date.now() + NOTICE_MS, stop = () => Date.now() > end;
    let after = Number(await d.store.kvGet("notify_cur") ?? 0), from = after, looped = !after;
    while (!stop()) {
      const page = await d.store.notifyPage(after, PAGE);
      await pool(page, AT_ONCE, (x) => one(x).catch((e) => console.error("notice", x.p.id, e)));
      if (page.length === PAGE) after = page[page.length - 1].p.id;
      else if (looped) {
        after = 0;
        break;
      } else [after, looped] = [0, true];
      if (looped && from && after >= from) break;
    }
    await d.store.kvSet("notify_cur", String(after));
    log.push(`напоминания: отправлено ${sent}`, ...(back ? [`письма ушедшим: ${back}`] : []), ...(week ? [`личные итоги: ${week}`] : []), ...(calls ? [`странники позвали: ${calls}`] : []));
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

  await step("рассылка", async () => {
    const r = await drain(d.vk, d.store, 10_000);
    if (r.parts) log.push(`рассылка: ${r.sent}`);
  });

  await step("беседы", async () => {
    for (const x of await d.store.chatStart(CHAT_START)) {
      log.push(`беседа пошла: ${x.by}`);
      await sendTo(d.vk, d.store, [x.by], `🏛 В беседе${x.title ? ` «${x.title.replace(/[\[\]|@*]/g, "")}»` : ""} уже общаются ${x.people} человек с Летописцем.\nСпасибо, что позвали! Вам +${CHAT_START.gems} 💎.\nЧерез неделю живого общения будет ещё +${CHAT_ALIVE.gems} 💎, а когда там заведутся герои, ещё +${CHAT_INVITE.gems} 💎.`);
    }
    for (const x of await d.store.chatAlive(CHAT_ALIVE)) {
      log.push(`живая беседа: ${x.by}`);
      // Вестник: титул тому, кто привёл Летописца в живую беседу (один раз, дальше только кристаллы)
      const vest = await d.store.titleAdd(x.by, "vest").catch(() => false);
      await sendTo(d.vk, d.store, [x.by], `🏛 Прошла неделя, а в беседе${x.title ? ` «${x.title.replace(/[\[\]|@*]/g, "")}»` : ""} по-прежнему общаются.\nСпасибо, что позвали и настроили Летописца. Вам +${CHAT_ALIVE.gems} 💎.${vest ? "\n🎖 И титул «Вестник Эльтара»: он уже в ваших титулах." : ""}`);
    }
    for (const x of await d.store.chatRewards(CHAT_INVITE)) {
      log.push(`награда за беседу: ${x.by}`);
      await sendTo(d.vk, d.store, [x.by], `🏛 Беседа${x.title ? ` «${x.title}»` : ""} ожила: в ней уже ${x.heroes} героев!\nСпасибо, что позвали Летописца. Вам +${CHAT_INVITE.gems} 💎.`);
    }
  });

  await step("лига", async () => {
    if (mskHour(d.now()) < 10) return; // итоги недели - утром понедельника, не ночью
    const w = await leagueClose(d.store, d.now());
    if (!w) return;
    log.push(`лига: ${w.peer}`);
    await sendTo(d.vk, d.store, [w.peer], `🏆 Ваша беседа - победитель Лиги бесед прошлой недели: ${fmt(w.score)} очков!\nВ казну беседы +${fmt(LEAGUE.gold)} 🪙. Новая неделя уже идёт: «лига бесед».`);
  });

  await step("ссылки топа", async () => {
    if (!d.topLink || quietHours(d.now())) return; // предупреждение беседам - днём
    const r = await topLinkTick(d.store, d.vk, d.now(), async (peer, text) => (await sendTo(d.vk, d.store, [peer], text)) > 0);
    if (r.warned || r.set || r.failed) log.push(`ссылки топа: предупредил ${r.warned}, поставил ${r.set}, не вышло ${r.failed}`);
  });

  await step("фонари", async () => {
    if (mskHour(d.now()) < 10) return; // считаем вчерашний день утром: весть беседам не ночью
    const r = await lampTick(d.store, d.now());
    if (!r) return;
    log.push(`фонари: +${r.add} (${r.lit}), зажигали ${r.people}`);
    if (r.titles.length) await sendTo(d.vk, d.store, r.titles, "🏮 Все 43 фонаря горят! Вы зажигали их вместе со всеми, и теперь у вас титул «Фонарщик».");
    if (r.page === null && !r.titles.length) return;
    // новая страница: весть беседам, где на этой неделе живо общаются (не чаще раза в день)
    const { from, to } = weekDays(weekIndex(d.now()));
    const chats = (await d.store.league(from, to, 30)).map((x) => x.peer);
    const [t] = r.page ? PAGES[r.page - 1] : ["", ""];
    const text = r.lit >= LAMPS.all
      ? "🏮 Город снова горит: все 43 фонаря зажжены! Спасибо всем, кто зажигал. Страницы: «фонари»."
      : `🏮 Ночью зажглось фонарей: ${r.add}, всего ${r.lit} из ${LAMPS.all}.\n📖 Открылась страница ${r.page}: «${t}». Читать: «фонари».`;
    if (chats.length) await sendTo(d.vk, d.store, chats, text);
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

  await step("премиум бесед", async () => {
    if (!d.paidDay) return;
    const day = mskDay(d.now());
    if ((await d.store.kvGet("prem_day")) === day) return;
    await d.store.kvSet("prem_day", day);
    log.push(await d.paidDay(day));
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
