# Regimental Warfare Engine (RWE) — Resonance Magic Variant Specification (v1 Optional)

> **Authority:** Canonical specification for the post-MVP **Resonance Magic Starter Variant** (`variantId: "resonance-starter"`, `variantVersion: "1.0.0"`).
> **Baseline:** Additive overlay on [DESIGN.md](DESIGN.md) (`rulesVersion: "1.0.0"`) and [fixtures/red-gorge.v1.json](fixtures/red-gorge.v1.json) (`scenarioVersion: "1.0.0"`). Reconciles `2026-11-30-regimental-resonance-codex.docx` (*Playtest edition 0.1*) against the canonical **7×9 map**, **percentage defense mitigation**, **Zone of Control**, **Field Commander Banner Aura**, and **elimination victory** rules.
> **Config & Oracles:** [fixtures/resonance-variant.v1.json](fixtures/resonance-variant.v1.json).
> Resonance is an optional ruleset.

---

## 1. Scope & Deferred Expansions

### In Scope (Starter Pack v1.0.0)
- **Shared side resource:** `2` single-use Quartz charges per side for the entire match (`attacker: 2`, `defender: 2`).
- **Per-unit Readiness state:** `Neutral`, `Tuned`, `Scattered` on casting regiments (`infantry` and `battery`); `null` on non-casting regiments (`heavy`).
- **Two starter workings:**
  - `Shelter Chord` assigned to all `infantry` regiments (`G1`, `G2`, `S1`, `S2`).
  - `Fracture Note` assigned to all `battery` regiments (`WB`, `SC`).
- **Deterministic Solo AI & 200-seed CI balance gate** for the variant.

### Explicitly Deferred (Post-Starter Playtest)
From `2026-11-30-regimental-resonance-codex.docx` (*Expansion Designs*, p. 6), deferred until players validate the starter pair:
- `Bridge Memory` (imprinting a temporary 1-star ward onto Bridge `D5`).
- `Paladin as a Conductor` (6-pip meter, heal, radius-2 aura stacking precedence).
- `Eden's Daughter` (fixed-landmark Fracture interference encounter).

---

## 2. Scenario Setup & Map Alignment (`red-gorge.v1.json`)

The variant uses the **exact canonical 7×9 odd-r map, terrain table, unit stats, starting positions, and victory priority order** in [DESIGN.md](DESIGN.md) §2–5 and [fixtures/red-gorge.v1.json](fixtures/red-gorge.v1.json) so baseline and Resonance matches are directly comparable on the same seed:

| ID | Side | Role | Start Hex | Start Strength | Assigned Working | Start Readiness | Can Receive Shelter |
|---|---|---|---|---:|---|---|---|
| `WB` | Defender | `battery` | `B3` (Plain) | 10 | `Fracture Note` | `neutral` | Yes |
| `G1` | Defender | `infantry` | `C4` (Woods) | 10 | `Shelter Chord` | `neutral` | Yes |
| `G2` | Defender | `infantry` | `E3` (Plain) | 10 | `Shelter Chord` | `neutral` | Yes |
| `B1` | Attacker | `heavy` | `C7` (Plain) | 10 | *None* | `null` | Yes |
| `FC` | Attacker | `heavy` | `F7` (Plain) | 10 | *None* (`Commander`, `+1` hit aura) | `null` | Yes |
| `SC` | Attacker | `battery` | `D9` (Plain) | 8 | `Fracture Note` | `neutral` | Yes |
| `S1` | Attacker | `infantry` | `D7` (Plain) | 8 | `Shelter Chord` | `neutral` | Yes |
| `S2` | Attacker | `infantry` | `E7` (Plain) | 8 | `Shelter Chord` | `neutral` | Yes |

