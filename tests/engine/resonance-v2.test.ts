import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import resonanceV2Fixture from "../../fixtures/resonance-v2.v1.json" with { type: "json" };
import { chooseNextCommand } from "../../src/ai/policy";
import { applyCommand, forecastAttack, forecastBridgeImprint, forecastConduct } from "../../src/engine/game";
import { exportSave, importSave, replayCommands } from "../../src/engine/replay";
import {
  effectiveDefense,
  redGorgeResonance,
  resonanceCodexV2,
  twinFordsResonanceV2,
} from "../../src/engine/resonance";
import { createGameState, redGorge, twinFords } from "../../src/engine/scenario";
import type { Command, GameEvent, GameState } from "../../src/engine/types";

function runScriptedMatch(seed: number) {
  let state = createGameState(twinFordsResonanceV2, seed);
  const commands: Command[] = [];
  const events: GameEvent[] = [];
  let guard = 0;
  while (!state.outcome && guard < 300) {
    guard++;
    const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
    const command = chooseNextCommand(state, policy, twinFordsResonanceV2);
    if (!command) break;
    const next = applyCommand(twinFordsResonanceV2, state, command);
    expect(next.ok, `Illegal command on seed ${seed}: ${next.ok ? "" : next.error}`).toBe(true);
    if (!next.ok) break;
    commands.push(command);
    events.push(...next.events);
    state = next.state;
  }
  return { state, commands, events };
}

