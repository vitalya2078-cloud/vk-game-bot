// Строки бота о ходе боя -> числа и события для анимации.

/** Строка бота без значков: у нас есть свои. */
const gems = (n) => n % 10 === 1 && n % 100 !== 11 ? "кристалл" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "кристалла" : "кристаллов";
export const tidy = (s) => s.replace(/(\d)\s*✨/gu, "$1 опыта").replace(/(\d)\s*🪙/gu, "$1 золота").replace(/(\d)\s*❤\uFE0F?/gu, "$1 здоровья").replace(/(\d+)\s*💎/gu, (_, n) => `${n} ${gems(+n)}`).replace(/\p{Extended_Pictographic}\uFE0F?/gu, "").replace(/^\s*•\s*/, "").replace(/\s{2,}/g, " ").replace(/\s+([!,.:])/g, "$1").trim();
/** То же для всплывашек: слова вместо значков, но числа в скобках и знаки игр остаются. */
export const words = (s) => s.replace(/(\d)\s*✨/gu, "$1 опыта").replace(/(\d)\s*🪙/gu, "$1 золота").replace(/(\d)\s*❤\uFE0F?/gu, "$1 здоровья").replace(/(\d+)\s*💎/gu, (_, n) => `${n} ${gems(+n)}`).replace(/(\d+)\s*🧪/gu, (_, n) => `${n} ${+n === 1 ? "зелье" : +n < 5 ? "зелья" : "зелий"}`).replace(/ ❤\uFE0F?$/u, "").replace(/^(?:🧪|🔵)\s*/u, "").replace(/🔵 /gu, "");
const nums = (s, sign) => [...s.matchAll(sign === "+" ? /\+(\d[\d\u00a0 ]*)/g : /[−-](\d[\d\u00a0 ]*)/g)].reduce((a, m) => a + Number(m[1].replace(/\D/g, "")), 0);
/** Что случилось в этом ходу. Числа берём из строк сервера; не нашли - останется разница здоровья. */
export function readTurn(lines, x) {
  const t = { first: 0, second: 0, foeHeal: 0, myHeal: 0, hurt: 0, crit: false, big: false, spike: false, dodge: false, stun: false, answer: false, foeCrit: false, breath: 0, rage: false };
  let need = ["hit", "skill", "knife", "scroll"].includes(x);
  for (const s of lines) {
    const minus = nums(s, "-"), plus = nums(s, "+"), at = (...e) => e.some((y) => s.startsWith(y));
    if (at("🥶 Стужа")) { t.frost = true; const m = s.match(/(\d+)\D+(\d+)/); if (m) { t.frostFoe = +m[1]; t.frostMe = +m[2]; } }
    else if (at("🔁 Петля")) t[/вы на ногах/.test(s) ? "loopMe" : "loopFoe"] = true;
    else if (at("✅", "•", "☠", "🏆", "🗼", "👑")) continue;
    else if (at("💚 Передышка")) t.breath = plus;
    else if (at("💚")) t.foeHeal = plus;
    else if (at("⏩")) t.second += minus;
    else if (at("💨")) t.dodge = true;
    else if (at("💫")) t.stun = true;
    else if (at("👊", "👀", "↩")) { if (!at("↩")) t.answer = true; }
    else if (at("🔥") && /ярост/.test(s)) t.rage = true;
    else if (need && minus) { need = false; t.first = minus; t.crit = /‼|КРИТ/.test(s); t.myHeal += plus; }
    else if (minus) { t.hurt += minus; t.big ||= at("💢"); t.spike ||= at("🌵"); t.foeCrit ||= at("🩸"); if (at("🛡")) t.answer = t.held = true; }
    else if (plus && /❤/.test(s)) t.myHeal += plus;
  }
  return t;
}
