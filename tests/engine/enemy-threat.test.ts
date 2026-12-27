import { describe, expect, it } from "vitest";
import { enemyThreatHexes, inspectRange } from "../../src/engine/movement";
import { createGameState, redGorge, stoneGate, twinFords } from "../../src/engine/scenario";
import { applyCommand } from "../../src/engine/game";

describe("CARD-44 enemyThreatHexes", () => {
  it("matches exact union of inspectRange across opposing melee and battery regiments on Red Gorge, Twin Fords, and Stone Gate", () => {
    for (const scenario of [redGorge, twinFords, stoneGate]) {
      const state = createGameState(scenario, 1337);
      for (const side of ["attacker", "defender"] as const) {
        const snapshotBefore = JSON.stringify(state);
        const map = enemyThreatHexes(scenario, state, side);
        expect(JSON.stringify(state)).toBe(snapshotBefore);

        const expectedMelee = new Set<string>();
        const expectedRanged = new Set<string>();
        for (const unit of state.units) {
          if (unit.side === side) continue;
          const { threat } = inspectRange(scenario, state, unit);
          if (scenario.roles[unit.role].isIndirect) {
            for (const hex of threat) expectedRanged.add(hex);
          } else {
            for (const hex of threat) expectedMelee.add(hex);
          }
        }

        expect([...map.melee].sort()).toEqual([...expectedMelee].sort());
        expect([...map.ranged].sort()).toEqual([...expectedRanged].sort());
        const expectedAll = new Set([...expectedMelee, ...expectedRanged]);
        expect([...map.all].sort()).toEqual([...expectedAll].sort());
        expect(map.sourcesByHex.size).toBe(expectedAll.size);
      }
    }
  });

  it("separates Red Gorge Defender battery WB range (2-5) from Guard melee reach and respects Turn-1 SC range limit", () => {
    const state = createGameState(redGorge, 1337);

    // From Attacker's perspective, enemy Defenders are G1 (C4), G2 (E3), WB (B3)
    const defThreat = enemyThreatHexes(redGorge, state, "attacker");
    // WB at B3 has range 2-5 -> threatens B1 at C7 (dist 4), does NOT threaten FC at F7 (dist 6) or SC at D9 (dist 6)
    expect(defThreat.ranged.has("C7")).toBe(true);
    expect(defThreat.ranged.has("F7")).toBe(false);
    expect(defThreat.ranged.has("D9")).toBe(false);
    // River hexes are never occupiable targets
    expect(defThreat.all.has("A5")).toBe(false);
    // G1 (C4) reaches D5 across bridge and threatens adjacent D6
    expect(defThreat.melee.has("D6")).toBe(true);
    expect(defThreat.sourcesByHex.get("C7")).toContain("WB");

    // From Defender's perspective, enemy Attackers include SC (D9) -> cannot hit WB (B3, dist 6) on Turn 1
    const atkThreat = enemyThreatHexes(redGorge, state, "defender");
    expect(atkThreat.ranged.has("B3")).toBe(false);
    expect(atkThreat.ranged.has("D5")).toBe(true);
    expect(atkThreat.sourcesByHex.get("D5")).toContain("SC");
  });

  it("returns empty threat sets once a match has an outcome and leaves RNG state byte-identical across repeated calls", () => {
    let state = createGameState(redGorge, 1337);
    const rngStart = state.rngState;
    for (let i = 0; i < 50; i++) {
      enemyThreatHexes(redGorge, state, "attacker");
      enemyThreatHexes(redGorge, state, "defender");
    }
    expect(state.rngState).toBe(rngStart);

    // Pass through Round 5 to reach hold_signal outcome
    while (!state.outcome) {
      const next = applyCommand(redGorge, state, { type: "end_turn" });
      if (!next.ok) throw new Error(next.error);
      state = next.state;
    }
    const ended = enemyThreatHexes(redGorge, state, "attacker");
    expect(ended.all.size).toBe(0);
    expect(ended.melee.size).toBe(0);
    expect(ended.ranged.size).toBe(0);
    expect(ended.sourcesByHex.size).toBe(0);
  });
});
