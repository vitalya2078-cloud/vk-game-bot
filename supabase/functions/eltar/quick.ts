// Вопрос на скорость: Эль сам подкидывает беседе задачку раз в столько сообщений, сколько выбрал админ. Первый верный ответ получает искры.
import type { View } from "./bot.ts";
import type { ChatModule } from "./chat.ts";
import { normAnswer } from "./chat.ts";
import { GameError, type Rng } from "./engine.ts";
import { WIN, winSparks } from "./glue.ts";
import { QUIZ } from "./meta.ts";
import type { Ask, Pack } from "./packs.ts";
import { mskDay } from "./progress.ts";
import type { Store } from "./store.ts";

/** Слова для перемешанных букв: у каждого одна разгадка. */
const WORDS = `самовар подушка верблюд карандаш молоток черепаха варенье гитара скамейка облако фонарь чемодан тетрадь лестница крокодил пуговица рюкзак сковорода велосипед ромашка
телефон корабль пирамида барабан кастрюля лягушка полотенце календарь бабочка шоколад снегирь каникулы холодильник зонтик муравей пингвин будильник качели одуванчик клубника
вертолет наушники апельсин светофор библиотека космонавт мороженое парашют якорь дирижер`.split(/\s+/);
/** Свои загадки: вопрос и все принимаемые ответы. */
const RIDDLES: [string, string[]][] = [
  ["Чем больше из неё берёшь, тем больше она становится. Что это?", ["яма"]],
  ["Стоит на столе, свистит, а дорожные правила не нарушает. Кто это?", ["чайник"]],
  ["Его роняют, когда смеются, и бьют, когда злятся, а он всё в серванте. О чём речь?", ["посуда", "стакан", "тарелка"]],
  ["Утром его заводят, вечером ставят, а он всё равно будит не вовремя. Что это?", ["будильник"]],
  ["Сколько месяцев в году имеют двадцать восемь дней?", ["12", "все", "двенадцать"]],
  ["Что можно увидеть с закрытыми глазами?", ["сон", "сны"]],
  ["У него четыре ноги, а ходить не умеет. Зато на нём обедают.", ["стол"]],
  ["Он всегда у вас впереди, но увидеть его нельзя.", ["завтра", "завтрашний день", "будущее"]],
  ["Что идёт, не двигаясь с места?", ["время", "часы"]],
  ["Имя у вас, а пользуются им в основном другие.", ["имя", "мое имя", "твое имя"]],
  ["Висит груша, свет даёт, есть её никто не берёт.", ["лампочка", "лампа"]],
  ["Чем её больше, тем меньше видно.", ["темнота", "тьма"]],
  ["Горбатый, а не верблюд, через реку лёг и не встаёт.", ["мост"]],
  ["Ключей много, а ни одной двери не открыть. Зато музыка есть.", ["пианино", "рояль", "фортепиано"]],
];
export interface Quick { q: string; a: string[] }

export function makeQuick(rng: Rng): Quick {
  const n = (a: number, b: number) => a + Math.floor(rng() * (b - a + 1)), kind = rng();
  if (kind < 0.35) {
    const op = n(0, 3);
    if (op === 0) { const a = n(12, 89), b = n(12, 89); return { q: `Сколько будет ${a} + ${b}?`, a: [String(a + b)] }; }
    if (op === 1) { const a = n(50, 150), b = n(11, 49); return { q: `Сколько будет ${a} − ${b}?`, a: [String(a - b)] }; }
    if (op === 2) { const a = n(3, 12), b = n(3, 12); return { q: `Сколько будет ${a} × ${b}?`, a: [String(a * b)] }; }
    const a = n(3, 9), b = n(3, 9), c = n(2, 20);
    return { q: `Сколько будет ${a} × ${b} + ${c}?`, a: [String(a * b + c)] };
  }
  if (kind < 0.7) {
    const w = WORDS[n(0, WORDS.length - 1)], l = [...w];
    do for (let i = l.length - 1; i > 0; i--) { const j = n(0, i); [l[i], l[j]] = [l[j], l[i]]; } while (l.join("") === w);
    return { q: `Соберите слово из букв: ${l.join(" ").toUpperCase()}`, a: [w] };
  }
  if (kind < 0.85) { const [q, a] = RIDDLES[n(0, RIDDLES.length - 1)]; return { q, a: a.map(normAnswer) }; }
  const x = QUIZ[n(0, QUIZ.length - 1)];
  return { q: x.q, a: x.a.map(normAnswer) };
}

export class QuickPack implements Pack {
  readonly id = "qck";
  constructor(private c: ChatModule, private st: Store, private rng: Rng, private now: () => number) {}

  async command(x: Ask): Promise<View | null> {
    if (!x.inChat || !/^(?:быстрый вопрос|вопрос на скорость)$/.test(x.t)) return null;
    const wait = await this.st.use(x.peer, 0, "быстрый вопрос", 0, 2, mskDay(this.now()), new Date(this.now()).getTime());
    if (wait) throw new GameError("Дайте беседе подумать над прошлым вопросом. Новый можно через пару минут.");
    return { text: await this.next(x.peer), fresh: true };
  }
  private async next(peer: number): Promise<string> {
    const q = makeQuick(this.rng);
    await this.st.quickPut(peer, q.q, q.a);
    return `⚡ Вопрос на скорость!\n\n${q.q}\n\nПервый верный ответ получит искры. Время: 10 минут.`;
  }
  /** Счётчик сообщений дошёл до нужного числа. */
  async due(peer: number): Promise<void> {
    await this.c.say(peer, await this.next(peer));
  }
  /** Сообщение могло быть ответом. */
  async hear(peer: number, u: number, text: string): Promise<boolean> {
    if (!text || text.length > 40) return false;
    const r = await this.st.quickHit(peer, normAnswer(text));
    if (!r) return false;
    const n = await winSparks(this.st, peer, u, WIN.game, this.now());
    await this.c.say(peer, `⚡ ${await this.c.link(u)} быстрее всех: «${r.a}», ${r.secs} с.${n ? ` +${n} 🎇` : "\nИскр на сегодня уже хватит, но слава остаётся."}`);
    return true;
  }
}
