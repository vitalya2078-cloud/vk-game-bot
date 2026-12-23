// Кнопки после боя: рядом с «Ещё бой» только зелье или босс.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";
import { newPlayerData } from "../supabase/functions/eltar/engine.ts";

Deno.test("после боя: «Ещё бой» с зельем в паре, без зелья одна, низ всегда один и тот же", async () => {
  const t = await makeBot(), A = 1001;
  const end = async (hp: number, pots: number) => {
    await t.store.createPlayer(A, "Герой", "warrior", 100, { ...newPlayerData(t.now()), wins: 9, pio: 0, tut: undefined } as any).catch(() => {});
    const p = (await t.store.getPlayer(A))!;
    p.level = 20;
    p.data.battle = null;
    p.data.energy = 30;
    p.data.hp = 9999;
    p.data.potions = { small: pots, big: 0 };
    delete p.data.rd;
    await t.store.savePlayer(p);
    await t.press(A, { a: "go", l: 1 });
    const q = (await t.store.getPlayer(A))!;
    q.data.hp = hp;
    q.data.battle!.mob.hp = 1;
    q.data.battle!.w = undefined;
    q.data.battle!.mob.atk = q.data.battle!.mob.matk = 0;
    await t.store.savePlayer(q);
    t.vk.reset();
    await t.press(A, { a: "act", x: "hit" });
    return (t.vk.calls.filter((c) => c.params.keyboard).map((c) => typeof c.params.keyboard === "string" ? JSON.parse(c.params.keyboard) : c.params.keyboard)
      .find((k: any) => k.inline)?.buttons ?? []).map((r: any) => r.map((b: any) => b.action.label));
  };
  const hurt = await end(150, 5), whole = await end(9999, 0);
  const row = (rows: string[][]) => rows.find((r) => r.includes("⚔ Ещё бой"))!;
  assertEquals(row(hurt), ["⚔ Ещё бой", "🧪 Выпить 5"]);
  assertEquals(row(whole), ["⚔ Ещё бой"]);
  for (const x of [hurt, whole]) assert(x.some((r: string[]) => r.join() === "🗺 Земли,👤 Герой,🎒 Сумка"), JSON.stringify(x));
  await t.db.close();
});
