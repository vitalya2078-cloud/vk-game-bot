// Общий сбор и сбор админов: любые привычные слова, и админский не поднимает всю беседу.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { makeBot } from "./harness.ts";

const ADMIN = 7001, B = 7002, D = 7003;
let C = 2_000_000_001; // между созывами 10 минут, поэтому беседа каждый раз новая
Deno.test("сбор всех и сбор админов словами", async () => {
  const t = await makeBot({ seed: 5, named: true });
  t.vk.chatAdmins = [ADMIN];
  t.vk.members = [{ id: ADMIN }, { id: B }, { id: D }];
  const call = async (u: number, s: string) => {
    C++;
    t.vk.reset();
    t.advance(3_700_000);
    await t.msg(u, s, { peer_id: C });
    return t.vk.calls.filter((c) => c.method === "messages.send").map((c) => String(c.params.message)).join("\n");
  };
  for (const s of ["созыв", "сбор", "общий сбор", "всем сбор", "калл", "Эль, общий сбор"]) {
    const r = await call(ADMIN, s);
    assert(r.includes(`id${B}`) && r.includes(`id${D}`), `${s}: ${r}`);
  }
  for (const s of ["созыв админов", "сбор админов", "админы сбор", "позвать админов", "общий сбор админов", "админам сбор", "Эль, сбор админов"]) {
    const r = await call(B, s);
    assertEquals([r.includes(`id${ADMIN}`), r.includes(`id${D}`)], [true, false], `${s}: ${r}`);
  }
  await t.db.close();
});
