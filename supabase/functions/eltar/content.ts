// Мир «Хроник Эльтара»: классы, локации, монстры, предметы, цены.
// Все балансовые числа - здесь, чтобы настраивать игру в одном месте.

export const GAME_NAME = "Хроники Эльтара";

export type ClassId = "warrior" | "mage" | "ranger" | "paladin" | "rogue" | "necro" | "druid" | "berserk";
export type Slot = "weapon" | "armor" | "amulet";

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

export const RARITIES = [
  { name: "обычный", emoji: "⚪", mult: 1, weight: 600 },
  { name: "необычный", emoji: "🟢", mult: 1.25, weight: 250 },
  { name: "редкий", emoji: "🔵", mult: 1.55, weight: 110 },
  { name: "эпический", emoji: "🟣", mult: 1.9, weight: 35 },
  { name: "легендарный", emoji: "🟠", mult: 2.4, weight: 5 },
];

export const SLOT_INFO: Record<Slot, { name: string; emoji: string }> = {
  weapon: { name: "Оружие", emoji: "🗡" },
  armor: { name: "Броня", emoji: "🥋" },
  amulet: { name: "Амулет", emoji: "📿" },
};

// Названия предметов по ярусам (1..10)
export const ITEM_NAMES: Record<Slot, string[]> = {
  weapon: [
    "Меч странника", "Гоблинский тесак", "Клинок Эльтара", "Пепельная секира", "Клинок Бездны",
    "Ледяной клык", "Трезубец Аркана", "Громовой меч", "Клинок Эпох", "Разрыватель Пустоты",
  ],
  armor: [
    "Кожаный доспех", "Кольчуга налётчика", "Латы стражи", "Чешуйчатый панцирь", "Доспех Тьмы",
    "Шуба великана", "Чешуя Левиафана", "Латы Цитадели", "Доспех Вечности", "Покров Хаоса",
  ],
  amulet: [
    "Деревянный оберег", "Клык на шнурке", "Печать Эльтара", "Сердце пламени", "Око Бездны",
    "Слеза инея", "Жемчуг глубин", "Перо серафима", "Песочные часы", "Осколок Изнанки",
  ],
};

export const ITEM_SUFFIXES = ["силы", "ярости", "рассвета", "теней", "грома", "дракона", "звёзд", "королей"];

export const BALANCE = {
  startGold: 150,
  startPotions: 3,
  energyMax: 30,
  energyRegenMin: 4, // минут на 1 энергию
  hpRegenFullMin: 40, // за сколько минут полностью восстанавливается здоровье
  fightEnergy: 1,
  /** босс земли: вызов по кнопке после стольких побед над обычными врагами этой земли */
  bossAfter: 15,
  /** сила босса земли относительно обычного врага: здоровье, атака, защита, + уровни */
  boss: { hp: 3.2, atk: 1.4, def: 1.3, lvl: 2, reward: 5 },
  /** мини-босс: случайный усиленный враг земли (после нескольких побед в ней), награда и добыча лучше */
  elite: { chance: 0.07, after: 3, hp: 1.8, atk: 1.2, def: 1.15, lvl: 1, reward: 2 },
  lootChance: 0.22,
  gemFromBossChance: 0.35,
  deathGoldLoss: 0.1,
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
  forgeMax: 10,
  /** предел уровня героя */
  maxLevel: 1000,
};

/**
 * Сложность по силе героя: враг в походе усиливается, если снаряжение героя сильнее
 * обычного для его уровня (лавочного). Множитель = (сила / обычная сила) ^ exp, от 1 до max.
 * За усиленного врага награда (опыт и золото) больше: 1 + (множитель - 1) * reward.
 */
export const SCALE = { exp: 0.9, max: 6, reward: 0.8 };

/** Испытание: башня с волнами врагов, каждая сильнее прошлой. */
export const TRIAL = {
  id: 99, name: "Башня Испытаний", emoji: "🗼",
  energy: 3, perDay: 3,
  /** рост силы врага за волну, лечение между волнами (доля здоровья), каждая N-я волна - босс */
  growth: 0.05, heal: 0.35, bossEvery: 5, bossHp: 1.6, bossAtk: 1.15,
  /** доля копилки при гибели; кристаллы за каждые N пройденных волн */
  loseKeep: 0.5, gemsEvery: 10,
  /** награда волны: доля обычной награды за врага того же уровня, рост за волну */
  rewardBase: 1, rewardGrowth: 0.15,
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
