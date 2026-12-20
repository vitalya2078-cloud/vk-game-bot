# Equipment levels and automatic combat — implementation plan

Target branch: `feature/equipment-levels-auto-battle`
Base: `main` at `29c3ccfa1443724caf5f433970d1eac2c4a68428`

## Confirmed product decisions

- Equipment displays both its item level (`ilvl`) and the minimum character level required to equip it.
- Automatic combat supports both modes:
  1. finish the currently active battle;
  2. sequential farming battles in the selected location, with explicit stop conditions.
- Potion use is automatic at a player-configurable HP threshold.

## Existing engine contracts to preserve

- `Item.ilvl` already exists. Do not introduce a second item-level field.
- `battleTurn(p, action, rng, bonus)` is the authoritative combat resolver. Automatic combat must call it rather than duplicate damage, cooldown, status, reward, death, or loot rules.
- `startBattle(p, locId, rng, boss)` is the authoritative encounter starter and charges energy.
- `potionLimit(battle)` enforces per-encounter potion caps. The automatic controller must respect it and the existing inventory.
- `Bot.mutate` is the persistence boundary. A complete automatic-combat batch should mutate/save through the same optimistic-locking path as a manual action; do not save a partially simulated turn sequence.

## Equipment level display

1. Keep `Item.ilvl` as the item's level.
2. Add/derive a required character level for equipping. First inspect item generation, legacy item normalization, equip validation, and all item renderers. Prefer a deterministic derivation from the existing item level/tier if no explicit requirement is already present; do not silently change existing item stats or drop tables.
3. Current implementation derives the required level as `max(1, floor(ilvl))` and enforces it in `equip`; auto-equip filters out items above the hero's level. This keeps the two displayed values explicit while avoiding a second DB field.
4. Display both values in compact item lines, detailed cards, shop stock, rewards, and comparison screens. Legacy items must remain readable and equippable according to a documented fallback.
5. Add tests for boundary levels, legacy items, and auto-equip filtering.

## Automatic combat controller

Implemented as a bounded engine controller around the existing engine with explicit options:
- mode: `current` or `farm`;
- potionThresholdPct: integer in a validated safe range (proposed 10–90);
- maximum turns per invocation;
- maximum encounters per farm batch.

Current action priority per turn:
1. drink a potion only when HP is at/below the configured threshold, a potion exists, and the encounter potion cap has not been reached;
2. use the class skill when ready;
3. use an existing combat consumable only under a deterministic policy and only if owned (initial implementation may leave consumables unused to avoid resource waste);
4. otherwise use the normal attack.

For each turn, call `battleTurn` and collect its existing result lines. Stop immediately on `win`, `lose`, `fled`, missing battle, or the turn cap. Never continue a completed encounter.

### Farm mode

- Current implementation starts only ordinary encounters in the user-selected unlocked location; never auto-challenge a land boss or enter the Trial unless a separate explicit product decision is made.
- Before each encounter, verify energy, HP readiness, and that no gathering or other incompatible activity is active.
- Stop on insufficient energy, low HP, no viable healing resources when configured threshold is reached, encounter/turn cap, or any engine terminal result.
- Use a bounded batch. Do not create an unbounded loop, per-turn cron, or simulated VK clicks.
- Save once per batch through the existing mutation transaction. If a batch cannot fit the Edge Function execution budget, split it into resumable, idempotent jobs with a persisted job ID and progress checkpoint before enabling farm mode.

## Settings and VK UI

- Persist the potion threshold in player data with backward-compatible defaults.
- Add a settings control to choose the threshold; validate on input and show the selected percentage.
- Add two explicit buttons for current battle and farm mode. Farm mode must show its selected location and batch cap before starting.
- Return a compact summary: encounters, wins/losses, potions consumed, remaining HP/energy, and a short combat log. Keep full reward handling in `battleTurn`.

## Tests added / remaining verification

- Added tests: current-battle victory, bounded farm count/energy, potion threshold consumption, and equip-level boundary.
- Still verify: defeat, already-ended battle, turn cap, potion cap, class cooldown paths, locked location, boss exclusion, optimistic-lock conflict, and VK callback replay.
- potion threshold: just above, exactly at, and below threshold; no potions; potion cap reached;
- skill cooldown and class skill path;
- farm: energy exhaustion, low HP, locked location, boss exclusion, encounter cap;
- optimistic-lock conflict / duplicate callback protection;
- item-level display and equip requirement boundaries;
- legacy item compatibility and auto-equip behavior.

## Safety and compatibility constraints

- No changes to existing combat balance, loot odds, XP/gold formulas, death penalties, or potion healing.
- Do not change the official/current branch.
- Do not deploy the Edge Function as part of this feature branch.
- Keep the implementation behind explicit user-triggered VK actions; never run unattended infinite farming.
