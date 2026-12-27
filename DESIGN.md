# Regimental Warfare Engine (RWE) — Canonical Design & Rules Specification

> **Authority:** Single Source of Truth for game rules, combat math, data models, Red Gorge Redoubt fixture, AI heuristics, and UI contracts.
> This document describes the original Red Gorge rules. The fixtures and tests cover the playable version.
> **Fixture:** `fixtures/red-gorge.v1.json` (`rulesVersion: "1.0.0"`, `scenarioVersion: "1.0.0"`).

---

## 1. Vertical Slice Goal (MVP)

Build **The Red Gorge Redoubt** as a 5-round, deterministic desktop-browser skirmish (10–15 minutes) with:
- Pure TypeScript rules engine (`src/engine/`) with zero DOM/rendering dependencies.
- Local 2-player play and a deterministic scripted solo opponent.
- React + SVG tactical board and HUD (no Phaser/WebGL for MVP).
- Exact closed-form combat forecasts, combat log, replay verification, and versioned mid-match save/load.

Core tactical loop: a regiment's **Strength (1–10)** is both its attack dice pool and (for infantry) its capture rate. Wounding an 8-Strength goblin before it reaches the Tower changes capture from 3 turns to 4—buying a decisive round.

---

## 2. Hex Grid & Scenario Layout (`red-gorge.v1.json`)

- **Topology:** Pointy-top hex grid, **odd-r** offset coordinates.
  - Columns `A`–`G` (`c = 0..6`), Rows `1`–`9` (`r = 0..8`) = **63 hexes**.
  - Even 1-indexed rows (`2, 4, 6, 8`, i.e., `r = 1, 3, 5, 7`) shift half a hex **right**.
  - Cube conversion for exact hex distance:
    - `x = c - Math.floor((r - (r & 1)) / 2)`
    - `z = r`
    - `y = -x - z`
    - `dist(a, b) = Math.max(|x1 - x2|, |y1 - y2|, |z1 - z2|)`
  - Neighbor deltas:
    - Unshifted rows (`1, 3, 5, 7, 9`; `r % 2 === 0`): `[(-1,-1), (-1,0), (0,-1), (0,1), (1,-1), (1,0)]`
    - Shifted rows (`2, 4, 6, 8`; `r % 2 === 1`): `[(-1,0), (-1,1), (0,-1), (0,1), (1,0), (1,1)]`
- **Scale & Visibility:** 1 hex ≈ 50 ft. Full visibility in MVP (Fog of War enters in v1).
- **Geography:**
  - **North Bank (Rows 1–4):** Signal Tower at `D2` (3 stars), Ridges at `B2` and `F2` (3 stars), Woods flanking the crossing at `B4, C4, E4, F4` (2 stars).
  - **River Gorge (Row 5):** Impassable River across `A5, B5, C5, E5, F5, G5`; single Stone Bridge at `D5` (0 stars).
  - **South Bank (Rows 6–9):** Woods at `B6, E6, F6`; open staging ground in Rows 6–9.

### Starting Forces (8 Regiments: 30 Defender Strength vs. 44 Attacker Strength)

| ID | Side | Unit | Role | Hex | Start Strength | Special |
|---|---|---|---|---|---:|---|
| `WB` | Defender | Wand Battery | `battery` | `B3` | 10 | Adjacent to Ridge `B2` (cost 2) |
| `G1` | Defender | Town Guard (West) | `infantry` | `C4` | 10 | In Woods; ZoC screens Bridge `D5` |
| `G2` | Defender | Town Guard (East) | `infantry` | `E3` | 10 | Guards `D2` Tower & East Woods `E4` |
| `B1` | Attacker | Boar Riders | `heavy` | `C7` | 10 | Vanguard heavy cavalry |
| `FC` | Attacker | Field Commander's Boar Riders | `heavy` | `F7` | 10 | **Commander**: Banner Aura (`+1` hit to adjacent allies); death = immediate Defender win |
| `SC` | Attacker | Siege Catapult | `battery` | `D9` | 8 | Distance 6 from `WB`/`G2`, 5 from `G1` |
| `S1` | Attacker | Goblin Skirmishers (Center) | `infantry` | `D7` | 8 | Primary capturer |
| `S2` | Attacker | Goblin Skirmishers (East) | `infantry` | `E7` | 8 | Flank capturer |

