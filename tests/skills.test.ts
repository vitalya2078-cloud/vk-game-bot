// Умения: открытие по уровням, выбор трёх, стихии и связки, фазы боссов; экран «Сегодня».
import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { kbPayloads, makeBot, seeded } from "./harness.ts";
import { battleTurn, newPlayerData, Player, skillEl, startBattle, stats } from "../supabase/functions/eltar/engine.ts";
import { CLASSES, ClassId } from "../supabase/functions/eltar/content.ts";
import { KB_VER } from "../supabase/functions/eltar/nav.ts";
import { comboOf, elOf, loadout, SKILL, SKILLS, takeSkill } from "../supabase/functions/eltar/skills.ts";

const T0 = Date.UTC(2026, 11, 23, 9), A = 931;
const hero = (cls: ClassId, level: number): Player => ({ id: A, name: "Герой", cls, level, xp: 0, gold: 0, gems: 0, pvp: 0, guild_id: null, banned: false, version: 1, data: { ...newPlayerData(T0), wins: 9 } });

Deno.test("умения: по шесть на класс, у каждого класса есть свои связки, имена влезают в кнопку", () => {
  for (const cls of Object.keys(CLASSES) as ClassId[]) {
    assertEquals(SKILLS[cls].length + 1, SKILL.open.length);
    for (const k of SKILLS[cls]) assert(k.n.length <= 16, k.n);
    const els = SKILL.open.map((_, i) => elOf(cls, i));
    const n = els.flatMap((a, i) => els.slice(i + 1).filter((b) => comboOf(a, b))).length;
    assert(n >= 4, `${cls}: ${n}`);
    // первые три умения уже складываются в связку: новичок увидит её сам
    const p = hero(cls, 8), l = loadout(p);
    assertEquals(l, [0, 1, 2]);
    assert(l.some((i) => l.some((j) => comboOf(elOf(cls, i), elOf(cls, j)))), cls);
  }
  assertEquals(loadout(hero("mage", 3)), [0]);
  const p = hero("mage", 30);
  assert(takeSkill(p, 4));
  assertEquals(loadout(p), [0, 1, 4]);
  assert(takeSkill(p, 4));
  assertEquals(loadout(p), [4, 0, 1]);
  assert(!takeSkill(p, 5));
});

Deno.test("бой: след, связка, своя перезарядка у каждого умения, слабость", () => {
  const p = hero("mage", 12);
  p.data.hp = stats(p).maxHp = stats(p).maxHp;
  const b = startBattle(p, 1, seeded(3), false, true);
  Object.assign(b.mob, { hp: 1e6, maxHp: 1e6, atk: 1, matk: 0 });
  assert(b.wk);
  const turn = (a: "hit" | "skill" | "skill2" | "skill3") => { b.w = undefined; p.data.hp = 1e5; return battleTurn(p, a, seeded(9)).lines.join("\n"); };
  turn("skill2");
  assertEquals([b.mk?.e, b.cx?.[0]], ["water", 3]);
  assertThrows(() => battleTurn(p, "skill2", seeded(1)), Error, "Водяной хлыст");
  assertMatch(turn("skill3"), /Связка «Разряд»/);
  assertEquals([b.mk, p.data.c?.combo, b.cx], [undefined, 1, [2, 4]]);
  turn("skill");
  assertEquals(b.mk?.e, "fire");
  turn("hit"); turn("hit"); turn("hit");
  assertEquals([b.mk, b.cx, b.cd], [undefined, [0, 0], 1]);
  b.wk = skillEl(p, 1);
  assertMatch(turn("skill2"), /В слабое место/);
});

Deno.test("экраны: три умения в бою, выбор умений, связки; «Сегодня» на главной", async () => {
  const t = await makeBot({ start: T0 });
  await t.store.createPlayer(A, "Герой", "mage", 1000, { ...newPlayerData(T0), kbv: KB_VER, pio: 0, wins: 9 } as Player["data"]);
  await t.db.query("update eltar.players set level = 30 where id = $1", [A]);
  const last = () => t.vk.calls.filter((x) => /send$|edit$/.test(x.method)).at(-1)!.params;
  await t.press(A, { a: "sk" });
  assertMatch(String(last().message), /В бой идут три/);
  await t.press(A, { a: "skS", i: 3 });
  assertEquals((await t.store.getPlayer(A))!.data.sk, [0, 1, 3]);
  await t.press(A, { a: "skC" });
  assertMatch(String(last().message), /Вам доступны сейчас[\s\S]*Оковы льда/);
  await t.press(A, { a: "go", l: 4 });
  assertMatch(String(last().message), /🎯 Слабость/);
  const acts = kbPayloads(last()).filter((x) => x.a === "act").map((x) => x.x);
  for (const x of ["hit", "guard", "skill", "skill2", "skill3", "potion", "flee"]) assert(acts.includes(x), x);
  await t.press(A, { a: "act", x: "skill2" });
  assertMatch(String(last().message), /След на враге: вода[\s\S]*связка «/);
  await t.press(A, { a: "act", x: "flee" });
  await t.press(A, { a: "home" });
  assert(kbPayloads(last()).some((x) => x.a === "q"));
  await t.press(A, { a: "q" });
  assertMatch(String(last().message), /🧭 Сегодня, 23 декабря/);
  assertEquals((await t.store.getPlayer(A))!.data.q!.list.length, 5);
  await t.db.close();
});
