import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import replays from "../../fixtures/replays/red-gorge.v1.json" with { type: "json" };
import { chooseNextCommand } from "../../src/ai/policy";
import { computeMatchAnalytics, computeMatchAnalyticsFromSteps } from "../../src/engine/analytics";
import { applyCommand } from "../../src/engine/game";
import { buildReplayTimeline } from "../../src/engine/replay";
import { redGorgeResonance, twinFordsResonanceV2 } from "../../src/engine/resonance";
import { ashenCauseway, createGameState, redGorge, stoneGate, twinFords } from "../../src/engine/scenario";
import type { Command, Scenario, StrikeEvent } from "../../src/engine/types";

function simulateFull(scenario: Scenario, seed: number) {
  let state = createGameState(scenario, seed);
  const commands: Command[] = [];
  for (let i = 0; i < 240 && !state.outcome; i++) {
    const cmd = chooseNextCommand(state, `${state.activeSide}_standard`, scenario)!;
    const next = applyCommand(scenario, state, cmd);
    if (!next.ok) throw new Error(next.error);
    commands.push(cmd);
    state = next.state;
  }
  return { commands, state };
}

describe("CARD-51 pure event-sourced battle telemetry & tactical analytics", () => {
  it("keeps src/engine/analytics.ts 100% isolated from React, DOM, UI, and AI", () => {
    const source = readFileSync("src/engine/analytics.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
  });

  it("reconciles 100% with StrikeEvent totals across all 4 Red Gorge golden replays with zero RNG mutation", () => {
    for (const golden of replays) {
      const timeline = buildReplayTimeline(redGorge, golden.seed, golden.commands);
      expect(timeline.ok).toBe(true);
      if (!timeline.ok) continue;

      const beforeStepsJson = JSON.stringify(timeline.steps);
      const res = computeMatchAnalytics(redGorge, golden.seed, golden.commands);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;

      const { analytics } = res;
      expect(JSON.stringify(timeline.steps)).toBe(beforeStepsJson);

      const strikeEvents = timeline.events.filter((e): e is StrikeEvent => e.type === "strike");
      const rawTotalLoss = strikeEvents.reduce((sum, e) => sum + e.loss, 0);
      const rawTotalDice = strikeEvents.reduce((sum, e) => sum + e.dice.length, 0);
      const rawTotalHits = strikeEvents.reduce((sum, e) => sum + e.rolledHits, 0);
      const rawTotalKills = strikeEvents.filter((e) => e.targetRemaining === 0).length;

      expect(analytics.reconciliation.totalStrikeLoss).toBe(rawTotalLoss);
      expect(analytics.reconciliation.sumDamageDealt).toBe(rawTotalLoss);
      expect(analytics.reconciliation.sumDamageTaken).toBe(rawTotalLoss);
      expect(analytics.reconciliation.totalDiceRolled).toBe(rawTotalDice);
      expect(analytics.reconciliation.totalRolledHits).toBe(rawTotalHits);

      // Cross-side damage balance: Attackers dealt === Defenders taken and vice versa
      expect(analytics.sides.attacker.damageDealt).toBe(analytics.sides.defender.damageTaken);
      expect(analytics.sides.defender.damageDealt).toBe(analytics.sides.attacker.damageTaken);
      expect(analytics.sides.attacker.kills + analytics.sides.defender.kills).toBe(rawTotalKills);

      // Closed-form expected hits match d6 4+ (50% hit probability) exactly
      expect(analytics.sides.attacker.expectedHits).toBeCloseTo(analytics.sides.attacker.diceRolled * 0.5, 10);
      expect(analytics.sides.defender.expectedHits).toBeCloseTo(analytics.sides.defender.diceRolled * 0.5, 10);

      // Expected damage is strictly finite and non-negative
      expect(analytics.sides.attacker.expectedDamageDealt).toBeGreaterThanOrEqual(0);
      expect(analytics.sides.defender.expectedDamageDealt).toBeGreaterThanOrEqual(0);
      expect(analytics.rounds.length).toBeGreaterThanOrEqual(1);
      expect(analytics.outcome).toEqual(timeline.steps.at(-1)!.state.outcome);
    }
  });

  it("tracks Resonance Starter and Codex v2 workings (Shelter, Fracture, Bridge Memory, Paladin Conduct) & reconciles across all maps", () => {
    for (const scenario of [twinFords, stoneGate, ashenCauseway, redGorgeResonance, twinFordsResonanceV2]) {
      const { commands, state } = simulateFull(scenario, 11);
      const timeline = buildReplayTimeline(scenario, 11, commands);
      expect(timeline.ok).toBe(true);
      if (!timeline.ok) continue;

      const full = computeMatchAnalyticsFromSteps(scenario, timeline.steps);
      const strikes = timeline.events.filter((e): e is StrikeEvent => e.type === "strike");
      const rawLoss = strikes.reduce((s, e) => s + e.loss, 0);

      expect(full.reconciliation.totalStrikeLoss).toBe(rawLoss);
      expect(full.reconciliation.sumDamageDealt).toBe(rawLoss);
      expect(full.reconciliation.sumDamageTaken).toBe(rawLoss);
      expect(full.outcome).toEqual(state.outcome);

      // Step-by-step scrubbing produces monotonic cumulative damage & dice counts
      let prevLoss = 0;
      let prevDice = 0;
      for (let idx = 0; idx < timeline.steps.length; idx++) {
        const snap = computeMatchAnalyticsFromSteps(scenario, timeline.steps, idx);
        expect(snap.ordersAnalyzed).toBe(idx);
        expect(snap.reconciliation.totalStrikeLoss).toBeGreaterThanOrEqual(prevLoss);
        expect(snap.reconciliation.totalDiceRolled).toBeGreaterThanOrEqual(prevDice);
        prevLoss = snap.reconciliation.totalStrikeLoss;
        prevDice = snap.reconciliation.totalDiceRolled;
      }

      if (scenario.resonance?.variantId === "resonance-codex-v2") {
        const totalWorkings =
          full.sides.attacker.sheltersCast +
          full.sides.defender.sheltersCast +
          full.sides.attacker.fracturesCast +
          full.sides.defender.fracturesCast +
          full.sides.attacker.bridgesImprinted +
          full.sides.defender.bridgesImprinted +
          full.sides.attacker.conductsCast +
          full.sides.defender.conductsCast;
        expect(totalWorkings).toBeGreaterThan(0);
        const totalResStars =
          full.sides.attacker.resonanceStarsMitigated + full.sides.defender.resonanceStarsMitigated;
        expect(totalResStars).toBeGreaterThan(0);
      }
    }
  });

  it("rejects invalid seeds and illegal command sequences cleanly", () => {
    expect(computeMatchAnalytics(redGorge, -5, []).ok).toBe(false);
    expect(computeMatchAnalytics(redGorge, 1, [{ type: "invalid" }]).ok).toBe(false);
  });
});
