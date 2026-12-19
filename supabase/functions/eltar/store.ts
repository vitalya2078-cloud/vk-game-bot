// Доступ к базе: все операции - SQL-функции g_* (см. supabase/migrations).
// В бою используется supabase.rpc, в тестах - PGlite с той же схемой.

import type { Player, PlayerData } from "./engine.ts";
import type { ClassId } from "./content.ts";

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<any>;

const FN_RE = /^[gc]_[a-z_]+$/;
const ARG_RE = /^p_[a-z_]+$/;

function literal(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("bad number");
    return Number.isInteger(v) ? String(v) : `${v}::numeric`;
  }
  if (typeof v === "bigint") return v.toString();
  const text = typeof v === "object" ? JSON.stringify(v) : String(v);
  if (text.includes("\u0000")) throw new Error("NUL in text");
  // standard_conforming_strings = on: внутри '...' экранируется только апостроф
  const q = `'${text.replace(/'/g, "''")}'`;
  return typeof v === "object" ? `${q}::jsonb` : q;
}

/**
 * Собирает вызов SQL-функции схемы eltar: select eltar.fn(p_a => 1, p_b => 'x') as r.
 * Значения встраиваются литералами без типа - Postgres сам подбирает типы по сигнатуре функции
 * (у параметров драйвера тип иногда «text», и тогда вызов не находит функцию с bigint).
 * Имена функций и аргументов проверяются по шаблону, строки экранируются.
 */
export function buildCall(fn: string, args: Record<string, unknown>): string {
  if (!FN_RE.test(fn)) throw new Error(`bad function name ${fn}`);
  const list = Object.entries(args).map(([k, v]) => {
    if (!ARG_RE.test(k)) throw new Error(`bad arg ${k}`);
    return `${k} => ${literal(v)}`;
  });
  return `select eltar.${fn}(${list.join(", ")}) as r`;
}

/** Rpc поверх любого исполнителя SQL, возвращающего строки. */
export function sqlRpc(exec: (sql: string) => Promise<{ r: unknown }[]>): Rpc {
  return async (fn, args) => {
    const rows = await exec(buildCall(fn, args));
    return rows[0]?.r ?? null;
  };
}

export class DbError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export interface TopRow { id: number; num?: number; name: string; cls: ClassId; level: number; gold: number; pvp: number }
export interface GuildRow { id: number; name: string; leader: number; treasury: number; level: number }
export interface GuildInfo extends GuildRow {
  members_count: number;
  power: number;
  members: { id: number; name: string; level: number; cls: ClassId }[];
}
export interface ChatMember {
  user_id: number; msgs: number; rep: number; warns: number; role: number; banned: boolean;
  muted_until: string | null; first_seen: string | null; partner: number | null; since: string | null; rank_msgs: number;
}
export interface ChatRow {
  peer_id: number; welcome: string | null; rules: string | null; antilink: boolean; warn_limit: number;
  admins: number[]; admins_fresh: boolean; bot_admin: boolean;
}
export interface Duel { id: number; peer_id: number; challenger: number; target: number; stake: number; status: string }

function toPlayer(r: any): Player | null {
  if (!r) return null;
  return {
    id: Number(r.id), num: r.num == null ? undefined : Number(r.num), name: r.name, cls: r.cls, level: r.level, xp: r.xp,
    gold: Number(r.gold), gems: r.gems, pvp: r.pvp,
    guild_id: r.guild_id == null ? null : Number(r.guild_id),
    guild_level: r.guild_level ?? null,
    banned: !!r.banned, version: r.version, data: r.data as PlayerData,
  };
}

const KNOWN = /\b([A-Z_]{3,})\b/;

export class Store {
  constructor(private rpcRaw: Rpc) {}

  private async rpc(fn: string, args: Record<string, unknown>): Promise<any> {
    try {
      return await this.rpcRaw(fn, args);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const m = msg.match(KNOWN);
      if (m && m[1] === msg.trim()) throw new DbError(m[1]);
      throw e;
    }
  }

  async getPlayer(id: number): Promise<Player | null> {
    return toPlayer(await this.rpc("g_player_get", { p_id: id }));
  }

  async createPlayer(id: number, name: string, cls: ClassId, gold: number, data: PlayerData): Promise<Player> {
    return toPlayer(await this.rpc("g_player_create", { p_id: id, p_name: name, p_cls: cls, p_gold: gold, p_data: data }))!;
  }

  /** null - запись уже изменилась (version), нужно перечитать и повторить. */
  async savePlayer(p: Player): Promise<Player | null> {
    return toPlayer(await this.rpc("g_player_save", {
      p_id: p.id, p_version: p.version, p_name: p.name, p_level: p.level, p_xp: p.xp,
      p_gold: p.gold, p_gems: p.gems, p_pvp: p.pvp, p_data: p.data,
    }));
  }

