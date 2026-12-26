// Числа «Своего дела» для страницы сайта, прямо из правил бота: delo.json. Запуск: deno run -A docs/gaid/delo.ts > docs/gaid/delo.json
// Свежесть проверяет tests/kniga.test.ts.
import * as d from "../../supabase/functions/eltar/delo.ts";
export const delo = () => ({
  D: d.D, jobs: d.JOBS.map(({ s: _, ...x }) => x), ranks: d.RANKS, farm: d.FARM, biz: d.BIZ, props: d.PROPS, tools: d.TOOLS, rare: d.RARE, sets: d.SETS, setAll: d.SET_ALL,
  news: d.NEWS.map((x) => [x.e, x.t]), titles: d.TITLES, prices: d.PRICES,
  // для сверки повторённых на сайте расчётов: день, новость, цена урожая
  days: Array.from({ length: 40 }, (_, i) => { const n = 20800 + i, t = n * 86_400_000; return [n, d.NEWS.indexOf(d.newsOf(t)), d.cropPrice(t)]; }),
});
if (import.meta.main) console.log(JSON.stringify(delo()));
