// Мир «Хроник Эльтара»: классы, локации, монстры, предметы, цены.
// Все балансовые числа - здесь, чтобы настраивать игру в одном месте.

export const GAME_NAME = "Хроники Эльтара";

export type ClassId = "warrior" | "mage" | "ranger" | "paladin" | "rogue" | "necro" | "druid" | "berserk";
export type Slot = "weapon" | "offhand" | "armor" | "gloves" | "boots" | "amulet";

export interface ClassDef {
  id: ClassId;
  name: string;
  emoji: string;
  about: string;
  base: { hp: number; atk: number; def: number; crit: number };
  perLevel: { hp: number; atk: number; def: number };
  skill: { name: string; about: string; cooldown: number };
  dodge: number; // шанс уклониться от удара монстра, %
  role: string; // роль в бою - для карточки выбора класса
  diff: 1 | 2 | 3; // сложность игры за класс
  pros: string;
  cons: string;
}

export const CLASSES: Record<ClassId, ClassDef> = {
  warrior: {
    id: "warrior", name: "Воин", emoji: "🛡",
    about: "Крепкий и живучий. Много здоровья и брони.",
    base: { hp: 130, atk: 12, def: 8, crit: 5 },
    perLevel: { hp: 15, atk: 2.2, def: 1.9 },
    skill: { name: "Сокрушение", about: "удар ×2.2, оглушает врага на ход", cooldown: 3 },
    dodge: 3,
    role: "танк, держит удар", diff: 1,
    pros: "много здоровья и брони, прощает ошибки",
    cons: "урон ниже, чем у других",
  },
  mage: {
    id: "mage", name: "Маг", emoji: "🔮",
    about: "Хрупкий, но бьёт сильнее всех.",
    base: { hp: 90, atk: 16, def: 4, crit: 8 },
    perLevel: { hp: 10, atk: 3.3, def: 1 },
    skill: { name: "Огненный шар", about: "урон ×2.6, сквозь броню", cooldown: 4 },
    dodge: 5,
    role: "урон магией", diff: 3,
    pros: "самая сильная атака, умение пробивает броню",
    cons: "мало здоровья, тяжело в долгих боях",
  },
  ranger: {
    id: "ranger", name: "Следопыт", emoji: "🏹",
    about: "Ловкий: частые криты и уклонения.",
    base: { hp: 105, atk: 14, def: 6, crit: 15 },
    perLevel: { hp: 12, atk: 2.6, def: 1.4 },
    skill: { name: "Двойной выстрел", about: "две стрелы ×1.1, крит ×2", cooldown: 3 },
    dodge: 12,
    role: "меткий стрелок", diff: 2,
    pros: "частые криты и уклонения",
    cons: "средняя броня, многое решает удача",
  },
  paladin: {
    id: "paladin", name: "Паладин", emoji: "⚜",
    about: "Святой рыцарь: бьёт и лечит себя.",
    base: { hp: 120, atk: 13, def: 7, crit: 6 },
    perLevel: { hp: 14, atk: 2.6, def: 1.8 },
    skill: { name: "Свет небес", about: "удар ×1.7 и лечение 25% здоровья", cooldown: 3 },
    dodge: 3,
    role: "воин света, лечится сам", diff: 1,
    pros: "крепкий и сам себя лечит",
    cons: "без ярких сильных сторон",
  },
  rogue: {
    id: "rogue", name: "Разбойник", emoji: "🥷",
    about: "Тень с кинжалом: уклоняется и бьёт в спину.",
    base: { hp: 95, atk: 15, def: 5, crit: 12 },
    perLevel: { hp: 10, atk: 2.9, def: 1.1 },
    skill: { name: "Удар из тени", about: "гарантированный крит ×2.5", cooldown: 3 },
    dodge: 16,
    role: "убийца из тени", diff: 3,
    pros: "лучшее уклонение, гарантированный крит",
    cons: "хрупкий, если враг попал - больно",
  },
  necro: {
    id: "necro", name: "Некромант", emoji: "💀",
    about: "Повелитель смерти: крадёт жизнь врагов.",
    base: { hp: 95, atk: 15, def: 5, crit: 6 },
    perLevel: { hp: 11, atk: 2.9, def: 1.1 },
    skill: { name: "Похищение жизни", about: "урон ×2.1, лечит на 75% урона", cooldown: 3 },
    dodge: 5,
    role: "похищает жизнь", diff: 2,
    pros: "восстанавливает здоровье ударами",
    cons: "слабая защита в начале",
  },
  druid: {
    id: "druid", name: "Друид", emoji: "🍃",
    about: "Хранитель леса: ослабляет врагов.",
    base: { hp: 110, atk: 13, def: 6, crit: 7 },
    perLevel: { hp: 13, atk: 2.5, def: 1.5 },
    skill: { name: "Гнев природы", about: "урон ×1.9, враг бьёт вдвое слабее", cooldown: 3 },
    dodge: 7,
    role: "ослабляет врагов", diff: 2,
    pros: "враги бьют слабее, ровные статы",
    cons: "долго добивает сильных врагов",
  },
  berserk: {
    id: "berserk", name: "Берсерк", emoji: "🪓",
    about: "Чем больше ран - тем страшнее удар.",
    base: { hp: 120, atk: 14, def: 5, crit: 8 },
    perLevel: { hp: 14, atk: 2.6, def: 1.2 },
    skill: { name: "Кровавая ярость", about: "урон ×1.8 + до ×1.6 от потерянного здоровья", cooldown: 3 },
    dodge: 4,
    role: "ярость на грани смерти", diff: 3,
    pros: "страшный урон при низком здоровье",
    cons: "надо рисковать и держать мало здоровья",
  },
};

