> Автобой с тех пор собран заново, как он работает сейчас: `supabase/functions/eltar/auto.ts` и README.
> Ниже исходный план; раздел про автобой удалён как устаревший.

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
