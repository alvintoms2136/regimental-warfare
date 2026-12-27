import { expect, test } from "vitest";
import resonanceFixture from "../../fixtures/resonance-variant.v1.json";
import { chooseNextCommand } from "../../src/ai/policy";
import type { Policy } from "../../src/ai/policy";
import { applyCommand, forecastAttack, forecastShelter } from "../../src/engine/game";
import { replayCommands } from "../../src/engine/replay";
import { redGorgeResonance } from "../../src/engine/resonance";
import { createGameState } from "../../src/engine/scenario";
import type { Command, GameEvent, VictoryReason } from "../../src/engine/types";

const guardrails = resonanceFixture.referenceOracles.balanceInvariants;

function play(seed: number, attacker: Policy) {
  let state = createGameState(redGorgeResonance, seed);
  const commands: Command[] = [];
  const events: GameEvent[] = [];
  let earlyCaptures = 0;
  let earlyBatteryHits = 0;
  let usedShelter = false;
  let usedFracture = false;
  const maxOrders = redGorgeResonance.rules.maxRounds * (redGorgeResonance.startingUnits.length + 2);

  while (!state.outcome) {
    const command = chooseNextCommand(
      state,
      state.activeSide === "attacker" ? attacker : "defender_standard",
      redGorgeResonance,
    );
    if (!command || commands.length >= maxOrders) {
      throw new Error(`Resonance seed ${seed}: match did not finish`);
    }
    const rngBefore = state.rngState;
    if (command.type === "unit_action" && (command.action === "attack" || command.action === "fracture")) {
      const preview = forecastAttack(redGorgeResonance, state, command);
      if (!preview.ok) throw new Error(`Resonance seed ${seed}: illegal preview ${preview.error}`);
      if (state.rngState !== rngBefore) throw new Error(`Resonance seed ${seed}: forecast mutated RNG`);
    }
    if (command.type === "unit_action" && command.action === "shelter") {
      const preview = forecastShelter(redGorgeResonance, state, command);
      if (!preview.ok) throw new Error(`Resonance seed ${seed}: illegal shelter preview ${preview.error}`);
      if (state.rngState !== rngBefore) throw new Error(`Resonance seed ${seed}: shelter forecast mutated RNG`);
    }
    const result = applyCommand(redGorgeResonance, state, command);
    if (!result.ok) {
      throw new Error(`Resonance seed ${seed}, order ${commands.length + 1}: ${result.error}`);
    }
    if (state.round === 1 && state.activeSide === "attacker") {
      earlyCaptures += result.events.filter((event) => event.type === "tower_captured_progress").length;
      earlyBatteryHits += result.events.filter((event) =>
        event.type === "strike" && event.targetUnitId === "WB" && !event.retaliation).length;
    }
    if (result.events.some((event) => event.type === "unit_sheltered")) usedShelter = true;
    if (result.events.some((event) => event.type === "unit_fractured")) usedFracture = true;
    state = result.state;
    commands.push(command);
    events.push(...result.events);
  }
  return {
    state,
    commands,
    events,
    earlyCaptures,
    earlyBatteryHits,
    usedShelter,
    usedFracture,
    outcome: state.outcome,
  };
}

function sweep(policy: Policy) {
  const outcomes: Partial<Record<VictoryReason, number>> = {};
  let attackerWins = 0;
  let earlyCaptures = 0;
  let earlyBatteryHits = 0;
  let shelterMatches = 0;
  let fractureMatches = 0;
  let rounds = 0;
  for (let seed = 1; seed <= guardrails.seeds; seed++) {
    const game = play(seed, policy);
    earlyCaptures += game.earlyCaptures;
    earlyBatteryHits += game.earlyBatteryHits;
    if (game.usedShelter) shelterMatches++;
    if (game.usedFracture) fractureMatches++;
    rounds += game.state.round;
    if (game.outcome.winner === "attacker") attackerWins++;
    const reason = game.outcome.reason;
    outcomes[reason] = (outcomes[reason] ?? 0) + 1;
  }
  return {
    attackerWins,
    earlyCaptures,
    earlyBatteryHits,
    shelterMatches,
    fractureMatches,
    rounds,
    outcomes,
  };
}

test("resonance scripted play replays deterministically without state or event drift", () => {
  const game = play(1337, "attacker_standard");
  const replay = replayCommands(redGorgeResonance, 1337, game.commands);
  if (!replay.ok) throw new Error(replay.error);
  expect(JSON.stringify(replay.state)).toBe(JSON.stringify(game.state));
  expect(JSON.stringify(replay.events)).toBe(JSON.stringify(game.events));
  expect(play(1337, "attacker_standard").commands).toEqual(game.commands);
  const hiding = play(1337, "attacker_hide_fc");
  expect(hiding.commands.some((command) => command.type === "unit_action" && command.unitId === "FC")).toBe(false);
});

test("resonance 200-seed sweeps uphold the variant balance gate", { timeout: 60_000 }, () => {
  const standard = sweep("attacker_standard");
  const hiding = sweep("attacker_hide_fc");
  const rates = {
    standard: standard.attackerWins / guardrails.seeds,
    hiding: hiding.attackerWins / guardrails.seeds,
    drop: (standard.attackerWins - hiding.attackerWins) / guardrails.seeds,
    shelterShare: standard.shelterMatches / guardrails.seeds,
    fractureShare: standard.fractureMatches / guardrails.seeds,
  };
  const evidence = JSON.stringify({ standard, hiding, rates });
  console.log(evidence);
  const [min, max] = guardrails.standardVsStandardAttackerWinRate;
  expect(rates.standard, evidence).toBeGreaterThanOrEqual(min);
  expect(rates.standard, evidence).toBeLessThanOrEqual(max);
  expect(rates.drop, evidence).toBeGreaterThanOrEqual(guardrails.hideFcWinRateDropMin);
  expect(rates.shelterShare, evidence).toBeGreaterThanOrEqual(guardrails.minMatchShareWithShelter);
  expect(rates.fractureShare, evidence).toBeGreaterThanOrEqual(guardrails.minMatchShareWithFracture);
  if (!guardrails.turn1TowerCaptureAllowed) {
    expect(standard.earlyCaptures + hiding.earlyCaptures, evidence).toBe(0);
  }
  if (!guardrails.turn1WbHitAllowed) {
    expect(standard.earlyBatteryHits + hiding.earlyBatteryHits, evidence).toBe(0);
  }
});

