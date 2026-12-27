import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import {
  applyResonanceToStoneGate,
  RESONANCE_CHAPTER_LORE_AUDIT,
  startResonanceChapterBattle,
  stoneGateResonance,
  stoneGateResonanceVariant,
} from "../../src/engine/campaignResonanceChapter";
import { applyCommand } from "../../src/engine/game";
import { exportSave, importSave, replayCommands } from "../../src/engine/replay";
import { redGorgeResonance } from "../../src/engine/resonance";
import { createGameState, stoneGate } from "../../src/engine/scenario";
import type { Command, Scenario } from "../../src/engine/types";

function runMatch(scenario: Scenario, seed: number) {
  let state = createGameState(scenario, seed);
  const commands: Command[] = [];
  let shelterCount = 0;
  let fractureCount = 0;
  let wardExpired = 0;
  let scatteredCount = 0;
  let illegal = 0;
  let guard = 0;

  while (!state.outcome && guard < 260) {
    const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
    const cmd = chooseNextCommand(state, policy, scenario)!;
    const res = applyCommand(scenario, state, cmd);
    if (!res.ok) {
      illegal++;
      break;
    }
    if (cmd.type === "unit_action") {
      if (cmd.action === "shelter") shelterCount++;
      if (cmd.action === "fracture") fractureCount++;
    }
    for (const ev of res.events) {
      if (ev.type === "ward_expired") wardExpired++;
    }
    for (const nextUnit of res.state.units) {
      const prevUnit = state.units.find((u) => u.id === nextUnit.id);
      if (nextUnit.readiness === "scattered" && prevUnit?.readiness !== "scattered") {
        scatteredCount++;
      }
    }
    commands.push(cmd);
    state = res.state;
    guard++;
  }

  return { state, commands, shelterCount, fractureCount, wardExpired, scatteredCount, illegal };
}