  async top(by: "level" | "gold" | "pvp", limit = 10): Promise<TopRow[]> {
    return ((await this.rpc("g_top", { p_by: by, p_limit: limit })) ?? []).map((r: any) => ({ ...r, id: Number(r.id), num: r.num == null ? undefined : Number(r.num), gold: Number(r.gold) }));
  }

  /** VK id героя по игровому ID или null. */
  async playerByNum(num: number): Promise<number | null> {
    const r = await this.rpc("g_player_by_num", { p_num: num });
    return r ? Number(r.id) : null;
  }

  async rank(id: number): Promise<number> {
    return Number((await this.rpc("g_rank", { p_id: id }))?.rank ?? 0);
  }

  async transfer(from: number, to: number, amount: number): Promise<boolean> {
    return !!(await this.rpc("g_transfer", { p_from: from, p_to: to, p_amount: amount }))?.ok;
  }

  guildCreate(leader: number, name: string, cost: number, minLevel: number): Promise<GuildRow> {
    return this.rpc("g_guild_create", { p_leader: leader, p_name: name, p_cost: cost, p_min_level: minLevel });
  }
  guildJoin(player: number, name: string, baseCap: number, perLevel: number): Promise<GuildRow> {
    return this.rpc("g_guild_join", { p_player: player, p_name: name, p_base_cap: baseCap, p_cap_per_level: perLevel });
  }
  guildLeave(player: number): Promise<{ disbanded: boolean; name: string; new_leader?: number }> {
    return this.rpc("g_guild_leave", { p_player: player });
  }
  guildKick(leader: number, target: number): Promise<{ ok: boolean }> {
    return this.rpc("g_guild_kick", { p_leader: leader, p_target: target });
  }
  async guildInfo(id: number): Promise<GuildInfo | null> {
    const g = await this.rpc("g_guild_info", { p_guild: id });
    if (!g) return null;
    return { ...g, id: Number(g.id), leader: Number(g.leader), treasury: Number(g.treasury), members: g.members.map((m: any) => ({ ...m, id: Number(m.id) })) };
  }
  guildDonate(player: number, amount: number): Promise<{ treasury: number; gold: number }> {
    return this.rpc("g_guild_donate", { p_player: player, p_amount: amount });
  }
  guildUpgrade(player: number, costPerLevel: number, maxLevel: number): Promise<{ level: number; treasury: number; cost: number }> {
    return this.rpc("g_guild_upgrade", { p_player: player, p_cost_per_level: costPerLevel, p_max_level: maxLevel });
  }
  async guildTop(limit = 10): Promise<{ id: number; name: string; level: number; members: number; power: number }[]> {
    return (await this.rpc("g_guild_top", { p_limit: limit })) ?? [];
  }

  async duelCreate(peer: number, challenger: number, target: number, stake: number): Promise<Duel> {
    const d = await this.rpc("g_duel_create", { p_peer: peer, p_challenger: challenger, p_target: target, p_stake: stake });
    return { ...d, id: Number(d.id), challenger: Number(d.challenger), target: Number(d.target) };
  }
  async duelAnswer(id: number, user: number, accept: boolean): Promise<Duel> {
    const d = await this.rpc("g_duel_answer", { p_id: id, p_user: user, p_accept: accept });
    return { ...d, id: Number(d.id), challenger: Number(d.challenger), target: Number(d.target) };
  }

  // ---------- беседы ----------

