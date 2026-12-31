import { assertEquals } from "jsr:@std/assert@1";
import { plain, renderPaper } from "../supabase/functions/eltar/images.ts";

Deno.test("картинка: от ссылки на человека остаётся имя", () => {
  assertEquals(plain("[id269175793|Анна]: 197 сообщений. Следом [id5|Пётр 🌸] (123) и [club7|Клуб] (51).", 200), "Анна: 197 сообщений. Следом Пётр (123) и Клуб (51).");
});

Deno.test("итоги года рисуются", async () => {
  const jpg = await renderPaper({ title: "Беседа", dates: "2026 год", year: true, foot: "Сообщений: 854, участников: 46", heads: [
    { h: "Голос года", t: "[id1|Анна]: 197 сообщений. Следом [id2|Пётр] (123) и [id3|Ирина] (51)." },
    { h: "Дружба года", t: "[id4|Василий] и [id5|Алексей]. Друзья на всю жизнь." },
    { h: "Награда года", t: "«Добряк»: вручили 7 раз." },
    { h: "Больше всех уважения", t: "[id1|Анна]: репутация 1." },
    { h: "Цитата года", t: "«у вас город обязательно?» [id6|Эльф]" },
    { h: "Самый шумный день", t: "30.12.2026: 565 сообщений." },
  ] });
  const out = Deno.env.get("PAPER_OUT");
  if (out) await Deno.writeFile(out, jpg);
  assertEquals([...jpg.slice(0, 2)], [0xff, 0xd8]);
});