describe("CARD-36 optional Resonance chapter on The Stone Gate (separate from wave tuning)", () => {
  it("stays pure under src/engine/ and aligns with approved DESIGN-RESONANCE.md starter lore", () => {
    const source = readFileSync("src/engine/campaignResonanceChapter.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);

    expect(RESONANCE_CHAPTER_LORE_AUDIT.provisional).toBe(true);
    expect(RESONANCE_CHAPTER_LORE_AUDIT.quartzCarryover).toBe(false);
    expect(RESONANCE_CHAPTER_LORE_AUDIT.approvedSources).toContain("DESIGN-RESONANCE.md");
    expect(RESONANCE_CHAPTER_LORE_AUDIT.deferredLoreExcluded).toEqual([
      "bridge_memory",
      "paladin_conductor",
      "edens_daughter_encounter",
    ]);
    expect(stoneGateResonanceVariant.rules.startingQuartz).toEqual({ attacker: 2, defender: 2 });
    expect(stoneGateResonance.scenarioId).toBe("stone-gate");
    expect(stoneGate.resonance).toBeUndefined();
  });

  it("verifies Ward expiry, Readiness transitions, strict per-battle Quartz reset, and save isolation", () => {
    const start = startResonanceChapterBattle(stoneGateResonance, 1);
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    let state = start.state;
    expect(state.quartz).toEqual({ attacker: 2, defender: 2 });
    // Heavy units cannot tune (readiness === null); infantry & battery start neutral
    expect(state.units.find((u) => u.id === "FC")?.readiness).toBeNull();
    expect(state.units.find((u) => u.id === "BR")?.readiness).toBeNull();
    expect(state.units.find((u) => u.id === "N1")?.readiness).toBe("neutral");
    expect(state.units.find((u) => u.id === "WB")?.readiness).toBe("neutral");

    // 1. Stationary wait tunes N1 (neutral -> tuned) without consuming Quartz
    const tuneN1 = applyCommand(stoneGateResonance, state, {
      type: "unit_action",
      action: "wait",
      unitId: "N1",
      path: ["C2"],
    });
    expect(tuneN1.ok).toBe(true);
    if (!tuneN1.ok) return;
    state = tuneN1.state;
    expect(state.units.find((u) => u.id === "N1")?.readiness).toBe("tuned");
    expect(state.quartz).toEqual({ attacker: 2, defender: 2 });

    // 2. Neutral C1 (C5, adjacent to FC@B6) casts Quartz Shelter Chord on FC (2 -> 1 Quartz, +1* Ward)
    const castShelter = applyCommand(stoneGateResonance, state, {
      type: "unit_action",
      action: "shelter",
      unitId: "C1",
      path: ["C5"],
      targetUnitId: "FC",
    });
    expect(castShelter.ok).toBe(true);
    if (!castShelter.ok) return;
    state = castShelter.state;
    expect(state.quartz?.attacker).toBe(1);
    expect(state.units.find((u) => u.id === "FC")?.ward).toEqual({ stars: 1, expiresOnSide: "attacker" });

    // 3. End Attacker R1 and Defender R1 peacefully -> FC's unconsumed Ward MUST expire at start of Attacker R2!
    const endA1 = applyCommand(stoneGateResonance, state, { type: "end_turn" });
    expect(endA1.ok).toBe(true);
    if (!endA1.ok) return;
    const endD1 = applyCommand(stoneGateResonance, endA1.state, { type: "end_turn" });
    expect(endD1.ok).toBe(true);
    if (!endD1.ok) return;
    expect(endD1.events.some((e) => e.type === "ward_expired" && e.unitId === "FC")).toBe(true);
    expect(endD1.state.units.find((u) => u.id === "FC")?.ward).toBeNull();
    // Tuned N1 remains tuned across turn boundary
    expect(endD1.state.units.find((u) => u.id === "N1")?.readiness).toBe("tuned");

    // 4. Save compatibility: export mid-match save, verify exact reload & cross-variant rejection
    const commands: Command[] = [
      { type: "unit_action", action: "wait", unitId: "N1", path: ["C2"] },
      { type: "unit_action", action: "shelter", unitId: "C1", path: ["C5"], targetUnitId: "FC" },
      { type: "end_turn" },
      { type: "end_turn" },
    ];
    const saveJson = exportSave(stoneGateResonance, 1, "solo_attacker", commands);
    const reloaded = importSave([stoneGate, stoneGateResonance, redGorgeResonance], saveJson);
    expect(reloaded.ok).toBe(true);
    if (reloaded.ok) {
      expect(reloaded.scenario.resonance?.variantId).toBe("stone-gate-resonance-starter");
      expect(reloaded.state).toEqual(endD1.state);
    }

    // Baseline Stone Gate MUST reject a Stone Gate Resonance save, and vice versa
    expect(importSave(stoneGate, saveJson).ok).toBe(false);
    expect(importSave(redGorgeResonance, saveJson).ok).toBe(false);
    const baselineSave = exportSave(stoneGate, 1, "solo_attacker", [{ type: "end_turn" }]);
    expect(importSave(stoneGateResonance, baselineSave).ok).toBe(false);

    // 5. Quartz reset per battle: even after spending Quartz to 0 and scattering units in a prior match,
    // starting a new Stone Gate Resonance chapter battle ALWAYS resets Quartz to {2, 2}, Readiness to neutral, Wards to null.
    const prior = runMatch(stoneGateResonance, 1);
    const nextBattle = startResonanceChapterBattle(stoneGateResonance, 2, prior.state);
    expect(nextBattle.ok).toBe(true);
    if (nextBattle.ok) {
      expect(nextBattle.state.quartz).toEqual({ attacker: 2, defender: 2 });
      for (const u of nextBattle.state.units) {
        expect(u.ward).toBeNull();
        expect(u.readiness).toBe(u.role === "heavy" ? null : "neutral");
      }
    }

    // 6. Overlay helper works cleanly on modified carryover scenarios and rejects double-overlay
    const customCarryover: Scenario = Object.freeze({
      ...stoneGate,
      startingUnits: Object.freeze(
        stoneGate.startingUnits.map((u) => (u.id === "N1" ? Object.freeze({ ...u, strength: 8 }) : u)),
      ),
    });
    const applied = applyResonanceToStoneGate(customCarryover);
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.scenario.startingUnits.find((u) => u.id === "N1")?.strength).toBe(8);
      expect(applied.scenario.startingUnits.find((u) => u.id === "N1")?.readiness).toBe("neutral");
      expect(applyResonanceToStoneGate(applied.scenario).ok).toBe(false);
    }
  });

  it("compares baseline and Resonance Stone Gate across 100 paired seeds with zero illegal commands or replay drift", () => {
    let baseWins = 0;
    let resWins = 0;
    let baseRounds = 0;
    let resRounds = 0;
    let shelterMatches = 0;
    let fractureMatches = 0;
    let totalWardExpired = 0;
    let totalScattered = 0;
    let illegal = 0;
    let drift = 0;
    const baseModes: Record<string, number> = {};
    const resModes: Record<string, number> = {};

    for (let seed = 1; seed <= 100; seed++) {
      const base = runMatch(stoneGate, seed);
      const res = runMatch(stoneGateResonance, seed);
      illegal += base.illegal + res.illegal;
      if (base.state.outcome?.winner === "attacker") baseWins++;
      if (res.state.outcome?.winner === "attacker") resWins++;
      baseRounds += base.state.round;
      resRounds += res.state.round;
      const bReason = base.state.outcome?.reason ?? "unfinished";
      const rReason = res.state.outcome?.reason ?? "unfinished";
      baseModes[bReason] = (baseModes[bReason] ?? 0) + 1;
      resModes[rReason] = (resModes[rReason] ?? 0) + 1;

      if (res.shelterCount > 0) shelterMatches++;
      if (res.fractureCount > 0) fractureMatches++;
      totalWardExpired += res.wardExpired;
      totalScattered += res.scatteredCount;

      if (seed <= 15) {
        const replayed = replayCommands(stoneGateResonance, seed, res.commands);
        if (!replayed.ok || replayed.state.rngState !== res.state.rngState) drift++;
      }
    }

    console.log(
      "CARD-36 100-seed paired Stone Gate Baseline vs Resonance:",
      JSON.stringify({
        baseline: {
          attackerWins: baseWins,
          winRatePct: baseWins,
          avgRounds: Number((baseRounds / 100).toFixed(2)),
          modes: baseModes,
        },
        resonance: {
          attackerWins: resWins,
          winRatePct: resWins,
          diffPp: resWins - baseWins,
          avgRounds: Number((resRounds / 100).toFixed(2)),
          modes: resModes,
          shelterMatches,
          fractureMatches,
          totalWardExpired,
          totalScattered,
        },
        illegal,
        drift,
      }),
    );

    expect(illegal).toBe(0);
    expect(drift).toBe(0);
    expect(shelterMatches).toBeGreaterThan(0);
    expect(fractureMatches).toBeGreaterThan(0);
    expect(totalScattered).toBeGreaterThan(0);
  });
});