  chatOnMessage(peer: number, user: number): Promise<{ muted: boolean; muted_until: string | null; banned: boolean; role: number; antilink: boolean }> {
    return this.rpc("c_on_message", { p_peer: peer, p_user: user });
  }
  async chatMember(peer: number, user: number): Promise<ChatMember> {
    const m = await this.rpc("c_member", { p_peer: peer, p_user: user });
    return { ...m, user_id: Number(m.user_id), partner: m.partner == null ? null : Number(m.partner) };
  }
  async chat(peer: number): Promise<ChatRow> {
    const c = await this.rpc("c_chat", { p_peer: peer });
    return { ...c, admins: (c.admins ?? []).map(Number) };
  }
  chatSet(peer: number, key: "welcome" | "rules" | "antilink" | "warn_limit", value: string): Promise<unknown> {
    return this.rpc("c_chat_set", { p_peer: peer, p_key: key, p_value: value });
  }
  chatSetAdmins(peer: number, admins: number[], botAdmin: boolean): Promise<unknown> {
    return this.rpc("c_set_admins", { p_peer: peer, p_admins: admins, p_bot_admin: botAdmin });
  }
  async rep(peer: number, giver: number, target: number, delta: 1 | -1, cooldownMin: number): Promise<number> {
    return Number((await this.rpc("c_rep", { p_peer: peer, p_giver: giver, p_target: target, p_delta: delta, p_cooldown_min: cooldownMin })).rep);
  }
  async chatTop(peer: number, by: "rep" | "msgs", limit = 10): Promise<{ user_id: number; rep: number; msgs: number }[]> {
    return ((await this.rpc("c_top", { p_peer: peer, p_by: by, p_limit: limit })) ?? []).map((r: any) => ({ ...r, user_id: Number(r.user_id) }));
  }
  mute(peer: number, user: number, minutes: number): Promise<{ until: string | null }> {
    return this.rpc("c_mute", { p_peer: peer, p_user: user, p_minutes: minutes });
  }
  warn(peer: number, user: number, delta: number): Promise<{ warns: number; limit: number; kick: boolean }> {
    return this.rpc("c_warn", { p_peer: peer, p_user: user, p_delta: delta });
  }
  chatBan(peer: number, user: number, banned: boolean): Promise<unknown> {
    return this.rpc("c_ban", { p_peer: peer, p_user: user, p_banned: banned });
  }
  chatRole(peer: number, user: number, role: number): Promise<unknown> {
    return this.rpc("c_role", { p_peer: peer, p_user: user, p_role: role });
  }
  async moders(peer: number): Promise<number[]> {
    return ((await this.rpc("c_moders", { p_peer: peer })) ?? []).map(Number);
  }
  async propose(peer: number, from: number, to: number): Promise<{ id: number }> {
    const r = await this.rpc("c_propose", { p_peer: peer, p_from: from, p_to: to });
    return { id: Number(r.id) };
  }
  async proposeAnswer(id: number, user: number, accept: boolean): Promise<{ from_id: number; to_id: number; status: string }> {
    const r = await this.rpc("c_propose_answer", { p_id: id, p_user: user, p_accept: accept });
    return { from_id: Number(r.from_id), to_id: Number(r.to_id), status: r.status };
  }
  async divorce(peer: number, user: number): Promise<{ partner: number; days: number }> {
    const r = await this.rpc("c_divorce", { p_peer: peer, p_user: user });
    return { partner: Number(r.partner), days: Number(r.days ?? 0) };
  }
  async marriages(peer: number): Promise<{ a: number; b: number; since: string }[]> {
    return ((await this.rpc("c_marriages", { p_peer: peer })) ?? []).map((m: any) => ({ a: Number(m.a), b: Number(m.b), since: m.since }));
  }
  async randomMember(peer: number): Promise<number | null> {
    const r = await this.rpc("c_random_member", { p_peer: peer });
    return r ? Number(r.user_id) : null;
  }

  // ---------- картинки ----------

  async mediaList(): Promise<Record<string, { p: string; k: string | null }>> {
    return (await this.rpc("g_media_list", {})) ?? {};
  }
  mediaSet(key: string, photo: string, accessKey: string | null): Promise<unknown> {
    return this.rpc("g_media_set", { p_key: key, p_photo: photo, p_access_key: accessKey });
  }

  // ---------- ключ админа (VK ID) ----------

  oauthPut(state: string, verifier: string, scope: string): Promise<unknown> {
    return this.rpc("g_oauth_put", { p_state: state, p_verifier: verifier, p_scope: scope });
  }
  oauthTake(state: string): Promise<{ verifier: string; scope: string } | null> {
    return this.rpc("g_oauth_take", { p_state: state });
  }
  tokenSave(user: number, access: string, refresh: string, device: string, scope: string | null, expiresIn: number): Promise<unknown> {
    return this.rpc("g_token_save", { p_user: user, p_access: access, p_refresh: refresh, p_device: device, p_scope: scope, p_expires_in: expiresIn });
  }
  tokenGet(): Promise<{ user_id: number; access_token: string; refresh_token: string; device_id: string; scope: string | null; need_refresh: boolean } | null> {
    return this.rpc("g_token_get", {});
  }
  tokenClaim(user: number): Promise<{ refresh_token: string; device_id: string } | null> {
    return this.rpc("g_token_claim", { p_user: user });
  }

  async claimEvent(eventId: string): Promise<boolean> {
    return !!(await this.rpc("g_claim_event", { p_event: eventId }))?.new;
  }
  cleanup(): Promise<unknown> {
    return this.rpc("g_cleanup", {});
  }

  adminGive(id: number, gold: number, gems: number): Promise<{ gold: number; gems: number } | null> {
    return this.rpc("g_admin_give", { p_id: id, p_gold: gold, p_gems: gems });
  }
  adminBan(id: number, banned: boolean): Promise<{ ok: boolean } | null> {
    return this.rpc("g_admin_ban", { p_id: id, p_banned: banned });
  }
  async isAdmin(id: number): Promise<boolean> {
    return !!(await this.rpc("g_is_admin", { p_id: id }))?.admin;
  }
  stats(): Promise<Record<string, number>> {
    return this.rpc("g_stats", {});
  }
}