- **Victory conditions:** All 5 canonical checks from `DESIGN.md` §5 apply in identical priority order: `tower_captured` → `commander_broken` → `defenders_routed` → `attackers_routed` → `hold_signal` (end of Defender Round 5).
- **Movement & ZoC:** Friendly pass-through, enemy blocking, Ridge cost `2` for infantry/battery, and adjacent-enemy ZoC halt apply identically to base `DESIGN.md` §3.

---

## 3. Readiness State Machine (`scatterLossThreshold = 2`)

Only regiments with an assigned working (`infantry`, `battery`) track `readiness ∈ {"neutral", "tuned", "scattered"}`. Heavy regiments (`B1`, `FC`) always have `readiness: null`.

> **Why `scatterLossThreshold = 2`:** Under flat subtraction (Codex p. 4), cover + wards yielded frequent `0`-loss rolls. Under `DESIGN.md`'s percentage mitigation, `P(loss >= 1)` climbs to `96.5%` even on `2*` Woods and `3*` Ridge, making `Tuned` nearly impossible to hold. Raising the disruption threshold to **`2+` Strength loss** matches the Codex's intended flat-subtraction Scatter probabilities to `0.0 pp` across `2*`, `3*`, and `4*` cover (`85.5%` / `63.7%` / `36.3%` for `SC(8)`; `82.8%` / `62.3%` for `WB(10)`; `18.8%` for `WB(5)`).

| Event | Effect on Casting Regiment (`readiness !== null`) |
|---|---|
| **Match start** | `neutral`. Each side starts with `2` Quartz. |
| **Stationary `wait`** (`path.length === 1`, `action: "wait"`) | Sets `tuned` (including from `scattered`) and marks `acted = true`. |
| **Move + `wait`** (`path.length > 1`, `action: "wait"`) | Treated as an ordinary order: `tuned` persists; `scattered` recovers to `neutral`. Marks `acted = true`. |
| **Ordinary `attack` or `capture`** | `tuned` persists unless unit takes `>= 2` retaliation loss (which sets `scattered`). `scattered` recovers to `neutral` unless unit takes `>= 2` retaliation loss (stays `scattered`). Marks `acted = true`. |
| **Cast `shelter` or `fracture`** | Legal only when `tuned` (consumes Tuning) or `neutral` with `sideQuartz >= 1` (consumes `1` Quartz). Resets caster to `neutral` and marks `acted = true`. |
| **Take `>= 2` Strength loss (and survive)** | Sets `scattered` immediately (checked **after** applying any active Ward). Taking `0` or `1` loss preserves current readiness (`tuned` stays `tuned`, `neutral` stays `neutral`). |
| **`end_turn` (Pass)** | Leaving a regiment unactivated preserves its current readiness unchanged (does **not** Tune and does **not** recover from `scattered`). |
| **Making a melee retaliation roll** | Never counts as a recovery order. Taking `>= 2` loss during the exchange still sets `scattered`. |

---

## 4. Starter Workings & Legality Rules

### 4.1 Shelter Chord (`infantry`: `G1`, `G2`, `S1`, `S2`)
- **Timing & Movement:** May be cast stationary (`path.length === 1`) or after any legal move (`path.length > 1`). Consumes the regiment's activation (`acted = true`).
- **Targeting:** Select self (`dist === 0`) or one living friendly regiment at hex distance `1` (`dist === 1`) that currently has **no active Ward** (`target.ward === null`). Overwriting or upgrading an active Ward is illegal.
- **Payment & Potency:**
  - `tuned`: **Must** spend Tuning (cannot opt to spend Quartz instead) → grants a **`2`-star Ward**.
  - `neutral`: Spends `1` friendly Quartz → grants a **`1`-star Ward**.
  - `scattered`: Illegal.
  - Caster resets to `neutral` on commit.
- **Ward Duration & Consumption:**
  - Adds `ward.stars` (`1` or `2`) to the wearer's terrain stars against the **next single incoming attack or melee retaliation** (direct or indirect).
  - Expended immediately on that roll **even if the roll deals `0` loss** (including when a warded unit initiates melee and draws enemy retaliation).
  - Moves with the wearer if it repositions.
  - Survives the caster's later destruction until normal expiry or consumption.
  - If unused, expires automatically at the **start of the casting side's next turn** (before any orders are issued).
