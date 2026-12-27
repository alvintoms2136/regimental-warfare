import { expect, test } from "vitest";
import campaign from "../../fixtures/campaign.v1.json";
import { chooseNextCommand } from "../../src/ai/policy";
import { musterForTwinFords } from "../../src/engine/campaign";
import { applyCommand } from "../../src/engine/game";
import { createGameState, redGorge, twinFords } from "../../src/engine/scenario";
import type { GameState } from "../../src/engine/types";

const opening = createGameState(redGorge, 1337);

function finish(g1: number, g2: number, battery: number): GameState {
  const strengths: Record<string, number> = { G1: g1, G2: g2, WB: battery };
  const units = opening.units.map(unit => ({
    ...unit, acted: true, strength: strengths[unit.id] ?? unit.strength,
  })).filter(unit => unit.strength > 0);
  return {
    ...opening, units, rngState: 777, round: redGorge.rules.maxRounds, activeSide: "defender",
    outcome: g1 || g2 || battery
      ? { winner: "defender", reason: "hold_signal" }
      : { winner: "attacker", reason: "defenders_routed" },
  };
}

function muster(state: GameState) {
  const result = musterForTwinFords(state);
  if (!result.ok) throw Error(result.error);
  return result;
}

test("muster distinguishes survivors, losses and fresh arrivals across the change of sides", () => {
  const end = finish(9, 0, 4);
  const before = structuredClone({ end, twinFords, campaign });
  const result = muster(end);
  expect(result.roster).toMatchObject([
    { unitId: "N1", regimentId: "west-guard", status: "survivor", strength: 9, recovered: 0 },
    { unitId: "S1", regimentId: "east-guard-replacement", status: "replacement",
      lostRegimentId: "east-guard", remainingStrength: 0, recovered: 0, strength: 8 },
    { unitId: "WB", regimentId: "wand-battery", status: "survivor",
      remainingStrength: 4, recovered: 5, strength: 9 },
    { unitId: "C1", sourceUnitId: null, status: "fresh", strength: 10 },
    { unitId: "FC", sourceUnitId: null, status: "fresh", strength: 10 },
  ]);
  // Verify the original uniform floor-8 contract remains exact when no role override is supplied
  const uniformFloor8 = musterForTwinFords(end, { ...campaign, recoveryFloor: 8, roleRecoveryFloor: {} });
  if (!uniformFloor8.ok) throw Error(uniformFloor8.error);
  expect(uniformFloor8.roster).toMatchObject([
    { unitId: "N1", regimentId: "west-guard", status: "survivor", strength: 9, recovered: 0 },
    { unitId: "S1", regimentId: "east-guard-replacement", status: "replacement",
      lostRegimentId: "east-guard", remainingStrength: 0, recovered: 0, strength: 8 },
    { unitId: "WB", regimentId: "wand-battery", status: "survivor",
      remainingStrength: 4, recovered: 4, strength: 8 },
    { unitId: "C1", sourceUnitId: null, status: "fresh", strength: 10 },
    { unitId: "FC", sourceUnitId: null, status: "fresh", strength: 10 },
  ]);
  const next = createGameState(result.scenario, end.seed);
  expect(next).toMatchObject({ round: 1, rngState: 1337, outcome: null, commandCount: 0 });
  const expected: Record<string, number> = { N1: 9, S1: 8, WB: 9 };
  expect(next.units).toEqual(twinFords.startingUnits.map(u => ({ ...u, strength: expected[u.id] ?? u.strength })));
  expect(muster(end)).toEqual(result);
  expect({ end, twinFords, campaign }).toEqual(before);
});