export interface MobDef { key: string; name: string; emoji: string }

export interface LocationDef {
  id: number;
  name: string;
  emoji: string;
  about: string;
  minLevel: number;
  mobLevel: [number, number];
  mobs: MobDef[];
  boss: MobDef;
  tier: number; // ярус добычи
}

export const LOCATIONS: LocationDef[] = [
  {
    id: 1, name: "Шепчущий лес", emoji: "🌲", tier: 1,
    about: "Туман, волчий вой и тропы, что ведут не туда.",
    minLevel: 1, mobLevel: [1, 5],
    mobs: [
      { key: "wolf", name: "Серый волк", emoji: "🐺" },
      { key: "slime", name: "Болотный слизень", emoji: "🟢" },
      { key: "boar", name: "Дикий вепрь", emoji: "🐗" },
    ],
    boss: { key: "treant", name: "Древень-страж", emoji: "🌳" },
  },
  {
    id: 2, name: "Пещеры Кривого Клыка", emoji: "⛏", tier: 2,
    about: "Гоблинские норы, полные краденого добра.",
    minLevel: 5, mobLevel: [5, 10],
    mobs: [
      { key: "goblin", name: "Гоблин-налётчик", emoji: "👺" },
      { key: "spider", name: "Пещерный паук", emoji: "🕷" },
      { key: "shaman", name: "Гоблин-шаман", emoji: "🧌" },
    ],
    boss: { key: "chief", name: "Вождь Кривой Клык", emoji: "👹" },
  },
  {
    id: 3, name: "Руины Эльтара", emoji: "🏚", tier: 3,
    about: "Павшая столица. Мёртвые здесь не спят.",
    minLevel: 10, mobLevel: [10, 16],
    mobs: [
      { key: "skeleton", name: "Скелет-латник", emoji: "💀" },
      { key: "wraith", name: "Плакальщица", emoji: "👻" },
      { key: "necro", name: "Костяной колдун", emoji: "🧙" },
    ],
    boss: { key: "fallen", name: "Павший рыцарь Эльтара", emoji: "⚔" },
  },
  {
    id: 4, name: "Пепельные пустоши", emoji: "🌋", tier: 4,
    about: "Земля горит, небо в пепле, в пепле - драконьи тени.",
    minLevel: 16, mobLevel: [16, 23],
    mobs: [
      { key: "elemental", name: "Огненный дух", emoji: "🔥" },
      { key: "salamander", name: "Саламандра", emoji: "🦎" },
      { key: "golem", name: "Пепельный голем", emoji: "🗿" },
    ],
    boss: { key: "wyvern", name: "Виверна Пеплокрылая", emoji: "🐉" },
  },
  {
    id: 5, name: "Чертог Бездны", emoji: "🌌", tier: 5,
    about: "Край мира. Отсюда пришла Тьма.",
    minLevel: 24, mobLevel: [24, 35],
    mobs: [
      { key: "shade", name: "Тень Бездны", emoji: "🌑" },
      { key: "devourer", name: "Пожиратель душ", emoji: "👁" },
      { key: "warden", name: "Демон-страж", emoji: "😈" },
    ],
    boss: { key: "lord", name: "Владыка Бездны", emoji: "👿" },
  },
  // земли за краем мира: для героев выше 35 уровня, последняя без предела
  {
    id: 6, name: "Хребет Ледяных Клыков", emoji: "🏔", tier: 6,
    about: "Вечная вьюга и пещеры, где спят ледяные великаны.",
    minLevel: 36, mobLevel: [36, 60],
    mobs: [
      { key: "varg", name: "Морозный варг", emoji: "🐺" },
      { key: "harpy", name: "Буранная гарпия", emoji: "🦅" },
      { key: "icegiant", name: "Ледяной великан", emoji: "🧊" },
    ],
    boss: { key: "rimequeen", name: "Королева Инея", emoji: "👸" },
  },
  {
    id: 7, name: "Затонувший Аркан", emoji: "🌊", tier: 7,
    about: "Город магов на дне моря. Колокола звонят из глубины.",
    minLevel: 61, mobLevel: [61, 100],
    mobs: [
      { key: "drowned", name: "Утопленник-чародей", emoji: "🧟" },
      { key: "tentacle", name: "Щупальце кракена", emoji: "🐙" },
      { key: "siren", name: "Сирена глубин", emoji: "🧜" },
    ],
    boss: { key: "leviathan", name: "Левиафан Аркана", emoji: "🐋" },
  },
  {
    id: 8, name: "Небесная цитадель", emoji: "☁", tier: 8,
    about: "Крепость на облаках. Её стражи давно забыли милосердие.",
    minLevel: 101, mobLevel: [101, 180],
    mobs: [
      { key: "seraph", name: "Падший серафим", emoji: "👼" },
      { key: "stormguard", name: "Грозовой страж", emoji: "⚡" },
      { key: "griffin", name: "Буревой грифон", emoji: "🦁" },
    ],
    boss: { key: "archon", name: "Архонт Грозы", emoji: "🌩" },
  },
  {
    id: 9, name: "Пределы Времени", emoji: "⏳", tier: 9,
    about: "Здесь прошлое и будущее сражаются друг с другом.",
    minLevel: 181, mobLevel: [181, 300],
    mobs: [
      { key: "epochwatch", name: "Часовой Эпох", emoji: "⌛" },
      { key: "echo", name: "Эхо павшего героя", emoji: "👤" },
      { key: "sandwyrm", name: "Песчаный змей", emoji: "🐍" },
    ],
    boss: { key: "devourer_ages", name: "Пожиратель Веков", emoji: "🕰" },
  },
  {
    id: 10, name: "Изнанка мира", emoji: "🕳", tier: 10,
    about: "У этой земли нет дна. Чем глубже, тем страшнее враги.",
    minLevel: 301, mobLevel: [301, 1000],
    mobs: [
      { key: "faceless", name: "Безликий", emoji: "🎭" },
      { key: "voidworm", name: "Червь пустоты", emoji: "🪱" },
      { key: "stareater", name: "Звездоед", emoji: "🌠" },
    ],
    boss: { key: "chaos", name: "Первозданный Хаос", emoji: "🌀" },
  },
];