- **Tower Capture Interaction:** An Attacking Infantry standing on `D2` that casts `Shelter` keeps its existing `tower.remainingPoints` progress intact, spending its activation without reducing Tower points.

### 4.2 Fracture Note (`battery`: `WB`, `SC`)
- **Timing & Movement:** Stationary only (`path.length === 1`). A battery that moved may only `wait`. Consumes the regiment's activation (`acted = true`).
- **Targeting & Unified Legality Rule:** Select one living enemy regiment at hex distance `2–5` (indirect fire; ignores intervening units/terrain) where **Fracture strictly lowers capped defense mitigation**:
  ```ts
  mitigationPct(fracture) < mitigationPct(ordinary)
  ```
  - Automatically rejects unwarded `0`-star Plains (`0% === 0%` for Infantry/Battery; `20% === 20%` for Heavy).
  - Allows warded enemies on Plains (`15%/30%` or `35%/50%` reduced).
  - Rejects the sole cap-saturated zero-delta edge case: `Quartz Fracture (-1*)` against a `Heavy` (`Armor 2`) standing on `Tower (3*)` with a `Tuned Ward (+2*)` (`95% → 80%`, both clamped to `70%`), while permitting `Tuned Fracture (-2*)` (`95% → 65% < 70%`).
- **Payment & Potency:**
  - `tuned`: **Must** spend Tuning → ignores up to **`2` combined terrain + ward stars** for this attack roll.
  - `neutral`: Spends `1` friendly Quartz → ignores up to **`1` combined terrain + ward star** for this attack roll.
  - `scattered`: Illegal.
  - Caster resets to `neutral` on commit.
- **Resolution:** Resolves as an ordinary indirect attack with `ignoredStars ∈ {1, 2}`:
  - Armor (`defender.armor * 10%`) still applies in full.
  - `FC` Banner Aura (`+1` automatic hit) applies identically to `SC` Fracture if `SC` is adjacent (`dist === 1`) to living `FC`.
  - If the target holds an active Ward, that Ward is still consumed by the Fracture roll.
  - Alters neither tile terrain nor Tower capture points.

---

## 5. Integer Combat Math & Exact Forecasts

### 5.1 Deterministic Combat Resolution (Zero Floating-Point Drift)
All steps from `DESIGN.md` §4 remain identical, with Step 5 extended by `wardStars` and `ignoredStars`:

```ts
const wardStars = defender.ward?.stars ?? 0;
const effectiveStars = Math.max(0, terrain.defenseStars + wardStars - ignoredStars);
const mitigationPct = Math.min(70, defender.armor * 10 + effectiveStars * 15);
const rawLoss = Math.floor((totalHits * matchupTwice * (100 - mitigationPct)) / 200);
const loss = Math.max(0, Math.min(defender.strength, rawLoss));
```

Post-strike sequence for a single strike (and again on retaliation if direct, surviving, and `defender.canRetaliate`):
1. Consume `defender.ward` (set to `null`) if present, even if `loss === 0`.
2. Subtract `loss` from `defender.strength`. If `strength === 0`, remove unit and reset Tower capture if it was `tower.capturerUnitId`.
3. If `defender.strength > 0` and `defender.readiness !== null` and `loss >= 2`, set `defender.readiness = "scattered"`.
4. After the complete exchange resolves, update an attacking `scattered` unit's readiness to `neutral` if its own retaliation loss was `< 2` (and it survived), then evaluate `DESIGN.md` §5 victory conditions.