test("full strength keeps the skirmish deployment and a rout supplies three new identities", () => {
  const full = muster(finish(10, 10, 10));
  expect(full.scenario.startingUnits).toEqual(twinFords.startingUnits);
  const lost = muster(finish(0, 0, 0));
  const replacements = lost.roster.filter(r => r.status === "replacement");
  expect(replacements.map(r => r.lostRegimentId)).toEqual(["west-guard", "east-guard", "wand-battery"]);
  expect(replacements.map(r => [r.unitId, r.strength])).toEqual([["N1", 8], ["S1", 8], ["WB", 9]]);
  expect(replacements.every(r => r.regimentId !== r.lostRegimentId)).toBe(true);
  expect(new Set(lost.roster.map(r => r.regimentId)).size).toBe(5);
});

test("recovery reads the fixture and caps Strength at the destination maximum", () => {
  for (const [floor, expected] of [[6, 6], [12, 10]]) {
    const result = musterForTwinFords(finish(1, 0, 5), { ...campaign, recoveryFloor: floor, roleRecoveryFloor: {} });
    if (!result.ok) throw Error(result.error);
    expect(result.roster.slice(0, 3).map(r => r.strength)).toEqual([expected, expected, expected]);
  }
  expect(musterForTwinFords(finish(1, 0, 5), { ...campaign, roleRecoveryFloor: { battery: 0 } }).ok).toBe(false);
});

test("a matching enemy ID never supplies the new S1 or FC", () => {
  const state = finish(8, 9, 10);
  const units = state.units.map(u => ["S1", "FC"].includes(u.id) ? { ...u, strength: 1 } : u);
  expect(muster({ ...state, units })).toEqual(muster(state));
});

test("refuses unfinished, mismatched and invalid Red Gorge states without mutation", () => {
  const end = finish(9, 0, 4);
  for (const state of [
    opening, { ...opening, outcome: end.outcome }, { ...end, scenarioId: twinFords.scenarioId },
    { ...end, variantId: "resonance" }, { ...end, rulesVersion: "unknown" },
    { ...end, units: [...end.units, end.units[0]] },
    { ...end, units: end.units.map(u => u.id === "G1" ? { ...u, strength: 1.5 } : u) },
  ]) {
    const before = structuredClone(state);
    expect(musterForTwinFords(state).ok).toBe(false);
    expect(state).toEqual(before);
  }
});

test("rejects invalid mappings before producing a partial roster", () => {
  const end = finish(8, 9, 7);
  const before = structuredClone(end);
  const [west, east, battery, relief, commander] = campaign.regiments;
  for (const regiments of [
    [west, { ...east, to: west.to }, battery, relief, commander],
    [west, { ...east, from: west.from }, battery, relief, commander],
    [{ ...west, from: "S1" }, east, battery, relief, commander],
    [{ ...west, to: "WB" }, east, { ...battery, to: "N1" }, relief, commander],
    [west, east, battery, { ...relief, id: west.id }, commander],
    [west, east, battery, { ...relief, id: west.id + "-replacement" }, commander],
    [west, east, battery, relief],
  ]) {
    expect(musterForTwinFords(end, { ...campaign, regiments }).ok).toBe(false);
  }
  expect(musterForTwinFords(end, { ...campaign, recoveryFloor: 0 }).ok).toBe(false);
  expect(end).toEqual(before);
});

test("both standard Red Gorge outcomes lead to a legal Twin Fords opening", () => {
  const winners = new Set<string>();
  for (let seed = 1; seed <= 20; seed++) {
    let state = createGameState(redGorge, seed);
    while (!state.outcome) {
      const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
      const order = chooseNextCommand(state, policy, redGorge);
      if (!order || state.commandCount >= 50) throw Error("No result for seed " + seed);
      const result = applyCommand(redGorge, state, order);
      if (!result.ok) throw Error(result.error);
      state = result.state;
    }
    winners.add(state.outcome.winner);
    const { scenario } = muster(state);
    const deployment = createGameState(scenario, seed);
    const first = chooseNextCommand(deployment, "attacker_standard", scenario);
    if (!first) throw Error("Missing opening for seed " + seed);
    expect(applyCommand(scenario, deployment, first).ok).toBe(true);
  }
  expect(winners).toEqual(new Set(["attacker", "defender"]));
});