/** Редкость: вес выпадения и с какого уровня героя может выпасть (ниже - не падает). */
export const RARITIES = [
  { name: "обычный", emoji: "⚪", mult: 1, weight: 520, minLevel: 1 },
  { name: "необычный", emoji: "🟢", mult: 1.25, weight: 300, minLevel: 1 },
  { name: "редкий", emoji: "🔵", mult: 1.55, weight: 140, minLevel: 1 },
  { name: "эпический", emoji: "🟣", mult: 1.9, weight: 35, minLevel: 10 },
  { name: "легендарный", emoji: "🟠", mult: 2.4, weight: 5, minLevel: 30 },
  { name: "мифический", emoji: "🔴", mult: 3, weight: 0.8, minLevel: 60 },
  { name: "героический", emoji: "🌟", mult: 3.8, weight: 0.05, minLevel: 100 },
];

export const SLOT_INFO: Record<Slot, { name: string; emoji: string }> = {
  weapon: { name: "Оружие", emoji: "🗡" },
  offhand: { name: "Вторая рука", emoji: "🔰" },
  armor: { name: "Броня", emoji: "🥋" },
  gloves: { name: "Перчатки", emoji: "🧤" },
  boots: { name: "Обувь", emoji: "🥾" },
  amulet: { name: "Амулет", emoji: "📿" },
};
export const SLOTS = Object.keys(SLOT_INFO) as Slot[];


// ---------- типы снаряжения, урон и защита ----------

/** p - физический урон, m - магический, x - смешанный (поровну) */
export type DmgType = "p" | "m" | "x";
export type StatKey = "atk" | "matk" | "def" | "mdef" | "hp" | "crit" | "dodge" | "haste";

export const STAT_INFO: Record<StatKey, { e: string; name: string; pct?: boolean }> = {
  atk: { e: "⚔", name: "Физ. атака" },
  matk: { e: "🪄", name: "Маг. атака" },
  def: { e: "🛡", name: "Физ. защита" },
  mdef: { e: "🧿", name: "Маг. защита" },
  hp: { e: "❤", name: "Здоровье" },
  crit: { e: "🎯", name: "Крит", pct: true },
  dodge: { e: "💨", name: "Уклонение", pct: true },
  haste: { e: "⏩", name: "Второй ход", pct: true },
};
export const STAT_KEYS = Object.keys(STAT_INFO) as StatKey[];

export type Kind =
  | "sword" | "axe" | "hammer" | "dagger" | "bow" | "staff" | "scythe" | "totem"
  | "shield" | "grimoire" | "quiver" | "parry"
  | "plate" | "mail" | "leather" | "robe"
  | "gauntlets" | "bracers" | "boots" | "greaves"
  | "amulet" | "ring" | "talisman"
  | "spear" | "glaive" | "sabre" | "rapier" | "claws" | "mace" | "flail" | "crossbow" | "wand" | "orb" | "sickle"
  | "buckler" | "horn" | "lantern" | "mirror"
  | "brig" | "cloak" | "vest"
  | "mitts" | "wraps" | "jack" | "sandals"
  | "medal" | "earring" | "brooch";