### 5.2 Exact Closed-Form Forecast Contract (Zero PRNG Consumption)
Forecasts enumerate `h = 0..S` (`P(h) = C(S, h) / 2^S`) without touching `GameState.rngState`:
- Base fields from `DESIGN.md` §4: `expectedLoss`, `minLoss`, `maxLoss`, `chanceToDamage` (`P(loss > 0)`), `killChance` (`P(loss >= defender.strength)`), conditional retaliation `expectedLoss`.
- Variant fields:
  - `effectiveStars` and `mitigationPct`.
  - `scatterChance`: `P(2 <= loss < defender.strength)` when `defender.readiness !== null`, else `null`.
  - `resourceSpent`: `"tuning" | "quartz" | null`.
  - `defenderWardConsumed`: `boolean`, and `attackerWardBurnedOnRetaliation`: `boolean` (true whenever a warded direct attacker targets a retaliating defender with `P(defender survives) > 0`).
  - `ordinaryComparison`: for `fracture` previews, compute and return the paired ordinary `attack` forecast side-by-side (`deltaExpectedLoss`, `deltaKillChance`, `deltaScatterChance`).
- **Drop `Chance of zero` (`P(0)`):** Always label `P(loss > 0)` as **`Chance to wound`** per `DESIGN.md` §4.

### 5.3 Verified 5-Die Preview Oracle (`S = 5` Battery vs. `S = 8` Infantry on `D2` Tower `3*`, `×1`, Armor `0`)

| Order & Target State | Eff. Stars | Mit. % | EV | Min–Max | Chance to Wound `P(>0)` | Kill % | Scatter % `P(2 ≤ loss < 8)` |
|---|---:|---:|---:|---|---:|---:|---:|
| Ordinary Attack (unwarded) | `3*` | `45%` | `1.00` | `0–2` | `81%` (`81.25%`) | `0%` | `19%` (`18.75%`) |
| Ordinary Attack (vs Quartz Ward `+1*`) | `4*` | `60%` | `0.53` | `0–2` | `50%` (`50.00%`) | `0%` | `3%` (`3.13%`) |
| Ordinary Attack (vs Tuned Ward `+2*`) | `5*` | `70%` *(cap)* | `0.19` | `0–1` | `19%` (`18.75%`) | `0%` | `0%` (`0.00%`) |
| Quartz Fracture (`-1*`, unwarded) | `2*` | `30%` | `1.34` | `0–3` | `81%` (`81.25%`) | `0%` | `50%` (`50.00%`) |
| Tuned Fracture (`-2*`, unwarded) | `1*` | `15%` | `1.53` | `0–4` | `81%` (`81.25%`) | `0%` | `50%` (`50.00%`) |
| Tuned Fracture (`-2*`, vs Quartz Ward `+1*`) | `2*` | `30%` | `1.34` | `0–3` | `81%` (`81.25%`) | `0%` | `50%` (`50.00%`) |

---

## 6. Rewritten 7×9 Worked Examples

### 6.1 Example 1 — `WB` Turn-1 Three-Way Dilemma (`B3` Plain)
In the canonical 7×9 opening (`fixtures/red-gorge.v1.json`):
- `WB` starts at `B3` (Plain `0*`), adjacent to Ridge `B2` (cost `2`, `3*`), distance `4` from `B1@C7`, distance `3` from `C6`/`D5`, and distance `6` (out of range) from `FC@F7`.
- On Attacker Turn 1, `G1@C4` ZoC halts an advancing `S1` on Bridge `D5`. Suppose `B1` advances `C7 → C6` (Plain, distance `3` from `WB`) or stays at `C7` (distance `4`), and `SC` advances `D9 → D8 → D7` (distance `4` from `B3`, `5` from `B2`).
- On Defender Turn 1, `WB` faces a genuine three-way choice:
  1. **Fire now (Ordinary Attack):** `B1` on unwarded Plain (`0*`, Armor `2` = `20%`) is not a legal Fracture target. Rolling `5` hits deals `floor(5 × 3 × 80 / 200) = 6` loss (`B1` drops `10 → 4`). If `S2` Quartz-warded `B1` (`1*` → `35%`), ordinary `5` hits deal `4` loss, while `WB` Quartz Fracture (`-1*` → `20%`) restores `6` loss.
  2. **Climb Ridge `B2` (Move + Wait):** Costs `2` MP, gains `3*` (`45%` mitigation) against `SC@D7` (`EV 1.75`, `63.7%` Scatter at `>=2`), and puts `WB` at distance `2` from `D2`—but moving does **not** Tune `WB` (remains `neutral`, able to Quartz Fracture on R2).
  3. **Stationary Wait on `B3` (Tune):** Sets `WB` to `tuned` for R2, but leaves it on `0*` Plain where `SC@D7` fires first on Attacker Turn 2 (`EV 4.00`, `96.5%` Scatter). Safe only if `SC` stayed at `D9` (`dist 6` from `B3`) to bombard `G1@C4`.

