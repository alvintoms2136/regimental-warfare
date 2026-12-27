import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import {
  applyWaveCommand,
  campaignWaves,
  confirmWaveDecision,
  exportWaveEncounterSave,
  importWaveEncounterSave,
  previewWaveDeadline,
  startWaveEncounter,
  validateWaveManifest,
} from "../../src/engine/campaignWaves";
import { applyCommand } from "../../src/engine/game";
import { createGameState, stoneGate } from "../../src/engine/scenario";
import type { Command } from "../../src/engine/types";

function playWave1ToVictory(seed: number): { readonly commands: readonly Command[]; readonly round: number } | null {
  let state = createGameState(stoneGate, seed);
  const commands: Command[] = [];
  let guard = 0;
  while (!state.outcome && guard < 240) {
    const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
    const cmd = chooseNextCommand(state, policy, stoneGate)!;
    const next = applyCommand(stoneGate, state, cmd);
    if (!next.ok) throw new Error(next.error);
    commands.push(cmd);
    state = next.state;
    guard++;
  }
  if (state.outcome?.winner !== "attacker") return null;
  return { commands, round: state.round };
}

describe("CARD-34 stand or withdraw optional reinforcement wave", () => {
  it("keeps campaignWaves pure under src/engine/ with zero React, DOM, UI or AI imports", () => {
    const source = readFileSync("src/engine/campaignWaves.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
  });

  it("validates the wave manifest and rejects impassable placements or non-positive deadlines", () => {
    expect(validateWaveManifest()).toEqual({ ok: true });

    const badDeadline = { ...campaignWaves, deadlineRounds: 0 };
    expect(validateWaveManifest(badDeadline).ok).toBe(false);

    const heavyOnRidge = {
      ...campaignWaves,
      defenderSlots: { ...campaignWaves.defenderSlots, FC: "H4" },
    };
    const ridgeCheck = validateWaveManifest(heavyOnRidge);
    expect(ridgeCheck.ok).toBe(false);
    if (!ridgeCheck.ok) expect(ridgeCheck.error).toContain("Impassable terrain");
  });

  it("preserves the earned Wave 1 result on withdraw, triggers Wave 2 once on stand, and replays both with zero duplicate rewards", () => {
    // Seed 1 is a verified Stone Gate Attacker victory!
    const win = playWave1ToVictory(1);
    expect(win).not.toBeNull();
    if (!win) return;

    const started = startWaveEncounter(stoneGate, 1, win.commands);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.encounter.stage).toBe("stand_or_withdraw");
    expect(started.encounter.deadlineRounds).toBe(4);
    const preview = previewWaveDeadline(started.encounter);
    expect(preview.deadlineRounds).toBe(4);
    expect(preview.incomingRegiments).toBe(4);
    expect(preview.standReward.supplyBonus).toBe(1);
    expect(preview.withdrawSummary).toContain("earned Stone Gate victory");

    // Replay at deadline before choosing
    const deadlineSave = exportWaveEncounterSave(started.encounter);
    const replayedDeadline = importWaveEncounterSave(deadlineSave);
    expect(replayedDeadline.ok).toBe(true);
    if (replayedDeadline.ok) {
      expect(replayedDeadline.encounter.stage).toBe("stand_or_withdraw");
      expect(replayedDeadline.encounter.reward.bonusAwarded).toBe(false);
    }

    // Reject unfinished Wave 1, Wave 1 defeat (Seed 5), and tampered saves
    expect(startWaveEncounter(stoneGate, 1, []).ok).toBe(false);
    let lossState = createGameState(stoneGate, 5);
    const lossCommands: Command[] = [];
    while (!lossState.outcome) {
      const cmd = chooseNextCommand(
        lossState,
        lossState.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
        stoneGate,
      )!;
      const next = applyCommand(stoneGate, lossState, cmd);
      if (!next.ok) throw new Error(next.error);
      lossCommands.push(cmd);
      lossState = next.state;
    }
    expect(lossState.outcome.winner).toBe("defender");
    expect(startWaveEncounter(stoneGate, 5, lossCommands).ok).toBe(false);

    const badWithdrawSave = JSON.stringify({
      ...JSON.parse(deadlineSave),
      decision: "withdraw",
      wave2Commands: [{ type: "end_turn" }],
    });
    expect(importWaveEncounterSave(badWithdrawSave).ok).toBe(false);

    // 1. WITHDRAW path: preserves earned Wave 1 victory cleanly, 0 wave triggers, 0 bonus
    const withdrawn = confirmWaveDecision(started.encounter, "withdraw");
    expect(withdrawn.ok).toBe(true);
    if (!withdrawn.ok) return;
    expect(withdrawn.encounter.stage).toBe("complete");
    expect(withdrawn.encounter.reward.withdrewSafely).toBe(true);
    expect(withdrawn.encounter.reward.earnedWave1Outcome.winner).toBe("attacker");
    expect(withdrawn.encounter.reward.waveTriggeredCount).toBe(0);
    expect(withdrawn.encounter.reward.supplyBonus).toBe(0);
    expect(withdrawn.encounter.reward.bonusAwarded).toBe(false);
    // Reject repeat decision and reject Wave 2 orders after withdrawal
    expect(confirmWaveDecision(withdrawn.encounter, "stand").ok).toBe(false);
    expect(applyWaveCommand(withdrawn.encounter, { type: "end_turn" }).ok).toBe(false);

    const replayedWithdraw = importWaveEncounterSave(exportWaveEncounterSave(withdrawn.encounter));
    expect(replayedWithdraw.ok).toBe(true);
    if (replayedWithdraw.ok) {
      expect(replayedWithdraw.encounter.reward).toEqual(withdrawn.encounter.reward);
    }

    // 2. STAND path: triggers Wave 2 exactly once, completes deterministically, replays without duplicate rewards
    const stood = confirmWaveDecision(started.encounter, "stand");
    expect(stood.ok).toBe(true);
    if (!stood.ok) return;
    expect(stood.encounter.stage).toBe("wave2_active");
    expect(stood.encounter.reward.waveTriggeredCount).toBe(1);
    expect(stood.encounter.wave2Scenario!.rules.maxRounds).toBe(4);
    expect(confirmWaveDecision(stood.encounter, "stand").ok).toBe(false);
    expect(confirmWaveDecision(stood.encounter, "withdraw").ok).toBe(false);

    let active = stood.encounter;
    let midSave: string | null = null;
    let guard = 0;
    while (active.stage === "wave2_active" && guard < 200) {
      const state = active.wave2State!;
      const scenario = active.wave2Scenario!;
      const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
      const cmd = chooseNextCommand(state, policy, scenario)!;
      const next = applyWaveCommand(active, cmd);
      expect(next.ok).toBe(true);
      if (!next.ok) break;
      active = next.encounter;
      if (guard === 3 && active.stage === "wave2_active") {
        midSave = exportWaveEncounterSave(active);
      }
      guard++;
    }
    expect(active.stage).toBe("complete");
    expect(active.reward.waveTriggeredCount).toBe(1);
    expect(active.reward.supplyBonus).toBeLessThanOrEqual(1);

    // Verify mid-Wave-2 save/resume replays to identical completion without double rewards
    expect(midSave).not.toBeNull();
    if (midSave) {
      const resumed = importWaveEncounterSave(midSave);
      expect(resumed.ok).toBe(true);
      if (resumed.ok) {
        expect(resumed.encounter.stage).toBe("wave2_active");
        expect(resumed.encounter.reward.bonusAwarded).toBe(false);
        let cur = resumed.encounter;
        while (cur.stage === "wave2_active") {
          const cmd = chooseNextCommand(
            cur.wave2State!,
            cur.wave2State!.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
            cur.wave2Scenario!,
          )!;
          const next = applyWaveCommand(cur, cmd);
          expect(next.ok).toBe(true);
          if (!next.ok) break;
          cur = next.encounter;
        }
        expect(cur.reward).toEqual(active.reward);
        expect(cur.wave2State).toEqual(active.wave2State);
      }
    }

    const standJson = exportWaveEncounterSave(active);
    const replayedStand = importWaveEncounterSave(standJson);
    expect(replayedStand.ok).toBe(true);
    if (!replayedStand.ok) return;
    expect(replayedStand.encounter.reward).toEqual(active.reward);
    expect(replayedStand.encounter.wave2State).toEqual(active.wave2State);
    expect(replayedStand.encounter.wave2Events).toEqual(active.wave2Events);
  });

  it("measures Wave 2 stand risk/reward across 60 organic Wave 1 victories with zero illegal commands", () => {
    let tested = 0;
    let held = 0;
    let overrun = 0;
    let illegal = 0;
    let heldSampleSeed: number | null = null;
    let overrunSampleSeed: number | null = null;
    for (let seed = 1; seed <= 150 && tested < 60; seed++) {
      const win = playWave1ToVictory(seed);
      if (!win) continue;
      tested++;
      const started = startWaveEncounter(stoneGate, seed, win.commands);
      if (!started.ok) throw new Error(started.error);
      const stood = confirmWaveDecision(started.encounter, "stand");
      if (!stood.ok) throw new Error(stood.error);
      let active = stood.encounter;
      let guard = 0;
      while (active.stage === "wave2_active" && guard < 200) {
        const cmd = chooseNextCommand(
          active.wave2State!,
          active.wave2State!.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
          active.wave2Scenario!,
        )!;
        const next = applyWaveCommand(active, cmd);
        if (!next.ok) {
          illegal++;
          break;
        }
        active = next.encounter;
        guard++;
      }
      if (active.reward.wave2Held) {
        held++;
        if (heldSampleSeed === null) {
          heldSampleSeed = seed;
          expect(active.reward.bonusAwarded).toBe(true);
          expect(active.reward.supplyBonus).toBe(1);
          expect(active.reward.honourTag).toBe("held_stone_gate_wave2");
          const replayed = importWaveEncounterSave(exportWaveEncounterSave(active));
          expect(replayed.ok).toBe(true);
          if (replayed.ok) expect(replayed.encounter.reward).toEqual(active.reward);
        }
      } else {
        overrun++;
        if (overrunSampleSeed === null) {
          overrunSampleSeed = seed;
          expect(active.reward.bonusAwarded).toBe(false);
          expect(active.reward.supplyBonus).toBe(0);
          expect(active.reward.honourTag).toBeNull();
          const replayed = importWaveEncounterSave(exportWaveEncounterSave(active));
          expect(replayed.ok).toBe(true);
          if (replayed.ok) expect(replayed.encounter.reward).toEqual(active.reward);
        }
      }
    }
    console.log(
      "CARD-34 Wave 2 Stand risk/reward (60 organic Wave 1 wins):",
      JSON.stringify({ tested, held, overrun, illegal, heldSampleSeed, overrunSampleSeed }),
    );
    expect(tested).toBe(60);
    expect(illegal).toBe(0);
    expect(held).toBeGreaterThan(0);
    expect(overrun).toBeGreaterThan(0);
    expect(heldSampleSeed).not.toBeNull();
    expect(overrunSampleSeed).not.toBeNull();
  });
});