/**
 * Тип вещи: слот, название и доля характеристик от «бюджета» уровня вещи:
 * атаки (3 + ур×1,7), защиты (2 + ур×1,25), здоровья (ур×4), крита (2 + ур×0,18), уклонения и второго хода (1,5 + ур×0,03).
 */
export const KINDS: Record<Kind, { slot: Slot; name: string; k: Partial<Record<StatKey, number>> }> = {
  sword: { slot: "weapon", name: "Меч", k: { atk: 1, crit: 0.4 } },
  axe: { slot: "weapon", name: "Топор", k: { atk: 1.15 } },
  hammer: { slot: "weapon", name: "Молот", k: { atk: 0.95, def: 0.3 } },
  dagger: { slot: "weapon", name: "Кинжал", k: { atk: 0.8, crit: 0.7, haste: 1 } },
  bow: { slot: "weapon", name: "Лук", k: { atk: 0.9, crit: 0.6, dodge: 0.6 } },
  staff: { slot: "weapon", name: "Посох", k: { matk: 1.05 } },
  scythe: { slot: "weapon", name: "Коса", k: { matk: 0.9, hp: 0.35 } },
  totem: { slot: "weapon", name: "Тотем", k: { matk: 0.85, mdef: 0.35, hp: 0.2 } },
  // щит закрывает, но тяжёл: шанс второго хода ниже
  shield: { slot: "offhand", name: "Щит", k: { def: 0.6, mdef: 0.4, hp: 0.4, haste: -1.2 } },
  grimoire: { slot: "offhand", name: "Гримуар", k: { matk: 0.35, crit: 0.4, mdef: 0.2 } },
  quiver: { slot: "offhand", name: "Колчан", k: { atk: 0.3, crit: 0.5, haste: 0.5 } },
  parry: { slot: "offhand", name: "Дага", k: { atk: 0.3, dodge: 0.8, haste: 0.4 } },
  plate: { slot: "armor", name: "Латы", k: { def: 1.3, mdef: 0.7, hp: 1.1 } },
  mail: { slot: "armor", name: "Кольчуга", k: { def: 1.1, mdef: 0.9, hp: 1 } },
  leather: { slot: "armor", name: "Кожанка", k: { def: 0.9, mdef: 0.9, hp: 0.9, dodge: 1 } },
  robe: { slot: "armor", name: "Мантия", k: { def: 0.7, mdef: 1.3, hp: 0.85, crit: 0.3 } },
  gauntlets: { slot: "gloves", name: "Перчатки", k: { atk: 0.25, crit: 0.5, def: 0.2 } },
  bracers: { slot: "gloves", name: "Наручи", k: { matk: 0.25, mdef: 0.3, crit: 0.3 } },
  boots: { slot: "boots", name: "Сапоги", k: { dodge: 0.8, def: 0.3, hp: 0.3 } },
  greaves: { slot: "boots", name: "Поножи", k: { def: 0.5, mdef: 0.3, hp: 0.5 } },
  amulet: { slot: "amulet", name: "Амулет", k: { crit: 1, hp: 0.6 } },
  ring: { slot: "amulet", name: "Кольцо", k: { crit: 0.6, haste: 1.2, hp: 0.3 } },
  talisman: { slot: "amulet", name: "Талисман", k: { mdef: 0.6, crit: 0.4, hp: 0.8 } },
  // новые виды - только в конец: лавочный герой (shopHero) носит первый вид класса
  spear: { slot: "weapon", name: "Копьё", k: { atk: 1, def: 0.2 } },
  glaive: { slot: "weapon", name: "Глефа", k: { atk: 1.02, dodge: 0.7 } },
  sabre: { slot: "weapon", name: "Сабля", k: { atk: 0.95, crit: 0.5, haste: 0.4 } },
  rapier: { slot: "weapon", name: "Рапира", k: { atk: 0.88, crit: 0.8, dodge: 0.5 } },
  claws: { slot: "weapon", name: "Когти", k: { atk: 0.85, crit: 0.3, haste: 1.6 } },
  mace: { slot: "weapon", name: "Булава", k: { atk: 0.93, mdef: 0.35 } },
  flail: { slot: "weapon", name: "Цеп", k: { atk: 1, hp: 0.3 } },
  // тяжёлый: бьёт сильно, но перезаряжать долго
  crossbow: { slot: "weapon", name: "Арбалет", k: { atk: 1.08, crit: 0.5, haste: -0.8 } },
  wand: { slot: "weapon", name: "Жезл", k: { matk: 0.92, crit: 0.3, haste: 0.9 } },
  orb: { slot: "weapon", name: "Сфера", k: { matk: 0.95, crit: 0.8 } },
  sickle: { slot: "weapon", name: "Серп", k: { matk: 0.92, crit: 0.3, dodge: 0.8 } },
  buckler: { slot: "offhand", name: "Баклер", k: { def: 0.6, mdef: 0.2, hp: 0.2, dodge: 0.8 } },
  horn: { slot: "offhand", name: "Рог", k: { atk: 0.25, hp: 0.5, crit: 0.3 } },
  lantern: { slot: "offhand", name: "Фонарь", k: { matk: 0.25, mdef: 0.3, hp: 0.4 } },
  mirror: { slot: "offhand", name: "Зеркало", k: { matk: 0.25, mdef: 0.5, dodge: 0.6 } },
  brig: { slot: "armor", name: "Бригантина", k: { def: 1.15, mdef: 0.8, hp: 1, crit: 0.3 } },
  cloak: { slot: "armor", name: "Плащ", k: { def: 0.8, mdef: 1, hp: 0.9, dodge: 0.6, haste: 0.6 } },
  vest: { slot: "armor", name: "Ряса", k: { def: 0.75, mdef: 1.2, hp: 1.1 } },
  mitts: { slot: "gloves", name: "Рукавицы", k: { atk: 0.15, def: 0.4, hp: 0.4 } },
  wraps: { slot: "gloves", name: "Обмотки", k: { def: 0.3, mdef: 0.4, dodge: 0.6, haste: 1.2, hp: 0.5 } },
  jack: { slot: "boots", name: "Ботфорты", k: { def: 0.4, crit: 0.4, dodge: 0.5, hp: 0.25 } },
  sandals: { slot: "boots", name: "Сандалии", k: { mdef: 0.5, haste: 0.8, hp: 0.35 } },
  medal: { slot: "amulet", name: "Медальон", k: { def: 0.5, crit: 0.4, hp: 0.9 } },
  earring: { slot: "amulet", name: "Серьга", k: { crit: 0.7, dodge: 1.2, hp: 0.4 } },
  brooch: { slot: "amulet", name: "Брошь", k: { mdef: 0.4, crit: 0.6, haste: 0.8, hp: 0.4 } },
};