### 6.2 Example 2 — Tower Clock Teaching Line (Unscreened `G1`/`G2` Removed)
To isolate the Tower capture clock (an unscreened test setup with `G1` and `G2` cleared from the approach):
- **Attacker R1:** `S1` moves `D7 → D6 → D5 → D4` (cost `3`, `wait`). `S2` moves `E7 → D6 → D5` (cost `2`, `wait`). Other Attackers pass.
- **Defender R1:** `WB` stays at `B3` (distance `3` from `D2`). Compare `WB` firing R1 (stays `neutral`) vs. Stationary Wait on `B3` (sets `tuned`).
- **Attacker R2:** `S1` moves `D4 → D3 → D2` (cost `2`) and executes `capture` at `S = 8` (`tower.remainingPoints: 20 → 12`).
- **Defender R2 (`WB@B3` rolls `6` hits against unwarded `S1@D2`, `3*` Tower, all other units pass R3–R5):**

| `WB` Order on Round 2 | Eff. Stars / Mit. | Loss to `S1` | `S1` Rem. | Tower After Atk R3 / R4 / R5 | Result |
|---|---:|---:|---:|---|---|
| Ordinary Attack | `3*` / `45%` | `3` | `5` *(Scattered)* | `7 / 2 / 0` | Attackers win R5 |
| Quartz Fracture (`-1*`) | `2*` / `30%` | `4` | `4` *(Scattered)* | `8 / 4 / 0` | Attackers win R5 |
| Tuned Fracture (`-2*`) | `1*` / `15%` | `5` | `3` *(Scattered)* | `9 / 6 / 3` | **Defenders win end of R5** |

- **Goblin Counterplay (`S2` Quartz Shelter on Attacker R2):** After `S1` captures `D2`, `S2` moves `D5 → D4 → D3` (cost `2`, adjacent to `D2`) and spends `1` Attacker Quartz (`2 → 1`) to cast `Shelter Chord` (`+1*` ward) on `S1`. Against `WB`'s 6-hit **Tuned Fracture**:
  - `effectiveStars = max(0, 3 + 1 - 2) = 2*` (`30%` mitigation).
  - `loss = floor(6 × 2 × 70 / 200) = 4`.
  - `S1` drops to `S = 4`, becomes `scattered` (`4 >= 2`), loses its Ward, and still captures `8 → 4 → 0` on Rounds 3–5 for an Attacker R5 win.
- **Tuned Ward vs. Tuned Fracture Symmetry:** If `S2` were `tuned` (`+2*` ward), `3 + 2 - 2 = 3*` (`45%`), restoring exact unwarded Ordinary Attack damage (`3` loss).

---

## 7. Data Model & Replay Serialization (JSON Contract)

Additive extensions to `DESIGN.md` §6 (`GameState`, `Command`, `SaveFile`). When `variantId` is omitted or `null`, the engine executes pure base `rulesVersion: "1.0.0"` with zero behavioral change.

