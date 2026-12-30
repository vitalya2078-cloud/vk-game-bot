// «Моя кнопка»: одно место внизу игрок занимает сам. Пульт владельца предлагаем и ставим только владельцу.
import { GameError, type Player } from "./engine.ts";
import { keyOf, lockOf, lowKeys, lowList, mineOf, OWN_KEY, PLACES, secOpen, shortOf, TREE } from "./nav.ts";
import { btn, Button, inline, Keyboard } from "./vk.ts";

interface Screen { text: string; kb: Keyboard }
const pairs = (l: Button[]) => l.reduce<Button[][]>((r, b, i) => (i % 2 ? r[r.length - 1].push(b) : r.push([b]), r), []);

/** Выбор: сначала раздел, потом дело. */
export function mbView(p: Player, owner: boolean, s?: string): Screen {
  const x = TREE.find((b) => b.k === s), own = mineOf(p);
  if (!x) {
    return {
      text: ["⭐ Моя кнопка", "", own.a.a === "mb" ? "Сейчас: место свободно" : `Сейчас: ${own.b}`, "", "Это место внизу ваше: поставьте сюда то, что открываете чаще всего.", "", "Выберите раздел, а в нём дело."].join("\n"),
      kb: inline(pairs([
        ...(owner ? [btn.cb("👑 Пульт", { a: "mbS", k: OWN_KEY }, "positive")] : []),
        ...TREE.filter((b) => secOpen(p, b.k) && b.k !== "more").map((b) => btn.cb(`${b.e} ${PLACES[b.k].b}`, { a: "mb", s: b.k }, "primary")),
        ...(p.data.mb && !owner ? [btn.cb("✖ Убрать", { a: "mbS", k: "" })] : []),
      ])),
    };
  }
  const down = new Set(lowList(p).map((l) => keyOf(l.a)));
  const list = x.in.filter((l) => !lockOf(p, l.a) && l.a.a !== "cat" && l.a.a !== "heroF" && !down.has(keyOf(l.a)));
  return {
    text: [`⭐ Моя кнопка: ${x.e} ${PLACES[x.k].b}`, "", list.length ? "Что поставить вниз?" : "Всё отсюда у вас уже внизу."].join("\n"),
    kb: inline(pairs(list.map((l) => btn.cb(shortOf(l), { a: "mbS", k: keyOf(l.a) }, "primary")))),
  };
}

/** Поставить кнопку. Пустое имя - убрать. */
export function mbSet(p: Player, owner: boolean, k: string): string {
  if (!k) {
    delete p.data.mb;
    return "⭐ Место снова свободно.";
  }
  if (k === OWN_KEY) {
    if (!owner) throw new GameError("Такая кнопка есть только у хозяина Эльтара.");
  } else {
    const x = lowKeys().get(k);
    if (!x) throw new GameError("Эта кнопка уже не работает. Откройте экран заново.");
    if (lockOf(p, x.a)) throw new GameError("Это откроется позже.");
  }
  p.data.mb = k;
  return `✅ Внизу теперь: ${mineOf(p).b}`;
}