export type Trick = "riposte" | "pierce" | "bleed" | "crush" | "ward" | "first" | "rhythm" | "spark" | "drain";
/** Приёмы оружия: работают, когда герой дерётся сам (не в автобое и не в дуэлях). */
export const TRICKS: Record<Trick, { e: string; n: string; about: string; k: number }> = {
  riposte: { e: "↩", n: "Ответный выпад", about: "ответный удар сильнее на 25%", k: 0.25 },
  pierce: { e: "📌", n: "Пробой", about: "удар не замечает трети защиты врага", k: 0.35 },
  bleed: { e: "🩸", n: "Рана", about: "крит ранит: на следующем ходу враг теряет ещё 35% этого урона", k: 0.35 },
  crush: { e: "💫", n: "Оглушение", about: "каждый десятый удар лишает врага хода", k: 0.1 },
  ward: { e: "🧿", n: "Оберег", about: "когда здоровья меньше трети, враг бьёт на 20% слабее", k: 0.2 },
  first: { e: "🎯", n: "Из засады", about: "первый удар боя сильнее на 50%", k: 0.5 },
  rhythm: { e: "🥁", n: "Ритм", about: "каждый третий удар сильнее на 30%", k: 0.3 },
  spark: { e: "✨", n: "Искра", about: "удар сразу после умения сильнее на 35%", k: 0.35 },
  drain: { e: "🌾", n: "Жатва", about: "удар возвращает здоровье: 10% урона, но не больше 4% запаса", k: 0.1 },
};
export const WEAPON_TRICK: Partial<Record<Kind, Trick>> = {
  sword: "riposte", spear: "riposte", rapier: "pierce", crossbow: "pierce", axe: "bleed", sabre: "bleed", hammer: "crush", flail: "crush",
  mace: "ward", totem: "ward", dagger: "first", bow: "first", claws: "rhythm", glaive: "rhythm", wand: "rhythm", staff: "spark", orb: "spark",
  scythe: "drain", sickle: "drain",
};

/** Вещи старого образца (без типа) считаются этими. */
export const DEFAULT_KIND: Record<Slot, Kind> = { weapon: "sword", offhand: "shield", armor: "mail", gloves: "gauntlets", boots: "boots", amulet: "amulet" };