```json
{
  "GameStateExtension": {
    "variantId": "resonance-starter",
    "variantVersion": "1.0.0",
    "quartz": {
      "attacker": 2,
      "defender": 2
    },
    "unitExtensions": {
      "readiness": "neutral | tuned | scattered | null",
      "ward": {
        "stars": 1,
        "expiresOnSide": "attacker | defender"
      }
    }
  },
  "CommandExtension": {
    "oneOf": [
      {
        "type": "unit_action",
        "unitId": "S2",
        "path": ["D5", "D4", "D3"],
        "action": "shelter",
        "targetUnitId": "S1"
      },
      {
        "type": "unit_action",
        "unitId": "WB",
        "path": ["B3"],
        "action": "fracture",
        "targetUnitId": "S1"
      }
    ]
  },
  "SaveFileExtension": {
    "schemaVersion": "1.0.0",
    "scenarioId": "red-gorge-redoubt",
    "scenarioVersion": "1.0.0",
    "rulesVersion": "1.0.0",
    "variantId": "resonance-starter",
    "variantVersion": "1.0.0",
    "seed": 1337,
    "mode": "solo_defender",
    "commands": []
  }
}
```

- **Replay Strictness:** `replayCommands` MUST reject mismatched `variantId` or `variantVersion` with a clear error without mutating state.
- **Stationary Wait Detection:** Determined purely from `command.path.length === 1 && command.action === "wait"` (no external UI state required).
- **Turn-Start Ward Expiry:** When `end_turn` switches `activeSide` to `nextSide`, clear `unit.ward = null` for every living unit whose `ward.expiresOnSide === nextSide` before emitting the turn-start event.

---

## 8. Deterministic Solo AI Policy & 200-Seed Balance Gate

All three baseline policies (`attacker_standard`, `attacker_hide_fc`, `defender_standard`) extend `DESIGN.md` §7 with deterministic Resonance decisions (same lexicographic tie-breaks: `hex` ascending, `unitId` ascending, action priority `capture > attack > fracture > shelter > wait`):

### 8.1 Battery AI (`WB`, `SC`)
1. Evaluate legal stationary `attack` and `fracture` targets (`dist 2–5`).
2. Prefer `fracture` over ordinary `attack` on the same target when:
   - Battery is `tuned` (zero Quartz cost and strictly higher EV), **OR**
   - Battery is `neutral` (`quartz >= 1`) and either `EV_fracture - EV_attack >= 0.70`, or `fracture` increases `killChance` by `>= 0.15`, or target is a priority breakpoint (`S1`/`S2` capturing `D2`, `FC`, or `WB` on Ridge `B2`).
3. Prefer stationary `wait` (to gain `tuned`) over a low-value shot when no target reaches the base fire threshold (or `WB` is already on Ridge `B2` with no immediate high-priority target).

### 8.2 Infantry AI (`S1`, `S2`, `G1`, `G2`)
1. **Attackers (`S1`, `S2`):** Never cast `shelter` when already on `D2` or able to reach `D2` and `capture`. Otherwise, if an unwarded ally is capturing `D2` (highest priority) or `FC` is exposed inside `WB` range `2–5` (second priority), cast `shelter` (`tuned` first; else `quartz` if target is threatened next turn) whenever no melee strike scores `>= 5.5` and advancing cannot reach `D2` this turn.
2. **Defenders (`G1`, `G2`):** If no melee strike clears the Defender attack threshold and an unwarded ally (`G1` holding `C4` Woods, a Guard holding `D2`, or `WB` inside `SC` range) is threatened next turn, cast `shelter` (`tuned` first, else `quartz`), avoiding casting on a unit that plans to immediately initiate melee this turn and burn its own Ward.

### 8.3 Automated 200-Seed Balance Gate (`seeds 1..200`)
CI runs 200 seeded AI-vs-AI matches with `resonance-starter` enabled and asserts:
- `attacker_standard` vs `defender_standard`: Attacker win rate within **`35%–58%`**.
- `attacker_hide_fc` vs `defender_standard`: Attacker win rate drops by **`>= 15` percentage points** vs `attacker_standard`.
- `0` Turn-1 Tower captures and `0` Turn-1 `WB` hits across all 200 seeds.
- Variant engagement: `Shelter Chord` is cast in **`>= 25%`** of matches and `Fracture Note` is cast in **`>= 25%`** of matches.
- `0` illegal commands emitted and `0` RNG drift across forecast previews.

