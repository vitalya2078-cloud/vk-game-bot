// ВК разрешает сообществу около 20 запросов в секунду. Когда запросов больше, складываем их в один execute (до 25 вызовов сразу).

import { VkApi, VkError } from "./vk.ts";

interface Job { m: string; p: Record<string, unknown>; ok: (x: unknown) => void; no: (e: unknown) => void }

export class BatchVk implements VkApi {
  private queue: Job[] = [];
  private timer = false;
  private next = 0;
  constructor(private inner: VkApi, private perSec = 18, private size = 25, private maxCode = 50_000) {}

  call<T = any>(m: string, p: Record<string, unknown>): Promise<T> {
    return new Promise<T>((ok, no) => {
      this.queue.push({ m, p, ok: ok as (x: unknown) => void, no });
      this.kick();
    });
  }

  private kick(): void {
    if (this.timer || !this.queue.length) return;
    this.timer = true;
    setTimeout(() => {
      this.timer = false;
      this.next = Math.max(Date.now(), this.next) + 1000 / this.perSec;
      this.flush();
      this.kick();
    }, Math.max(0, this.next - Date.now()));
  }

  private flush(): void {
    const part: Job[] = [];
    let len = 0;
    while (this.queue.length && part.length < this.size) {
      const code = BatchVk.code(this.queue[0]);
      if (part.length && len + code.length > this.maxCode) break;
      len += code.length;
      part.push(this.queue.shift()!);
    }
    if (part.length === 1) this.inner.call(part[0].m, part[0].p).then(part[0].ok, part[0].no);
    else this.together(part);
  }

  /** Параметры - строками, как в обычном запросе: у вложенных объектов (клавиатура) это JSON. */
  private static code(j: Job): string {
    const p: Record<string, string> = {};
    for (const [k, v] of Object.entries(j.p)) if (v !== undefined && v !== null) p[k] = typeof v === "object" ? JSON.stringify(v) : String(v);
    return `API.${j.m}(${JSON.stringify(p)})`;
  }

  private async together(part: Job[]): Promise<void> {
    try {
      // результат каждого вызова и ошибки: execute отдаёт false на месте неудачных
      const r = await this.inner.call<{ response: unknown[]; errors: { error_code: number; error_msg: string }[] }>("execute", {
        code: `return [${part.map(BatchVk.code).join(",")}];`,
      });
      const errors = [...r.errors];
      part.forEach((j, i) => {
        const x = r.response[i];
        if (x !== false) return j.ok(x);
        const e = errors.shift();
        // перегрузка внутри пачки или ответ на кнопку (он живёт секунды): этот вызов повторим отдельно
        if (!e || j.m === "messages.sendMessageEventAnswer" || e.error_code === 6 || e.error_code === 9 || e.error_code === 10) this.inner.call(j.m, j.p).then(j.ok, j.no);
        else j.no(new VkError(e.error_code, e.error_msg));
      });
    } catch (e) {
      // ВК отверг execute целиком - ничего не выполнено, отправляем по одному в порядке очереди
      if (!(e instanceof VkError) || e.code < 0) return part.forEach((j) => j.no(e));
      console.error("execute", e);
      for (const j of part) await this.inner.call(j.m, j.p).then(j.ok, j.no);
    }
  }
}