/** Именная вещь: шанс среди редких и лучше; доля комплектов «под класс»; ковка части комплекта (во сколько раз дороже обычной ковки, камни). */
export const NAMED = { from: 2, chance: 0.3, own: 0.7, level: 12, gold: 3, ore: 2, stone: 3 };
export interface NamedSet { e: string; b: string; of: string; for: ClassId[]; mod: Partial<Record<2 | 4 | 6, Record<string, number>>> }
/** Именные комплекты: части любой земли и уровня, бонусы за 2, 4 и 6 вещей (складываются с комплектом земли). */
export const NAMED_SETS: Record<string, NamedSet> = {
  wolf: { e: "🐺", b: "Волчий", of: "Волчьей стаи", for: ["ranger", "berserk", "druid"], mod: { 2: { crit: 3 }, 4: { haste: 3 }, 6: { atk: 0.09 } } },
  watch: { e: "🏔", b: "Дозорный", of: "Северного дозора", for: ["warrior", "paladin"], mod: { 2: { hp: 0.05 }, 4: { def: 0.08 }, 6: { ctr: 0.2, atk: 0.05 } } },
  ember: { e: "🔥", b: "Огненный", of: "Последнего костра", for: ["berserk", "warrior", "mage"], mod: { 2: { potion: 0.15 }, 4: { hp: 0.06 }, 6: { atk: 0.09 } } },
  owl: { e: "🦉", b: "Совиный", of: "Ночной совы", for: ["rogue", "ranger", "necro"], mod: { 2: { dodge: 3 }, 4: { crit: 4 }, 6: { critp: 0.25 } } },
  salt: { e: "🌊", b: "Морской", of: "Солёного ветра", for: ["rogue", "ranger", "druid"], mod: { 2: { haste: 2 }, 4: { hp: 0.06 }, 6: { atk: 0.08, haste: 2 } } },
  star: { e: "🔭", b: "Звёздный", of: "Старого звездочёта", for: ["mage", "druid"], mod: { 2: { skill: 0.08 }, 4: { def: 0.07 }, 6: { skill: 0.2 } } },
  thorn: { e: "🌹", b: "Терновый", of: "Тернового леса", for: ["druid", "paladin", "necro"], mod: { 2: { def: 0.05 }, 4: { potion: 0.25 }, 6: { hp: 0.07, atk: 0.05 } } },
  crown: { e: "👑", b: "Королевский", of: "Забытого короля", for: ["paladin", "warrior", "mage"], mod: { 2: { xp: 0.04 }, 4: { gold: 0.04 }, 6: { atk: 0.05, def: 0.05, hp: 0.05 } } },
  raven: { e: "🐦", b: "Вороний", of: "Вороньего пира", for: ["necro", "rogue", "berserk"], mod: { 2: { critp: 0.1 }, 4: { crit: 4 }, 6: { atk: 0.09 } } },
  anvil: { e: "⚒", b: "Гномий", of: "Гномьего горна", for: ["warrior", "paladin", "berserk"], mod: { 2: { def: 0.05 }, 4: { hp: 0.07 }, 6: { def: 0.08, atk: 0.05 } } },
  moon: { e: "🌙", b: "Лунный", of: "Серебряной луны", for: ["mage", "necro", "druid"], mod: { 2: { dodge: 2 }, 4: { skill: 0.12 }, 6: { atk: 0.08 } } },
  rider: { e: "🏇", b: "Конный", of: "Вольных всадников", for: ["ranger", "warrior", "rogue", "berserk"], mod: { 2: { haste: 2 }, 4: { ctr: 0.15 }, 6: { atk: 0.07, crit: 3 } } },
};

/** Слово яруса в названии вещи: «Посох Бездны», «Латы инея». */
export const TIER_WORDS = ["странника", "налётчика", "Эльтара", "пепла", "Бездны", "инея", "глубин", "грозы", "эпох", "Изнанки"];

/**
 * Боевые свойства класса: тип урона (атака класса идёт в физическую или магическую),
 * маг. защита как доля физической, шанс второго хода, своё снаряжение (+profBonus к его характеристикам).
 */
export const CLASS_COMBAT: Record<ClassId, { dt: "p" | "m"; mres: number; haste: number; kinds: Kind[] }> = {
  warrior: { dt: "p", mres: 0.7, haste: 3, kinds: ["sword", "axe", "hammer", "spear", "glaive", "mace", "shield", "buckler", "horn", "plate", "mail", "brig", "gauntlets", "mitts", "greaves", "jack", "amulet", "medal"] },
  mage: { dt: "m", mres: 1.3, haste: 3, kinds: ["staff", "totem", "wand", "orb", "grimoire", "mirror", "robe", "cloak", "vest", "bracers", "wraps", "boots", "sandals", "talisman", "brooch"] },
  ranger: { dt: "p", mres: 0.9, haste: 7, kinds: ["bow", "dagger", "crossbow", "spear", "sabre", "quiver", "horn", "leather", "cloak", "gauntlets", "wraps", "boots", "jack", "ring", "earring"] },
  paladin: { dt: "p", mres: 1.15, haste: 2, kinds: ["hammer", "sword", "mace", "flail", "spear", "shield", "grimoire", "lantern", "plate", "mail", "brig", "gauntlets", "mitts", "greaves", "jack", "amulet", "talisman", "medal"] },
  rogue: { dt: "p", mres: 0.95, haste: 11, kinds: ["dagger", "sword", "rapier", "claws", "sabre", "parry", "buckler", "leather", "cloak", "gauntlets", "wraps", "boots", "jack", "ring", "earring"] },
  necro: { dt: "m", mres: 1.1, haste: 3, kinds: ["scythe", "staff", "sickle", "orb", "grimoire", "lantern", "robe", "vest", "bracers", "wraps", "boots", "sandals", "talisman", "brooch"] },
  druid: { dt: "m", mres: 1.2, haste: 6, kinds: ["totem", "staff", "sickle", "wand", "grimoire", "lantern", "mirror", "leather", "robe", "cloak", "bracers", "wraps", "boots", "sandals", "amulet", "brooch"] },
  berserk: { dt: "p", mres: 0.85, haste: 8, kinds: ["axe", "hammer", "claws", "flail", "glaive", "shield", "parry", "horn", "mail", "leather", "brig", "gauntlets", "mitts", "greaves", "jack", "ring", "medal"] },
};