### 8.4 Ordered Data-Driven Tuning Levers (Only If Balance Gate Fails)
Change one lever at a time in `fixtures/resonance-variant.v1.json` and re-run 200 seeds:
1. Cap `Fracture Note` penetration at `1` star (Codex p. 7 fallback) or lower `SC` starting Quartz access.
2. Adjust `startingQuartz` asymmetrically (e.g., `defender: 3, attacker: 2`).
3. Restrict `Shelter Chord` target eligibility to `infantry` + `battery` (excluding `heavy` / `FC`) if `commander_broken` drops too low.

---

## 9. Frontend HUD & Verification Checklist

### 9.1 Required DOM & UI Contracts
- **Unit Token Attributes:** Add `data-readiness="neutral|tuned|scattered|none"` and `data-ward-stars="0|1|2"` alongside `DESIGN.md` §8's `data-unit`, `data-strength`, `data-acted`. Render distinct shapes + text labels for `Neutral` / `Tuned` / `Scattered` (legible in grayscale) and place the Ward badge beside Strength.
- **HUD Markers:** Add `data-testid="quartz-attacker"` and `data-testid="quartz-defender"` beside the round/turn indicator.
- **Action Distinction:** Visually distinguish explicit **`Wait (Tune)`** (stationary unit) from **`Move + Wait`** (ordinary order) and **`End Turn (Pass)`** (preserves readiness).
- **Forecast Panel:** Display `EV`, `min–max`, `Chance to wound (%)`, `Kill %`, `Scatter %` (for casters), conditional retaliation `EV`, `effectiveStars` / `mitigationPct`, resource & Ward consumption preview, side-by-side Ordinary Attack vs. Fracture comparison, and an explicit **Ward-consumed warning** whenever initiating melee will burn the attacker's own active Ward on enemy retaliation.
- **Disabled Order Reasons:** Always show one concise reason (`"Moved this turn"`, `"Needs quartz or tuning"`, `"Scattered — cannot cast"`, `"Target already warded"`, `"Target at 70% mitigation cap"`, `"No stars to fracture"`).

### 9.2 Automated Verification Checklist (v1 Engine + E2E)
- [ ] **Preview zero-side-effect:** Inspect Shelter → Cancel → preview Fracture twice → commit normal Attack from the same seed yields byte-identical dice and `rngState` as direct Attack.
- [ ] **Illegal order rejections:** Verify every entry in `fixtures/resonance-variant.v1.json` → `legalityRejections` leaves `GameState` and `rngState` untouched.
- [ ] **Ward + retaliation + threshold (`2+`):** Warded `G1` attacks `B1`; `B1` retaliation expends `G1`'s Ward on `0`, `1`, and `2` loss; `G1` stays un-Scattered on `0–1` loss and becomes `Scattered` on `2+` loss.
- [ ] **Save & restore (7×9 Example 2):** Save immediately after `S2` moves `D5 → D3` and casts Quartz Shelter on `S1@D2`; reload; resolve `WB@B3` 6-hit Tuned Fracture; assert `4` loss, `S1` at `S=4` & `Scattered`, `ward = null`, `quartz.attacker = 1`, `tower.remainingPoints = 12`, and identical downstream replay.
- [ ] **Baseline isolation:** With variant off, all `fixtures/red-gorge.v1.json` base oracles (`5/0`, `12/4/0`, `5`-die `1.00 EV / 81.25%`) pass unchanged.
- [ ] **Human Playtest Gate (3 players, same opening seed, Base vs. Resonance):** Retain variant if `>= 2/3` players explain both the Tower deadline and at least one Tuning/Quartz tradeoff without prompting.
