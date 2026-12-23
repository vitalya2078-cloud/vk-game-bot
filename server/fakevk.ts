// Поддельный ВК для проверок: методы, execute, Long Poll, задержка и предел запросов в секунду, как у настоящего.

export interface FakeOpts { port: number; latency: number; rps: number }
const GID = 777;

export function fakeVk(o: FakeOpts) {
  const st = { by: {} as Record<string, number>, calls: 0, limited: 0, exec: 0, inExec: 0, msgs: 0, callbacks: 1, waits: [] as ((v: unknown) => void)[], events: [] as unknown[], ts: 1, onMsg: (_p: Record<string, string>) => {} };
  let win = 0, used = 0;
  const one = (m: string, p: Record<string, string>): unknown => {
    if (m === "groups.getById") return { groups: [{ id: GID }] };
    if (m === "users.get") return String(p.user_ids).split(",").map((id) => ({ id: Number(id), first_name: "Игрок" }));
    if (m === "messages.getConversationsById") return { items: [{ last_conversation_message_id: 1 }] };
    if (m === "groups.getLongPollServer") return { server: `http://127.0.0.1:${o.port}/lp`, key: "k", ts: String(st.ts) };
    if (m === "groups.getCallbackServers") return { items: st.callbacks ? [{ id: 5, url: "https://x.supabase.co/functions/v1/eltar" }] : [] };
    if (m === "groups.deleteCallbackServer") return st.callbacks = 0, 1;
    if (m === "messages.sendMessageEventAnswer" && p.event_data) st.onMsg({ peer_id: p.user_id });
    if (m === "messages.send" || m === "messages.edit") st.msgs++, st.onMsg(p);
    if (m === "messages.send" && p.peer_ids) return p.peer_ids.split(",").map((id) => ({ peer_id: Number(id), message_id: 1, conversation_message_id: 1 }));
    return 1;
  };
  const push = (e: unknown) => {
    st.events.push(e);
    st.waits.splice(0).forEach((f) => f(0));
  };
  const srv = Deno.serve({ port: o.port, hostname: "127.0.0.1", onListen: () => {} }, async (req) => {
    const url = new URL(req.url);
    if (url.pathname === "/lp") {
      const from = Number(url.searchParams.get("ts"));
      if (st.ts - 1 + st.events.length < from) await Promise.race([new Promise((r) => st.waits.push(r)), new Promise((r) => setTimeout(r, 2000))]);
      const updates = st.events.slice(from - 1);
      return Response.json({ ts: String(from + updates.length), updates });
    }
    const p = Object.fromEntries(new URLSearchParams(await req.text())), m = url.pathname.split("/").pop()!;
    st.calls++; st.by[m] = (st.by[m] ?? 0) + 1;
    const now = Date.now();
    if (now - win >= 1000) [win, used] = [now, 0];
    const over = ++used > o.rps;
    await new Promise((r) => setTimeout(r, o.latency));
    if (over) return st.limited++, Response.json({ error: { error_code: 6, error_msg: "Too many requests per second" } });
    if (m === "execute") {
      st.exec++;
      const calls: { m: string; p: Record<string, string> }[] = [];
      const API = new Proxy({}, { get: (_, a: string) => new Proxy({}, { get: (_, b: string) => (x: Record<string, string>) => (calls.push({ m: `${a}.${b}`, p: x }), one(`${a}.${b}`, x)) }) });
      const response = new Function("API", p.code)(API);
      st.inExec += calls.length;
      return calls.length > 25 ? Response.json({ error: { error_code: 13, error_msg: "too many API calls" } }) : Response.json({ response });
    }
    return Response.json({ response: one(m, p) });
  });
  return { st, push, close: () => srv.shutdown(), GID };
}