### Verified Opening Invariants
- **No Turn-1 Tower capture:** Unscreened `S1` moves `D7 → D6 → D5 → D4` on Round 1, reaches `D2` on Round 2, and captures on Rounds 2, 3, 4 (`20 → 12 → 4 → 0`). With `G1` holding `C4`, Zone of Control halts `S1` on `D5` on Round 1.
- **No Turn-1 Wand Battery deletion:** `SC (D9)` is distance 6 from `WB (B3)` and 7 from `D2`. `B1 (C7)` cannot melee `WB (B3)` on Turn 1.
- **Opening Battery Dilemmas:**
  - `SC` on Attacker Turn 1 chooses between chipping fortified `G1 (C4)` (`EV 2.33`, distance 5) or advancing north so `WB` and `D2` enter range on Round 2.
  - `WB` on Defender Turn 1 chooses between firing immediately at advancing `B1`/`S1`/`S2` (distances 3–5) or climbing Ridge `B2` (cost 2, 3 Defense Stars) for Round 2+ durability against `SC`.

---

## 3. Turn Structure, Movement & Zone of Control

### Turn Order
1. **Attackers act first** each round. One round = Attacker Turn → Defender Turn.
2. Within a side's turn, activate friendly regiments in **any order**, at most once per turn.
3. An activation consists of: optional move along a legal path → one action (`attack`, `capture`, or `wait`).
4. Staying on the starting hex has move cost `0`.
5. **Battery restriction:** A `battery` that changes hexes may only `wait`. A `battery` that stays put may `attack` or `wait`.
6. Committing an action sets `acted = true` (exhausted) for the remainder of the side turn.
7. `end_turn` forfeits any unused activations (allowed even if a side has 0 legal unit orders left).

### Unit Role Stats

| Role | Move | Range | Armor | Capture | Indirect | Retaliates |
|---|---:|---|---:|---|---|---|
| `infantry` | 3 | 1 | 0 | Yes | No | Yes |
| `heavy` | 5 | 1 | 2 | No | No | Yes |
| `battery` | 2 | 2–5 | 0 | No | Yes | No |

### Terrain Costs & Defense Stars

| Terrain | Defense Stars | Infantry Cost | Heavy Cost | Battery Cost |
|---|---:|---:|---:|---:|
| `plain` | 0 | 1 | 1 | 1 |
| `bridge` | 0 | 1 | 1 | 1 |
| `tower` | 3 | 1 | 1 | 1 |
| `woods` | 2 | 2 | 3 | 2 |
| `ridge` | 3 | 2 | Impassable | 2 |
| `river` | 0 | Impassable | Impassable | Impassable |

### Movement & Zone of Control (ZoC) Rules
- **Path costs:** Sum the entry cost of every entered hex; total cost must be `≤ role.move`.
- **Friendly pass-through:** A regiment **may pass through** hexes occupied by friendly regiments, but **cannot stop** on any occupied hex (except staying on its own starting hex).
- **Enemy blocking:** Hexes occupied by enemy regiments block both passage and stopping.
- **Zone of Control (ZoC):** Entering any hex adjacent (`dist === 1`) to an enemy regiment **immediately ends movement** for that activation (the regiment cannot continue moving out of that hex in the same move).
  - Starting a turn adjacent to an enemy does **not** lock a unit in place: it may leave into any legal adjacent hex, though entering *another* hex adjacent to an enemy ends its movement there.
- **UI Move Preview / Cancel:** In the UI, selecting a destination previews the move and legal targets/actions **without committing** or advancing RNG. Clicking Cancel returns the regiment to its origin; only committing `attack`, `capture`, or `wait` dispatches a command to the engine.

---

## 4. Combat Resolution & Exact Forecast Math