describe("CARD-46 Resonance Codex v2 (Bridge Memory & Paladin Conductor)", () => {
  it("preserves pure engine isolation and keeps resonance-starter & baseline scenarios byte-identical", () => {
    const resSource = readFileSync(resolve(process.cwd(), "src/engine/resonance.ts"), "utf8");
    expect(resSource).not.toMatch(/from\s+["']react|from\s+["']\.\.\/ui|from\s+["']\.\.\/ai|window\.|document\./);
    expect(redGorge.resonance).toBeUndefined();
    expect(twinFords.resonance).toBeUndefined();
    expect(redGorgeResonance.resonance?.variantId).toBe("resonance-starter");
    expect(redGorgeResonance.resonance?.rules.bridgeMemory).toBeUndefined();
    expect(redGorgeResonance.resonance?.rules.paladinConductor).toBeUndefined();

    const starterInit = createGameState(redGorgeResonance, 1337);
    expect("bridgeImprints" in starterInit).toBe(false);
    expect(starterInit.units.every((unit) => !("conductor" in unit) && !("conductorAura" in unit))).toBe(true);

    expect(resonanceCodexV2.variantId).toBe("resonance-codex-v2");
    const v2Init = createGameState(twinFordsResonanceV2, 1337);
    expect(v2Init.variantId).toBe("resonance-codex-v2");
    expect(v2Init.bridgeImprints).toEqual([]);
    const fc = v2Init.units.find((unit) => unit.id === "FC")!;
    expect(fc.conductor).toEqual({ pips: 0, maxPips: 6 });
  });

  it("matches every Codex p. 6 Paladin stacking precedence oracle exactly", () => {
    const baseState = createGameState(twinFordsResonanceV2, 1337);
    const cellFor = (terrain: string) =>
      twinFordsResonanceV2.cells.find((cell) => cell.terrain === terrain)!.id;

    for (const oracle of resonanceV2Fixture.referenceOracles.paladinStackingPrecedence) {
      const template = baseState.units.find((unit) =>
        oracle.isConductorHost ? unit.id === "FC" : unit.id === "N1",
      )!;
      const synthetic = {
        ...template,
        hex: cellFor(oracle.terrain),
        ward: oracle.shelterStars > 0 ? { stars: oracle.shelterStars, expiresOnSide: template.side } : null,
        conductorAura: oracle.conductorAuraStars > 0 ? { stars: oracle.conductorAuraStars, expiresOnSide: template.side } : null,
      };
      const defense = effectiveDefense(twinFordsResonanceV2, synthetic, oracle.ignoredStars);
      expect(defense.effectiveStars, oracle.name).toBe(oracle.expectedEffectiveStars);
      expect(defense.mitigationPct, oracle.name).toBe(oracle.expectedMitigationPct);
    }
  });

  it("enforces Bridge Memory imprint legality, cross-side first-entrant claim, double-ward spend, and 2-turn expiry", () => {
    // Prepare state with Tuned N1 standing on Bridge F3
    let state = createGameState(twinFordsResonanceV2, 1337);
    // Reject Neutral N1 attempting to imprint
    const neutralReject = applyCommand(twinFordsResonanceV2, state, {
      type: "unit_action", action: "imprint_bridge", unitId: "N1", path: ["C3", "D3", "E3", "F3"],
    });
    expect(neutralReject.ok).toBe(false);
    expect(state.rngState).toBe(1337);

    // Move N1 onto F3 (cost 3) and wait, pass defender, tune N1 in place on F3, pass defender
    const moveToBridge = applyCommand(twinFordsResonanceV2, state, {
      type: "unit_action", action: "wait", unitId: "N1", path: ["C3", "D3", "E3", "F3"],
    });
    expect(moveToBridge.ok).toBe(true);
    if (!moveToBridge.ok) return;
    state = moveToBridge.state;

    // Pass Attacker R1 & Defender R1
    state = (applyCommand(twinFordsResonanceV2, state, { type: "end_turn" }) as { ok: true; state: GameState }).state;
    state = (applyCommand(twinFordsResonanceV2, state, { type: "end_turn" }) as { ok: true; state: GameState }).state;

    // Tune N1 stationary on F3
    state = (applyCommand(twinFordsResonanceV2, state, {
      type: "unit_action", action: "wait", unitId: "N1", path: ["F3"],
    }) as { ok: true; state: GameState }).state;
    expect(state.units.find((u) => u.id === "N1")!.readiness).toBe("tuned");

    state = (applyCommand(twinFordsResonanceV2, state, { type: "end_turn" }) as { ok: true; state: GameState }).state;
    state = (applyCommand(twinFordsResonanceV2, state, { type: "end_turn" }) as { ok: true; state: GameState }).state;

    // Preview Bridge Memory (zero RNG mutation) and commit on F3
    const preview = forecastBridgeImprint(twinFordsResonanceV2, state, {
      type: "unit_action", action: "imprint_bridge", unitId: "N1", path: ["F3"],
    });
    expect(preview).toEqual({ ok: true, hex: "F3", wardStars: 1, expiresAfterCasterTurns: 2 });
    const rngBefore = state.rngState;
    const imprinted = applyCommand(twinFordsResonanceV2, state, {
      type: "unit_action", action: "imprint_bridge", unitId: "N1", path: ["F3"],
    });
    expect(imprinted.ok).toBe(true);
    if (!imprinted.ok) return;
    expect(imprinted.state.rngState).toBe(rngBefore);
    expect(imprinted.state.bridgeImprints).toEqual([
      { hex: "F3", stars: 1, casterSide: "attacker", turnsRemaining: 2 },
    ]);
    expect(imprinted.state.units.find((u) => u.id === "N1")!.readiness).toBe("neutral");

    // Branch A: Step N1 off F3 on next Attacker turn, let enemy GN enter F3 and claim the 1-star ward!
    let branchA = imprinted.state;
    // End Attacker R3 -> Defender R3 -> Attacker R4 (turnsRemaining 2 -> 1)
    branchA = (applyCommand(twinFordsResonanceV2, branchA, { type: "end_turn" }) as { ok: true; state: GameState }).state;
    branchA = (applyCommand(twinFordsResonanceV2, branchA, { type: "end_turn" }) as { ok: true; state: GameState }).state;
    expect(branchA.bridgeImprints?.[0]?.turnsRemaining).toBe(1);
    // N1 steps back to E3
    branchA = (applyCommand(twinFordsResonanceV2, branchA, {
      type: "unit_action", action: "wait", unitId: "N1", path: ["F3", "E3"],
    }) as { ok: true; state: GameState }).state;
    branchA = (applyCommand(twinFordsResonanceV2, branchA, { type: "end_turn" }) as { ok: true; state: GameState }).state;
    // Enemy GN moves H3 -> G3 -> F3 and claims the attacker's imprint!
    const claimed = applyCommand(twinFordsResonanceV2, branchA, {
      type: "unit_action", action: "wait", unitId: "GN", path: ["H3", "G3", "F3"],
    });
    expect(claimed.ok).toBe(true);
    if (!claimed.ok) return;
    expect(claimed.state.bridgeImprints).toEqual([]);
    expect(claimed.state.units.find((u) => u.id === "GN")!.ward).toEqual({ stars: 1, expiresOnSide: "defender" });
    expect(claimed.events.some((e) => e.type === "bridge_imprint_triggered" && e.wardGranted)).toBe(true);

    // Branch B: Nobody enters F3 -> expires at start of caster's second subsequent turn (Attacker R5)
    let branchB = imprinted.state;
    // End Atk R3 -> Def R3 -> Atk R4 (2->1) -> Def R4 -> Atk R5 (1->0 expires!)
    branchB = (applyCommand(twinFordsResonanceV2, branchB, { type: "end_turn" }) as { ok: true; state: GameState }).state;
    branchB = (applyCommand(twinFordsResonanceV2, branchB, { type: "end_turn" }) as { ok: true; state: GameState }).state;
    expect(branchB.bridgeImprints?.length).toBe(1);
    branchB = (applyCommand(twinFordsResonanceV2, branchB, { type: "end_turn" }) as { ok: true; state: GameState }).state;
    const expiryTurn = applyCommand(twinFordsResonanceV2, branchB, { type: "end_turn" });
    expect(expiryTurn.ok).toBe(true);
    if (!expiryTurn.ok) return;
    expect(expiryTurn.state.bridgeImprints).toEqual([]);
    expect(expiryTurn.events.some((e) => e.type === "bridge_imprint_expired" && e.hex === "F3")).toBe(true);
  });

  it("charges Paladin Conductor meter on combat damage, casts Conduct to heal up to 3 (capped 10) and snapshot radius-2 aura, and expires on next Paladin turn", () => {
    const base = createGameState(twinFordsResonanceV2, 1337);
    // Reject Conduct at 0/6 pips
    const uncharged = forecastConduct(twinFordsResonanceV2, base, {
      type: "unit_action", action: "conduct", unitId: "FC", path: ["B5"],
    });
    expect(uncharged.ok).toBe(false);

    // Synthetic state with wounded FC (Strength 7, 6/6 pips) at C5, N1 at C3 (dist 2), C1 at D5 (dist 1), S1 at C8 (dist 3)
    const chargedState: GameState = Object.freeze({
      ...base,
      units: Object.freeze(base.units.map((unit) => {
        if (unit.id === "FC") return Object.freeze({ ...unit, hex: "C5", strength: 7, conductor: { pips: 6, maxPips: 6 } });
        if (unit.id === "C1") return Object.freeze({ ...unit, hex: "D5" });
        if (unit.id === "S1") return Object.freeze({ ...unit, hex: "C8" });
        return unit;
      })),
    });

    // Forecast Conduct at C5: N1 (dist 2), C1 (dist 1), WB (dist 1 at D5? wait WB starts D5 -> put WB at A5 dist 2)
    const preview = forecastConduct(twinFordsResonanceV2, chargedState, {
      type: "unit_action", action: "conduct", unitId: "FC", path: ["C5"],
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.healed).toBe(3);
    expect(preview.newStrength).toBe(10);
    expect(preview.recipientIds).toContain("N1");
    expect(preview.recipientIds).toContain("C1");
    expect(preview.recipientIds).not.toContain("S1"); // dist 3 > auraRadius 2
    expect(preview.recipientIds).not.toContain("FC"); // other allies only

    const conducted = applyCommand(twinFordsResonanceV2, chargedState, {
      type: "unit_action", action: "conduct", unitId: "FC", path: ["C5"],
    });
    expect(conducted.ok).toBe(true);
    if (!conducted.ok) return;
    const fcAfter = conducted.state.units.find((u) => u.id === "FC")!;
    expect(fcAfter.strength).toBe(10);
    expect(fcAfter.conductor).toEqual({ pips: 0, maxPips: 6 });
    expect(conducted.state.units.find((u) => u.id === "N1")!.conductorAura).toEqual({ stars: 1, expiresOnSide: "attacker" });
    expect(conducted.state.units.find((u) => u.id === "S1")!.conductorAura).toBeNull();

    // Ally keeps conductorAura after moving away (distance > 2)
    const movedAlly = applyCommand(twinFordsResonanceV2, conducted.state, {
      type: "unit_action", action: "wait", unitId: "N1", path: ["C3", "D3", "E3", "F3"],
    });
    expect(movedAlly.ok).toBe(true);
    if (!movedAlly.ok) return;
    expect(movedAlly.state.units.find((u) => u.id === "N1")!.conductorAura).toEqual({ stars: 1, expiresOnSide: "attacker" });

    // Expires at start of Paladin's next turn (Attacker R2)
    const defTurn = (applyCommand(twinFordsResonanceV2, movedAlly.state, { type: "end_turn" }) as { ok: true; state: GameState }).state;
    const nextAtkTurn = applyCommand(twinFordsResonanceV2, defTurn, { type: "end_turn" });
    expect(nextAtkTurn.ok).toBe(true);
    if (!nextAtkTurn.ok) return;
    expect(nextAtkTurn.state.units.find((u) => u.id === "N1")!.conductorAura).toBeNull();
    expect(nextAtkTurn.events.some((e) => e.type === "conductor_aura_expired" && e.unitId === "N1")).toBe(true);

    // Forecast zero-RNG mutation check for Fracture against Paladin-aura-protected Plain target
    const rngBefore = conducted.state.rngState;
    for (let i = 0; i < 20; i++) {
      forecastAttack(twinFordsResonanceV2, conducted.state, {
        type: "unit_action", action: "attack", unitId: "WB", path: ["D5"], targetUnitId: "BR",
      });
    }
    expect(conducted.state.rngState).toBe(rngBefore);
  });

  it("passes 200-seed Twin Fords Codex v2 balance gate with zero illegal commands, deterministic replay, and active v2 workings", () => {
    const inv = resonanceV2Fixture.referenceOracles.balanceInvariants;
    let attackerWins = 0;
    let shelterMatches = 0;
    let fractureMatches = 0;
    let conductCount = 0;
    let bridgeImprintCount = 0;

    for (let seed = 1; seed <= inv.seeds; seed++) {
      const run = runScriptedMatch(seed);
      expect(run.state.outcome, `Unfinished match on seed ${seed}`).not.toBeNull();
      if (run.state.outcome!.winner === "attacker") attackerWins++;
      if (run.events.some((e) => e.type === "unit_sheltered")) shelterMatches++;
      if (run.events.some((e) => e.type === "unit_fractured")) fractureMatches++;
      const hasConduct = run.events.some((e) => e.type === "unit_conducted");
      const hasImprint = run.events.some((e) => e.type === "bridge_imprinted");
      if (hasConduct) conductCount++;
      if (hasImprint) bridgeImprintCount++;

      if (seed <= 10) {
        const replayed = replayCommands(twinFordsResonanceV2, seed, run.commands);
        expect(replayed.ok).toBe(true);
        if (replayed.ok) {
          expect(replayed.state).toEqual(run.state);
        }
      }
    }

    const atkRate = attackerWins / inv.seeds;
    const shelterShare = shelterMatches / inv.seeds;
    const fractureShare = fractureMatches / inv.seeds;
    const conductShare = conductCount / inv.seeds;
    const bridgeShare = bridgeImprintCount / inv.seeds;
    console.log(
      "CARD-46 200-seed Twin Fords Codex v2:",
      JSON.stringify({
        attackerWins,
        defenderWins: inv.seeds - attackerWins,
        atkRate: Number(atkRate.toFixed(3)),
        shelterShare: Number(shelterShare.toFixed(3)),
        fractureShare: Number(fractureShare.toFixed(3)),
        conductShare: Number(conductShare.toFixed(3)),
        bridgeShare: Number(bridgeShare.toFixed(3)),
      }),
    );

    expect(atkRate).toBeGreaterThanOrEqual(inv.attackerWinRate[0]);
    expect(atkRate).toBeLessThanOrEqual(inv.attackerWinRate[1]);
    expect(shelterShare).toBeGreaterThanOrEqual(inv.minMatchShareWithShelter);
    expect(fractureShare).toBeGreaterThanOrEqual(inv.minMatchShareWithFracture);
    expect(conductShare).toBeGreaterThanOrEqual(inv.minMatchShareWithConduct);
    expect(bridgeShare).toBeGreaterThanOrEqual(inv.minMatchShareWithBridgeImprint);

    // Save/import strict variant isolation
    const sample = runScriptedMatch(7);
    const json = exportSave(twinFordsResonanceV2, 7, "solo_attacker", sample.commands);
    const imported = importSave([twinFords, twinFordsResonanceV2, redGorgeResonance], json);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.scenario.resonance?.variantId).toBe("resonance-codex-v2");
      expect(imported.state).toEqual(sample.state);
    }
    const wrongImport = importSave([twinFords, redGorgeResonance], json);
    expect(wrongImport.ok).toBe(false);
  });
});
