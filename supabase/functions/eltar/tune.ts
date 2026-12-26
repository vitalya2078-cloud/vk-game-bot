// Настройки игры на ходу: владелец меняет числа и названия без выпуска новой версии. Хранится только то, что изменено.
import * as auction from "./auction.ts";
import * as auto from "./auto.ts";
import * as bonds from "./bonds.ts";
import * as boons from "./boons.ts";
import * as build from "./build.ts";
import * as calm from "./calm.ts";
import * as casino from "./casino.ts";
import * as comeback from "./comeback.ts";
import * as content from "./content.ts";
import * as delo from "./delo.ts";
import * as economy from "./economy.ts";
import * as engine from "./engine.ts";
import * as finds from "./finds.ts";
import * as foes from "./foes.ts";
import * as garden from "./garden.ts";
import * as hall from "./hall.ts";
import * as heads from "./heads.ts";
import * as hunt from "./hunt.ts";
import * as inn from "./inn.ts";
import * as letters from "./letters.ts";
import * as levels from "./levels.ts";
import * as maze from "./maze.ts";
import * as meta from "./meta.ts";
import * as meta2 from "./meta2.ts";
import * as meta3 from "./meta3.ts";
import * as mir from "./mir.ts";
import * as raid from "./raid.ts";
import * as road from "./road.ts";
import * as saga from "./saga.ts";
import * as shore from "./shore.ts";
import * as squad from "./squad.ts";
import * as stable from "./stable.ts";
import * as trakt from "./trakt.ts";
import * as war from "./war.ts";
import { LOW, lowKeys } from "./nav.ts";

const MODS: [name: string, title: string, m: Record<string, unknown>][] = [
  ["content", "⚔ Основа: баланс, классы, земли, вещи", content], ["meta", "🏅 Боссы, арена, питомцы, задания", meta], ["meta2", "🎪 Праздник, пропуск, подземелья", meta2],
  ["meta3", "🏡 Дом, рыбалка, вылазки", meta3], ["economy", "🏪 Лавка, сундуки, банк", economy], ["delo", "💼 Своё дело", delo], ["casino", "🎲 Игры", casino],
  ["engine", "🛠 Кузница и стойки", engine], ["auto", "🤖 Автобой", auto], ["shore", "🏖 Новый берег, реликвии", shore], ["war", "⚑ Война сторон", war], ["raid", "🐲 Рейды", raid],
  ["trakt", "🛤 Тракт", trakt], ["saga", "🗡 Легенда, альбом, путь", saga], ["mir", "🚩 Битва групп", mir], ["stable", "🐎 Конюшня", stable], ["garden", "🌻 Сад", garden], ["inn", "🍲 Харчевня", inn],
  ["finds", "🖼 Находки", finds], ["hunt", "🐾 Охота дня", hunt], ["heads", "🎯 Головы", heads], ["maze", "🌀 Лабиринт", maze], ["squad", "⚔ Отряд", squad], ["letters", "📨 Вести", letters],
  ["bonds", "🤝 Вдвоём, наставник, семья", bonds], ["build", "🏗 Стройка", build], ["auction", "🔨 Аукцион", auction], ["hall", "🏰 Гильдии", hall], ["levels", "🔓 На каком уровне что открыто", levels],
  ["foes", "🌬 Враги: стихии", foes], ["boons", "🗼 Дары Башни", boons], ["road", "❗ Встречи на дороге", road], ["calm", "🌾 Мирная жизнь", calm], ["comeback", "🎁 Возвращение", comeback],
];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !(v instanceof Set) && !(v instanceof Map) && !(v instanceof RegExp);
/** Что в группе можно менять: списки и наборы величин. Служебное (слова команд, запись о прошлом) не показываем. */
export const groupVars = (mod: string): string[] => {
  const m = MODS.find(([n]) => n === mod)?.[2];
  return m ? Object.keys(m).filter((k) => /^[A-Z][A-Z0-9_]*$/.test(k) && isObj(m[k]) && !/_WORDS$|^OLD_/.test(k)) : [];
};
export const GROUPS = MODS.map(([k, t]) => ({ k, t }));

const BAD = new Set(["__proto__", "constructor", "prototype"]);
/** «BALANCE.lootChance» и «content.BALANCE.lootChance» - одно и то же. Возвращает полный путь или null. */
export function fullPath(path: string): string | null {
  const a = path.split(".");
  if (a.some((x) => !x || BAD.has(x))) return null;
  if (groupVars(a[0]).includes(a[1])) return path;
  const mod = MODS.find(([n]) => groupVars(n).some((k) => k.toLowerCase() === a[0].toLowerCase()));
  return mod ? [mod[0], groupVars(mod[0]).find((k) => k.toLowerCase() === a[0].toLowerCase())!, ...a.slice(1)].join(".") : null;
}
/** Где лежит величина: хозяин и ключ. */
function spot(path: string): { o: Record<string, unknown>; k: string } | null {
  const a = path.split(".");
  let o: unknown = MODS.find(([n]) => n === a[0])?.[2];
  for (const k of a.slice(1, -1)) {
    if (!isObj(o) || !Object.hasOwn(o, k)) return null;
    o = o[k];
  }
  const k = a[a.length - 1];
  return a.length > 2 && isObj(o) && Object.hasOwn(o, k) ? { o, k } : null;
}
export function tuneGet(path: string): unknown {
  const a = path.split(".");
  if (a.length === 2) return groupVars(a[0]).includes(a[1]) ? MODS.find(([n]) => n === a[0])![2][a[1]] : undefined;
  const s = spot(path);
  return s ? s.o[s.k] : undefined;
}

type Prim = number | string | boolean;
export interface Cfg { tune: Record<string, Prim>; low: string[] }
const KEY = "own_cfg", TTL = 30_000;
const was = new Map<string, Prim>();
let at = 0, raw = "", from: unknown = null;

/** Величина как в коде: до правок. */
export const tuneWas = (path: string): Prim | undefined => was.get(path);

function apply(c: Cfg): void {
  for (const [p, v] of was) { const s = spot(p); if (s) s.o[s.k] = v; }
  was.clear();
  for (const [p, v] of Object.entries(c.tune)) {
    const s = spot(p);
    // величину могли убрать или поменять ей вид в новой версии: такую правку пропускаем
    if (!s || typeof s.o[s.k] !== typeof v) continue;
    was.set(p, s.o[s.k] as Prim);
    s.o[s.k] = v;
  }
  LOW.over = c.low.filter((k) => k === "mb" || lowKeys().has(k));
}
interface KV { kvGet(k: string): Promise<string | null>; kvSet(k: string, v: string): Promise<unknown> }
export async function cfg(store: KV): Promise<Cfg> {
  const x = JSON.parse((await store.kvGet(KEY)) || "{}") as Partial<Cfg>;
  return { tune: x.tune ?? {}, low: x.low ?? [] };
}
/** Подхватить правки. Другие копии бота видят их не позже чем через полминуты. */
export async function tuneLoad(store: KV, now = Date.now()): Promise<void> {
  if (from === store && now - at < TTL && now >= at) return;
  const s = (await store.kvGet(KEY)) || "";
  if (s !== raw || from !== store) apply({ tune: {}, low: [], ...(s ? JSON.parse(s) : {}) });
  [at, raw, from] = [now, s, store];
}
export async function cfgSave(store: KV, c: Cfg): Promise<void> {
  const s = JSON.stringify(c);
  await store.kvSet(KEY, s);
  apply(c);
  [at, raw, from] = [Date.now(), s, store];
}