### Step-by-Step Resolution (Exact Integer Math)
1. **Legality:** Target must be an enemy within `[minRange, maxRange]` hex distance. Indirect attacks (`battery`) ignore intervening units and terrain; direct attacks require `dist === 1`.
2. **Dice Roll:** Attacker rolls `S` fair d6 dice from the seeded PRNG (`S` = attacker's current Strength). Each roll `4, 5, or 6` = `1` hit.
3. **Banner Aura (Field Commander):** If the attacking regiment is an **Attacker** other than `FC` itself and is adjacent (`dist === 1`) to living `FC`, add `+1` bonus hit (`totalHits = rolledHits + 1`). Applies during both attacks and melee retaliations.
4. **Matchup Factor (`matchupTwice`):**
   - `heavy` → `infantry`: `3` (`×1.5`)
   - `battery` → `heavy`: `3` (`×1.5`)
   - `infantry` → `heavy`: `1` (`×0.5`)
   - All other legal pairings in MVP: `2` (`×1.0`)
5. **Percentage Defense Mitigation:**
   - `mitigationPct = Math.min(70, defender.armor * 10 + terrain.defenseStars * 15)`
   - Examples: Plain unarmored = `0%`; Heavy on Plain = `20%`; Infantry in Woods = `30%`; Infantry on Tower/Ridge = `45%`; Heavy in Woods = `50%`.
6. **Damage Calculation (Zero Floating-Point Drift):**
   ```ts
   const rawLoss = Math.floor((totalHits * matchupTwice * (100 - mitigationPct)) / 200);
   const loss = Math.max(0, Math.min(defender.strength, rawLoss));
   ```
7. **Apply Loss:** `defender.strength -= loss`. If `defender.strength === 0`, remove the regiment, free its hex, and reset Tower capture progress if it was the capturer.
8. **Sequential Retaliation:** If the attack was **direct** (`!attacker.isIndirect`, `dist === 1`), and the defender **survived** (`defender.strength > 0`), and `defender.canRetaliate` (`!defender.isIndirect`), the defender immediately strikes back once using its **remaining** Strength (even if `acted === true`). Retaliation spends no activation, checks Banner Aura if defender is an Attacker adjacent to `FC`, and ends the exchange.
9. **Post-Exchange Checks:** After the complete exchange finishes, evaluate victory conditions (§5).

### Exact Closed-Form Combat Forecast (Zero RNG Consumption)
Forecasts MUST compute the exact binomial distribution over `h = 0..S` (`P(h) = C(S, h) / 2^S`) without touching the game PRNG:
- **`expectedLoss`** (`EV`) for attacker strike and (if direct & retaliatable) conditional expected retaliation loss (`E[retal]` weighted over surviving defender states `S' > 0`).
- **`minLoss` / `maxLoss`** range for attacker strike.
- **`chanceToDamage`** (`P(loss > 0)`), displayed as rounded integer percentage (e.g., `81%`). *Note: Always label as "Chance to wound" / `P(>0)`—never mix with `P(0)`.*
- **`killChance`** (`P(loss >= defender.strength)`).

### Verified Fixed-Dice & Forecast Test Oracles
1. **Boars (`heavy`, `S=10`) roll 5 hits (no aura) vs. Skirmishers (`infantry`, `S=8`, Woods `30%`):**
   - `floor(5 * 3 * 70 / 200) = 5` loss → Skirmishers drop to `S=3`.
   - Retaliation: 3 dice, rolls 2 hits vs. Boars on Plain (`Armor 2 = 20%`): `floor(2 * 1 * 80 / 200) = 0` loss. Log shows `5` / `0`.
   - If Skirmishers roll 3 hits instead: `floor(3 * 1 * 80 / 200) = 1` loss.
2. **Boars (`heavy`, `S=10`) adjacent to `FC` (`+1` Banner Aura) roll 5 hits vs. Skirmishers in Woods:**
   - `totalHits = 6` → `floor(6 * 3 * 70 / 200) = 6` loss.
3. **Wand Battery (`battery`) rolls 5 hits vs. Boars (`heavy`):**
   - On Plain (`20%`): `floor(5 * 3 * 80 / 200) = 6` loss.
   - In Woods (`50%`): `floor(5 * 3 * 50 / 200) = 3` loss.
4. **Exact Forecast — Neutral 5-Strength Infantry vs. 8-Strength Infantry on Tower (`45%`):**
   - Outcomes for `h = 0..5`: `[0, 0, 1, 1, 2, 2]`.
   - `expectedLoss = 1.00`, `min = 0`, `max = 2`, `chanceToDamage = 26/32 = 81.25%` (`81%`), `killChance = 0%`.

---

## 5. Capture & Victory Conditions

### Tower Capture (`D2`)
- Only an **Attacking Infantry** regiment (`S1`, `S2`) ending its movement on `D2` may execute `capture`.
- `capture` subtracts the regiment's current Strength from `towerCapturePoints` (starts at `20`, clamped at `0`).
- **Persistence:** Progress persists while that same regiment stays on `D2`, even if wounded or choosing `attack`/`wait` on a later turn.
- **Reset:** Leaving `D2` or being destroyed (`strength === 0`) immediately resets `towerCapturePoints` to `20` and clears `capturerId`.
- The Tower takes no combat damage.

### Victory Priority Order
Checked immediately after every resolved command (after full combat exchange or capture):
1. **`tower_captured` (Attacker Win):** `towerCapturePoints === 0`.
2. **`commander_broken` (Defender Win):** `FC` is removed (`strength === 0`), including via retaliation.
3. **`defenders_routed` (Attacker Win):** Zero living Defender regiments remain.
4. **`attackers_routed` (Defender Win):** Zero living Attacker regiments remain.

Checked on `end_turn` when Defender completes Round 5 (and no victory already triggered):
5. **`hold_signal` (Defender Win):** Round 5 ends without Attacker victory.

### Reference Capture & End-State Checks
- Unscreened `S1 (S=8)` captures on Rounds 2, 3, 4 → `towerCapturePoints`: `12`, `4`, `0` → Attacker wins Round 4.
- `S1 (S=8)` reduces Tower to `12`, takes `3` damage (`S=5`), stays on `D2` → next captures leave `7`, `2`, `0`. Leaving `D2` resets to `20`.
- Round 5 with `4` CP left: `S1 (S=4)` captures on Attacker Turn 5 → Attacker wins before Defender Turn 5. If Attackers pass instead, Defender ending Turn 5 triggers `hold_signal`.
- All 3 Defenders destroyed while `S1`/`S2` are dead → `defenders_routed` triggers immediate Attacker win (no dead rounds).

---

## 6. Deterministic Engine & Data Models

### PRNG & Determinism Contract
- Use a pure, serializable 32-bit PRNG (`mulberry32` or `xoshiro128**`) stored inside `GameState.rngState`.
- Given `(scenarioVersion, rulesVersion, seed, commands[])`, replaying `commands` from initial state MUST yield byte-identical final `GameState` and `GameEvent[]`.
- Rejected/illegal commands MUST return `{ ok: false, error }` without mutating `GameState` or `rngState`.

### Core Data Models (JSON / TypeScript Contract)

```json
{
  "GameState": {
    "schemaVersion": "1.0.0",
    "scenarioId": "red-gorge-redoubt",
    "scenarioVersion": "1.0.0",
    "rulesVersion": "1.0.0",
    "seed": 1337,
    "rngState": 1337,
    "round": 1,
    "activeSide": "attacker",
    "tower": {
      "hex": "D2",
      "remainingPoints": 20,
      "maxPoints": 20,
      "capturerUnitId": null
    },
    "units": [
      {
        "id": "WB",
        "name": "Wand Battery",
        "side": "defender",
        "role": "battery",
        "hex": "B3",
        "strength": 10,
        "maxStrength": 10,
        "isCommander": false,
        "acted": false
      }
    ],
    "outcome": null,
    "commandCount": 0
  },
  "Command": {
    "oneOf": [
      {
        "type": "unit_action",
        "unitId": "S1",
        "path": ["D7", "D6", "D5"],
        "action": "wait"
      },
      {
        "type": "unit_action",
        "unitId": "S1",
        "path": ["D4", "D3", "D2"],
        "action": "capture"
      },
      {
        "type": "unit_action",
        "unitId": "WB",
        "path": ["B3"],
        "action": "attack",
        "targetUnitId": "B1"
      },
      {
        "type": "end_turn"
      }
    ]
  },
  "SaveFile": {
    "schemaVersion": "1.0.0",
    "scenarioId": "red-gorge-redoubt",
    "scenarioVersion": "1.0.0",
    "rulesVersion": "1.0.0",
    "seed": 1337,
    "mode": "solo_defender",
    "commands": []
  }
}
```

> **Replay-First Saves:** Store saves as `(scenarioVersion, rulesVersion, seed, mode, commands[])` rather than raw snapshots so loading a save guarantees exact RNG state, combat log history, and version validation.

---

## 7. Scripted Solo Opponent Contract (Deterministic AI)

The AI produces **only legal `Command` objects** using the same engine validator, with deterministic lexicographic tie-breaks (`hex` ascending, then `unitId` ascending). Support running the AI for **Attacker** (default solo mode: human plays Defender) and **Defender** (used for headless AI-vs-AI balance testing).

### Attacker AI Policy (`attacker_standard`)
1. **Activation priority:** (a) Infantry already on `D2` (`capture`), (b) `SC` Battery, (c) `B1` Heavy, (d) `FC` Commander, (e) remaining Infantry (`S1`, `S2`).
2. **Goblin Skirmishers (`infantry`):** If `D2` is reachable, move to `D2` and `capture`. Otherwise attack only if a high-value strike (`score ≥ 5.5`, e.g., finishing a defender on `D2` or striking `WB`); else advance minimizing hex distance to `D2` (tie-break: higher defense stars, avoid stalling on Bridge `D5` if a north-bank hex is closer).
3. **Siege Catapult (`battery`):** If any Defender is in range `2–5`, fire at highest-scoring target (`EV + 2.5 if WB + 2.0 if on D2`). Otherwise advance toward `D7` (Round 1) / `D6` (Round 2+).
4. **Boar Riders (`B1`):** Evaluate all reachable hexes + adjacent attacks (`EV × 2 + 4.5 if target on D2 + 4.0 if WB + P(kill) × 6 + terrainStars × 0.7`, factoring `FC` Banner Aura). Attack if best score `≥ 3.5`; else advance toward `D2`.
5. **Field Commander (`FC`):** Same combat scoring, **plus survival discipline**: apply a `-3.5` penalty for open-plains exposure inside `WB`'s range `2–5` (`-8.0` if `strength ≤ 5`), and when advancing without attacking, maximize proximity to `D2` + count of adjacent allies (for Banner Aura) + terrain stars minus `WB` open-plains exposure.

### Defender and Hide-Commander Policies

- **`defender_standard` order** — Activate the Battery, then the Guards in unit-ID order. The Battery values a legal shot at `1.6 × EV + 6 × P(kill) + 8 if FC + 2.5 if current Tower capturer`. If the enemy Commander is still more than four hexes from the Tower and an enemy is adjacent, move only if a destination gets the Battery out of all enemy adjacency. Choose by twice the defense stars minus the distance to the nearest enemy. Otherwise fire or hold.
- **Guard assignments** — G1 holds its original Woods screen and G2 reinforces the Tower. Both can contest the Bridge and the north bank. Take a legal attack scoring at least four under `2 × EV + 6 × P(kill) + 9 if FC + 3 if target holds Tower + 0.7 × defense stars − 0.35 × conditional retaliation EV − 0.4 × distance from assigned post`. Otherwise move toward the assigned post. This keeps the Tower screened against an isolated vanguard while allowing the Guards to exploit an exposed commander.
- **`attacker_hide_fc` override** — Skip all Commander activations and use the standard policy for every other regiment. FC remains in the initial rear hex. The engine still applies Banner Aura if a friendly regiment happens to be adjacent.
- **Tie-breaks** — Equal move scores choose the ascending hex ID. Equal attack scores then choose the ascending target unit ID. Infantry attack scoring follows the heavy attack formula with the Infantry threshold. Commander fallback prioritizes Tower proximity at two points per hex and adds one point each for an adjacent ally and a defense star before exposure penalties.

### Automated Balance Gate (Vitest — 200 Seeds)
CI runs 200 seeded AI-vs-AI matches (`seeds 1..200`) across baseline strategies and asserts:
- `attacker_standard` vs `defender_standard`: Attacker win rate within **`35%–58%`** (verified baseline: `43.0%` Atk / `57.0%` Def, avg `3.44` rounds).
- `attacker_hide_fc` vs `defender_standard`: Attacker win rate drops by **≥ 15 percentage points** vs `attacker_standard` (verified baseline: `21.0%`, a `-22` point drop—confirming `FC` must engage).
- Zero Turn-1 Tower captures and zero Turn-1 `WB` hits across all seeds.

---

## 8. Frontend Architecture & Tactical HUD (React + SVG)

- **Stack:** TypeScript + React + Tailwind CSS + inline SVG hex renderer bundled with Vite. **No Phaser in MVP.**
- **DOM Testability Contract:** Every rendered hex and token carries deterministic attributes for Playwright:
  - Hex cells: `data-hex="D2"`, `data-terrain="tower"`, `data-reachable="true|false"`, `data-attackable="true|false"`.
  - Unit tokens: `data-unit="FC"`, `data-side="attacker"`, `data-strength="10"`, `data-acted="false"`, `data-commander="true"`.
  - HUD markers: `data-testid="round-indicator"`, `data-testid="tower-cp"`, `data-testid="forecast-panel"`, `data-testid="combat-log"`, `data-testid="end-turn-btn"`, `data-testid="result-modal"`.
- **Visual Clarity:**
  - Grounded dark-fantasy palette with crisp contrast.
  - Distinct silhouettes by role + side (blue circular banners for Defenders; rust shields for Attackers; high-contrast crown/banner marker on `FC` legible in grayscale).
  - Always-visible Strength badges (`S=10`, `S=8`), terrain star icons, Tower CP bar (`20/20`), and subtle aura ring around `FC`.
  - Hover/preview combat forecast showing `EV`, `min–max`, `Chance to wound (%)`, `Kill %`, and conditional retaliation `EV`.
  - Scrollable, plain-English combat & action log after every command.

---

## 9. Phased Roadmap (MVP → v1 → v2)

### Twin Fords scenario extension (CARD-11)

The preceding sections describe the Red Gorge baseline. The second battlefield uses the same rules version, role tables, capture math, victory priority and replay format. `fixtures/twin-fords.v1.json` replaces the deployment, terrain layout and objective settings over the shared v1 tables. It uses an 11×9 board, two bridges at F3 and F7, and an East Fort at J5 with 20 capture points. The deadline is the end of round 8. The fort uses the engine's existing tower terrain and capture events.

The blue army defends Red Gorge and attacks at Twin Fords. Each map supports `local_two_player` and its own solo mode (`solo_defender` or `solo_attacker`). Restore against the saved scenario ID and validate that map's versions and mode before replaying. Advancing after a Red Gorge defense starts a fresh match with the same seed.

At Twin Fords the Defender AI can contest either crossing and the east bank. Its melee regiments hold their starting posts and fall back toward the fort when an attacker is within two hexes of it. Battery and melee scoring follow §7. The new 200-seed sweep checks legal play, repeatable end states and at least one win for each side. Red Gorge retains its original balance gate.

### Remaining roadmap

- **Phase 1 — MVP (Current Focus, Cards 01–08):** Red Gorge Redoubt, 3 unit roles, Banner Aura, ZoC, exact forecasts, local 2P + scripted solo AI, versioned save/load, replay verification, and 3-player human playtest.
- **Phase 2 — v1 (One Layer Per Playtest):**
  1. **Fog of War & Recon:** Forest concealment (hidden unless adjacent), Wolf-Mounted Recon (Move 6, Vision 5), Infantry Vision 2, Heavy Vision 3, Battery Vision 2. Verify AI & forecasts use acting side's view only.
  2. **Expanded Roster:** Griffon Cavalry (Flying Move 6), Elven Sky-Snipers (Range 1–2, `×2.0` vs Air), Infantry Transport Wagon (Capacity 2 with embark/unload/carrier-loss specs).
  3. **Advanced Terrain & Second Map:** Roads (`+1` move on-road), Ridge vantage (`+2` vision, `+1` battery max range), 4-star Bastions, plus a second map where the player attacks.
  4. **First Commander Kit (Paladin):** 6-pip CO meter (`1` pip per Strength dealt/taken), passive `+1` star to host, active heal `+3` Strength & `+1` star aura (radius 2, 1 turn). Graduate Wizard, Rogue, Barbarian individually after playtesting.
- **Phase 3 — v2 (Polish & Packaging):** Final dark-fantasy sprite/SVG art pass, audio cues, tutorial overlay, skirmish selector, and optional desktop/Electron or Phaser/PixiJS visual upgrade only if art direction requires it.