/** Тип урона врагов (кого нет - бьют физически). Броня: физические крепче против оружия, магические - против чар. */
export const MOB_DT: Record<string, DmgType> = {
  slime: "x", shaman: "m", treant: "x",
  wraith: "m", necro: "m", fallen: "x",
  elemental: "m", salamander: "x", wyvern: "x",
  shade: "x", devourer: "m", lord: "m",
  harpy: "x", rimequeen: "m",
  drowned: "m", siren: "m", leviathan: "x",
  seraph: "m", stormguard: "x", archon: "m",
  echo: "x", devourer_ages: "m",
  faceless: "m", stareater: "m", chaos: "x",
};

export const GEAR = {
  /** бонус к характеристикам своего снаряжения класса */
  profBonus: 0.15,
  /** сила крита; крит сверх предела добавляет per за каждый %, но не больше max */
  critK: 1.8, critOver: { per: 0.002, max: 0.6 },
  /** шанс, что добыча будет снаряжением своего класса (иначе - любой тип) */
  ownKindChance: 0.6,
  /** доп. свойств у вещи по редкости */
  affixes: [0, 1, 1, 2, 3, 3, 4],
  /** доля бюджета на одно доп. свойство */
  affixK: { atk: 0.2, matk: 0.2, def: 0.3, mdef: 0.3, hp: 0.3, crit: 0.5, dodge: 0.8, haste: 0.8 } as Record<StatKey, number>,
  /** пределы: уклонение, второй ход, крит */
  cap: { dodge: 40, haste: 30, crit: 60 },
  /** перековка доп. свойств: камней по редкости, кристаллов за один камень */
  rerollStones: [0, 1, 1, 2, 3, 4, 5],
  rerollGemsPerStone: 8,
  /** камни перемен: мини-босс (шанс 1 камня), босс земли (1 + шанс второго) */
  stoneElite: 0.4,
  stoneBossExtra: 0.35,
  /** товар дня в лавке: оружие, броня и аксессуар; редкость до редкой; цена = цена обычной вещи × mult */
  stock: { weights: [55, 30, 15], priceMult: [1.5, 3, 6], named: 10 },
  /** заточка за золото: шанс успеха на +N (до +3 - всегда), при неудаче вещь теряет уровень заточки (с +7 - иногда два) */
  forgeChance: [1, 1, 1, 0.8, 0.7, 0.6, 0.5, 0.4, 0.33, 0.25],
  forgeDrop2: 0.35,
};

/** Расходники боя: тратят ход, бьют сильнее обычного удара; с собой - не больше max каждого. */
export const CONSUMABLES = {
  knife: { name: "Метательный нож", e: "🔪", mult: 1.8, magic: false, max: 3, price: (lvl: number) => 40 + lvl * 8 },
  scroll: { name: "Свиток молнии", e: "📜", mult: 1.8, magic: true, max: 3, price: (lvl: number) => 40 + lvl * 8 },
} as const;
export type ConsKind = keyof typeof CONSUMABLES;