test("G2 self-shelters on D2 instead of stepping onto open plain D3", () => {
  const opening = createGameState(redGorgeResonance, 1337);
  // Advance until Defender Turn 1 under standard Resonance play.
  let state = opening;
  while (state.activeSide === "attacker") {
    const cmd = chooseNextCommand(state, "attacker_standard", redGorgeResonance)!;
    const res = applyCommand(redGorgeResonance, state, cmd);
    if (!res.ok) throw new Error(res.error);
    state = res.state;
  }
  const wbCmd = chooseNextCommand(state, "defender_standard", redGorgeResonance)!;
  const afterWb = applyCommand(redGorgeResonance, state, wbCmd);
  if (!afterWb.ok) throw new Error(afterWb.error);
  const g1Cmd = chooseNextCommand(afterWb.state, "defender_standard", redGorgeResonance)!;
  const afterG1 = applyCommand(redGorgeResonance, afterWb.state, g1Cmd);
  if (!afterG1.ok) throw new Error(afterG1.error);
  const g2Cmd = chooseNextCommand(afterG1.state, "defender_standard", redGorgeResonance)!;
  expect(g2Cmd).toEqual({
    type: "unit_action",
    action: "shelter",
    unitId: "G2",
    path: ["E3", "D2"],
    targetUnitId: "G2",
  });
});

test("attacker infantry prioritizes Tower capture over Shelter Chord", () => {
  const opening = createGameState(redGorgeResonance, 1337);
  // Place S1 adjacent to D2 and FC inside WB range; S1 must capture rather than shelter FC.
  const units = opening.units.map((unit) => {
    if (unit.id === "G1") return { ...unit, hex: "A1" };
    if (unit.id === "G2") return { ...unit, hex: "F1" };
    if (unit.id === "S1") return { ...unit, hex: "D3", readiness: "tuned" as const };
    if (unit.id === "FC") return { ...unit, hex: "D5", acted: true };
    if (unit.id === "SC") return { ...unit, acted: true };
    if (unit.id === "B1") return { ...unit, acted: true };
    if (unit.id === "S2") return { ...unit, acted: true };
    return unit;
  });
  const state = { ...opening, units };
  const cmd = chooseNextCommand(state, "attacker_standard", redGorgeResonance);
  expect(cmd).toEqual({
    type: "unit_action",
    action: "capture",
    unitId: "S1",
    path: ["D3", "D2"],
  });
});

test("tuned battery prefers Fracture Note over ordinary attack when EV improves", () => {
  const opening = createGameState(redGorgeResonance, 1337);
  const units = opening.units.map((unit) => {
    if (unit.id === "WB") return { ...unit, hex: "B2", readiness: "tuned" as const };
    if (unit.id === "S1") return { ...unit, hex: "D2", strength: 8 };
    if (unit.id === "B1") return { ...unit, hex: "C9" };
    if (unit.id === "FC") return { ...unit, hex: "F9" };
    if (unit.id === "S2") return { ...unit, hex: "E9" };
    if (unit.id === "SC") return { ...unit, hex: "D9" };
    return unit;
  });
  const state = {
    ...opening,
    activeSide: "defender" as const,
    tower: { ...opening.tower, remainingPoints: 12, capturerUnitId: "S1" },
    units,
  };
  const cmd = chooseNextCommand(state, "defender_standard", redGorgeResonance);
  expect(cmd).toEqual({
    type: "unit_action",
    action: "fracture",
    unitId: "WB",
    path: ["B2"],
    targetUnitId: "S1",
  });
});

test("neutral battery on Ridge tunes instead of firing a low-value shot", () => {
  const opening = createGameState(redGorgeResonance, 1337);
  const units = opening.units.map((unit) => {
    if (unit.id === "WB") return { ...unit, hex: "B2", strength: 5, readiness: "neutral" as const };
    if (unit.id === "S1") return { ...unit, hex: "D3", strength: 8 };
    if (unit.id === "B1") return { ...unit, hex: "C9" };
    if (unit.id === "FC") return { ...unit, hex: "F9" };
    if (unit.id === "S2") return { ...unit, hex: "E9" };
    if (unit.id === "SC") return { ...unit, hex: "D9" };
    return unit;
  });
  // Place S1 in C4 woods (2* cover, not capturer/FC) so WB(5) on B2 Ridge prefers tuning over firing a low-value shot.
  const tunedUnits = units.map((unit) => {
    if (unit.id === "S1") return { ...unit, hex: "C4", strength: 8 };
    if (unit.id === "G1") return { ...unit, hex: "A1" };
    return unit;
  });
  const state = { ...opening, activeSide: "defender" as const, units: tunedUnits };
  const cmd = chooseNextCommand(state, "defender_standard", redGorgeResonance);
  expect(cmd).toEqual({
    type: "unit_action",
    action: "wait",
    unitId: "WB",
    path: ["B2"],
  });
});
