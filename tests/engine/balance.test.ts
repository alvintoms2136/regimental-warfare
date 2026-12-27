import { expect, test } from "vitest";
import fixture from "../../fixtures/red-gorge.v1.json";
import { chooseNextCommand } from "../../src/ai/policy";
import type { Policy } from "../../src/ai/policy";
import { applyCommand } from "../../src/engine/game";
import { replayCommands } from "../../src/engine/replay";
import { createGameState, redGorge } from "../../src/engine/scenario";
import type { Command, GameEvent, VictoryReason } from "../../src/engine/types";

const guardrails = fixture.referenceOracles.balanceInvariants;

function play(seed: number, attacker: Policy) {
  let state = createGameState(redGorge, seed);
  const commands: Command[] = [];
  const events: GameEvent[] = [];
  let earlyCaptures = 0;
  let earlyBatteryHits = 0;
  const maxOrders = redGorge.rules.maxRounds * (redGorge.startingUnits.length + 2);
  while (!state.outcome) {
    const command = chooseNextCommand(state, state.activeSide === "attacker" ? attacker : "defender_standard");
    if (!command || commands.length >= maxOrders) throw new Error(`Seed ${seed}: match did not finish`);
    const result = applyCommand(redGorge, state, command);
    if (!result.ok) throw new Error(`Seed ${seed}, order ${commands.length + 1}: ${result.error}`);
    if (state.round === 1 && state.activeSide === "attacker") {
      earlyCaptures += result.events.filter((event) => event.type === "tower_captured_progress").length;
      earlyBatteryHits += result.events.filter((event) =>
        event.type === "strike" && event.targetUnitId === "WB" && !event.retaliation).length;
    }
    state = result.state;
    commands.push(command);
    events.push(...result.events);
  }
  return { state, commands, events, earlyCaptures, earlyBatteryHits, outcome: state.outcome };
}

function sweep(policy: Policy) {
  const outcomes: Partial<Record<VictoryReason, number>> = {};
  let attackerWins = 0;
  let earlyCaptures = 0;
  let earlyBatteryHits = 0;
  let rounds = 0;
  for (let seed = 1; seed <= guardrails.seeds; seed++) {
    const game = play(seed, policy);
    earlyCaptures += game.earlyCaptures;
    earlyBatteryHits += game.earlyBatteryHits;
    rounds += game.state.round;
    if (game.outcome.winner === "attacker") attackerWins++;
    const reason = game.outcome.reason;
    outcomes[reason] = (outcomes[reason] ?? 0) + 1;
  }
  return { attackerWins, earlyCaptures, earlyBatteryHits, rounds, outcomes };
}

test("scripted play replays without state or event drift", () => {
  const game = play(1337, "attacker_standard");
  const replay = replayCommands(redGorge, 1337, game.commands);
  if (!replay.ok) throw new Error(replay.error);
  expect(JSON.stringify(replay.state)).toBe(JSON.stringify(game.state));
  expect(JSON.stringify(replay.events)).toBe(JSON.stringify(game.events));
  expect(play(1337, "attacker_standard").commands).toEqual(game.commands);
  const hiding = play(1337, "attacker_hide_fc");
  expect(hiding.commands.some((command) => command.type === "unit_action" && command.unitId === "FC")).toBe(false);
});

test("both 200-seed sweeps uphold the fixture balance gate", { timeout: 60_000 }, () => {
  const standard = sweep("attacker_standard");
  const hiding = sweep("attacker_hide_fc");
  const rates = {
    standard: standard.attackerWins / guardrails.seeds,
    hiding: hiding.attackerWins / guardrails.seeds,
    drop: (standard.attackerWins - hiding.attackerWins) / guardrails.seeds,
  };
  const evidence = JSON.stringify({ standard, hiding, rates });
  console.log(evidence);
  const [min, max] = guardrails.standardVsStandardAttackerWinRate;
  expect(rates.standard, evidence).toBeGreaterThanOrEqual(min);
  expect(rates.standard, evidence).toBeLessThanOrEqual(max);
  expect(rates.drop, evidence).toBeGreaterThanOrEqual(guardrails.hideFcWinRateDropMin);
  if (!guardrails.turn1TowerCaptureAllowed) {
    expect(standard.earlyCaptures + hiding.earlyCaptures, evidence).toBe(0);
  }
  if (!guardrails.turn1WbHitAllowed) {
    expect(standard.earlyBatteryHits + hiding.earlyBatteryHits, evidence).toBe(0);
  }
});