export const BALANCE = {
  startGold: 150,
  startPotions: 3,
  /** до этого уровня опыта нужно вдвое меньше (первый вечер новичка) */
  fastUntil: 5,
  energyMax: 30,
  energyRegenMin: 4, // минут на 1 энергию
  hpRegenFullMin: 40, // за сколько минут полностью восстанавливается здоровье
  fightEnergy: 1,
  autoReward: 2 / 3, // доля награды в автобое
  autoRewardBoss: 0.8, // она же до конца дня, если босс земли побеждён вручную
  /** надбавка за выдержку: чем дольше герой в походе, тем щедрее каждый следующий бой; cap - потолок доли, ручной бой всегда выгоднее */
  autoLong: { cap: 0.95, steps: [{ min: 120, k: 0.3 }, { min: 60, k: 0.2 }, { min: 30, k: 0.1 }] },
  /** автобой: надбавка за усиленного врага не выше этой (руками - до ×5) */
  autoScaleMax: 1.5,
  /** усталость: после стольких автобоёв за день (МСК) награда и находки умножаются на k */
  autoTired: [{ from: 300, k: 0.25 }, { from: 150, k: 0.5 }],
  /** добыча автобоя вместо вещей: шансы за победу, трофеи сразу продаются за долю цены обычной вещи */
  autoLoot: { mat: 0.25, potion: 0.03, trophy: 0.3, trophyPrice: 0.5, questShare: 0.5 },
  /** сундук похода: за автобой от fights боёв без поражений */
  autoChest: { fights: 25, daily: 2, mats: [4, 8] as [number, number], stone: 0.25 },
  /** босс земли: вызов по кнопке после стольких побед над обычными врагами этой земли */
  bossAfter: 15,
  /** сила босса земли относительно обычного врага: здоровье, атака, защита, + уровни */
  boss: { hp: 3.2, atk: 1.4, def: 1.3, lvl: 2, reward: 5, repeatReward: 1.6 },
  /** общая сила врагов (здоровье, атака) - под снаряжение из шести вещей */
  mob: { hp: 1.15, atk: 1.1 },
  /** мини-босс: случайный усиленный враг земли (после нескольких побед в ней), награда и добыча лучше */
  elite: { chance: 0.07, after: 3, hp: 1.8, atk: 1.2, def: 1.15, lvl: 1, reward: 2 },
  lootChance: 0.3,
  gemFromBossChance: 0.35,
  deathGoldLoss: 0.1,
  /** поражение не отнимает больше стольких монет за уровень */
  deathGoldMax: 50,
  fleeChance: 0.55,
  inventoryMax: 30,
  potionSmall: { heal: 0.35, price: 25, herbs: 3, craftGold: 5 },
  potionBig: { heal: 0.7, price: 70, herbs: 7, craftGold: 15 },
  /** зелий за один бой: обычный враг, босс, волна Башни Испытаний */
  potionLimit: { mob: 3, elite: 4, boss: 5, trialWave: 2 },
  energyRefillGems: 5,
  diceMin: 10,
  diceMax: 5000,
  duelMaxStake: 100000,
  renameCost: 500,
  guildCost: 2000,
  guildMinLevel: 5,
  guildBaseCap: 10,
  guildCapPerLevel: 5,
  guildUpgradePerLevel: 4000,
  guildMaxLevel: 10,
  guildBonusPerLevel: 0.03, // +3% золота и опыта за уровень гильдии (со 2-го)
  /** заточка: до soft - обычная, дальше мастерская (только для сильных героев, без отката) */
  forgeMax: 15,
  forgeSoft: 10,
  forgeMaster: { level: 50, chance: [0.25, 0.2, 0.15, 0.12, 0.1], k: [10, 13, 18, 24, 32] },
  /** дневная норма наград героя без ограничений: сверх неё - только опыт и рекорды, без золота и вещей */
  paid: { fight: 390, trial: 3, arena: 5, dungeon: 3 },
  /** доля выигрыша дуэли, которая сгорает */
  duelFee: 0.05,
  /** предел уровня героя */
  maxLevel: 1000,
};

/**
 * Сложность по силе героя: враг в походе усиливается, если снаряжение героя сильнее
 * обычного для его уровня (лавочного). Множитель = (сила / обычная сила) ^ exp, от 1 до max.
 * За усиленного врага награда (опыт и золото) больше: 1 + (множитель - 1) * reward.
 */
export const SCALE = {
  exp: 0.9, max: 6, reward: 0.8,
  /** какая часть усиления достаётся врагу (степень): остальное - выигрыш героя от хороших вещей */
  hp: 0.6, atk: 0.5, def: 0.4,
  /** башня меряет силу строже */
  trial: 0.85,
  /** запас здоровья врага в ручном бою опытного героя */
  tough: 0.5,
};

/** Испытание: башня с волнами врагов, каждая сильнее прошлой. */
export const TRIAL = {
  id: 99, name: "Башня Испытаний", emoji: "🗼",
  energy: 3, perDay: 3,
  /** рост силы врага за волну, лечение между волнами (доля здоровья), каждая N-я волна - босс */
  growth: 0.055, heal: 0.35, bossEvery: 5, bossHp: 1.6, bossAtk: 1.15,
  /** доля копилки при гибели; кристаллы за каждые N пройденных волн */
  loseKeep: 0.5, gemsEvery: 10,
  /** награда волны: доля обычной награды за врага того же уровня, рост за волну */
  rewardBase: 1, rewardGrowth: 0.12,
};

// Промыслы: добыча по таймеру
export const GATHER = {
  ore: { name: "Рудник", emoji: "⛏", item: "руда", perHour: 6 },
  herb: { name: "Травничество", emoji: "🌿", item: "травы", perHour: 7 },
} as const;
export type GatherKind = keyof typeof GATHER;
export const GATHER_HOURS = [0.5, 2, 8] as const;

// Лавка: снаряжение базового качества под уровень игрока
export const SHOP_GEAR_PRICE_PER_LEVEL = 18;
