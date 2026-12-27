import { expect, test } from "vitest";
import campaign from "../../fixtures/campaign.v1.json";
import { chooseNextCommand } from "../../src/ai/policy";
import { musterForTwinFords } from "../../src/engine/campaign";
import type { CampaignMusterPlan } from "../../src/engine/campaign";
import { applyCommand } from "../../src/engine/game";
import { replayCommands } from "../../src/engine/replay";
import { createGameState, redGorge, twinFords } from "../../src/engine/scenario";
import type { Command, GameState, Scenario, VictoryReason } from "../../src/engine/types";

interface SweepSummary {
  readonly label: string;
  readonly strengths: Readonly<Record<string, number>>;
  readonly seeds: number;
  readonly attackerWins: number;
  readonly defenderWins: number;
  readonly attackerWinRate: number;
  readonly avgRounds: number;
  readonly outcomes: Readonly<Record<VictoryReason, number>>;
  readonly illegalCommands: number;
  readonly replayDrift: number;
  readonly winBySeed: readonly boolean[];
}

function terminalRedGorge(g1: number, g2: number, wb: number): GameState {
  const opening = createGameState(redGorge, 1337);
  const strengths: Record<string, number> = { G1: g1, G2: g2, WB: wb };
  const units = opening.units
    .map((unit) => ({ ...unit, acted: true, strength: strengths[unit.id] ?? unit.strength }))
    .filter((unit) => unit.strength > 0);
  return {
    ...opening,
    units,
    round: redGorge.rules.maxRounds,
    activeSide: "defender",
    outcome: g1 || g2 || wb
      ? { winner: "defender", reason: "hold_signal" }
      : { winner: "attacker", reason: "defenders_routed" },
  };
}

function deriveScenario(g1: number, g2: number, wb: number, plan: CampaignMusterPlan = campaign): Scenario {
  const mustered = musterForTwinFords(terminalRedGorge(g1, g2, wb), plan);
  if (!mustered.ok) throw new Error(mustered.error);
  return mustered.scenario;
}

function sweepScenario(label: string, scenario: Scenario, seedCount = 200): SweepSummary {
  let attackerWins = 0;
  let defenderWins = 0;
  let totalRounds = 0;
  let illegalCommands = 0;
  let replayDrift = 0;
  const winBySeed: boolean[] = [];
  const outcomes: Record<VictoryReason, number> = {
    tower_captured: 0,
    commander_broken: 0,
    defenders_routed: 0,
    attackers_routed: 0,
    hold_signal: 0,
  };

  for (let seed = 1; seed <= seedCount; seed++) {
    let state = createGameState(scenario, seed);
    const commands: Command[] = [];
    const allEvents = [];
    const limit = scenario.rules.maxRounds * (state.units.length + 3);

    while (!state.outcome) {
      const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
      const command = chooseNextCommand(state, policy, scenario);
      if (!command || commands.length >= limit) {
        illegalCommands++;
        throw new Error(`${label} did not finish on seed ${seed}`);
      }
      const applied = applyCommand(scenario, state, command);
      if (!applied.ok) {
        illegalCommands++;
        throw new Error(`${label} illegal command on seed ${seed}: ${applied.error}`);
      }
      commands.push(command);
      allEvents.push(...applied.events);
      state = applied.state;
    }

    const won = state.outcome.winner === "attacker";
    if (won) attackerWins++;
    else defenderWins++;
    winBySeed.push(won);
    totalRounds += state.round;
    outcomes[state.outcome.reason]++;

    const replayed = replayCommands(scenario, seed, commands);
    if (
      !replayed.ok ||
      JSON.stringify(replayed.state) !== JSON.stringify(state) ||
      JSON.stringify(replayed.events) !== JSON.stringify(allEvents)
    ) {
      replayDrift++;
    }
  }

  const strengths = Object.fromEntries(
    scenario.startingUnits
      .filter((u) => u.side === "attacker")
      .map((u) => [u.id, u.strength]),
  );

  return {
    label,
    strengths,
    seeds: seedCount,
    attackerWins,
    defenderWins,
    attackerWinRate: attackerWins / seedCount,
    avgRounds: Number((totalRounds / seedCount).toFixed(2)),
    outcomes,
    illegalCommands,
    replayDrift,
    winBySeed,
  };
}

function comparePaired(baseline: SweepSummary, candidate: SweepSummary) {
  let winToLoss = 0;
  let lossToWin = 0;
  for (let i = 0; i < baseline.seeds; i++) {
    if (baseline.winBySeed[i] && !candidate.winBySeed[i]) winToLoss++;
    if (!baseline.winBySeed[i] && candidate.winBySeed[i]) lossToWin++;
  }
  const diffPp = Number(((candidate.attackerWinRate - baseline.attackerWinRate) * 100).toFixed(1));
  return { diffPp, winToLoss, lossToWin };
}

test("CARD-22 paired 200-seed carryover balance holds within 10 pp after provisional battery recovery floor tuning", { timeout: 60_000 }, () => {
  const freshScenario = deriveScenario(10, 10, 10);
  expect(freshScenario.startingUnits).toEqual(twinFords.startingUnits);

  const beforePlan: CampaignMusterPlan = { ...campaign, recoveryFloor: 8, roleRecoveryFloor: {} };
  const fresh = sweepScenario("fresh", freshScenario);

  // Pre-tuning uniform floor 8 (retained before-evidence)
  const beforeWorked = sweepScenario("before_worked_9_0_4", deriveScenario(9, 0, 4, beforePlan));
  const beforeWorst = sweepScenario("before_worst_0_0_0", deriveScenario(0, 0, 0, beforePlan));

  // Tuned campaign fixture (infantry floor 8, battery floor 9)
  const afterWorked = sweepScenario("after_worked_9_0_4", deriveScenario(9, 0, 4, campaign));
  const afterWorst = sweepScenario("after_worst_0_0_0", deriveScenario(0, 0, 0, campaign));

  const report = {
    fresh: { ...fresh, winBySeed: undefined },
    beforeUniformFloor8: {
      worked: { ...beforeWorked, winBySeed: undefined, pairedVsFresh: comparePaired(fresh, beforeWorked) },
      worst: { ...beforeWorst, winBySeed: undefined, pairedVsFresh: comparePaired(fresh, beforeWorst) },
    },
    afterBatteryFloor9: {
      worked: { ...afterWorked, winBySeed: undefined, pairedVsFresh: comparePaired(fresh, afterWorked) },
      worst: { ...afterWorst, winBySeed: undefined, pairedVsFresh: comparePaired(fresh, afterWorst) },
    },
  };
  console.log(JSON.stringify(report, null, 2));

  for (const summary of [fresh, beforeWorked, beforeWorst, afterWorked, afterWorst]) {
    expect(summary.illegalCommands).toBe(0);
    expect(summary.replayDrift).toBe(0);
    expect(summary.attackerWins).toBeGreaterThan(0);
    expect(summary.defenderWins).toBeGreaterThan(0);
  }

  // Verify the single-parameter provisional tuning keeps paired win-rate drops within 10 pp
  expect(report.afterBatteryFloor9.worked.pairedVsFresh.diffPp).toBeGreaterThanOrEqual(-10);
  expect(report.afterBatteryFloor9.worst.pairedVsFresh.diffPp).toBeGreaterThanOrEqual(-10);
  // Confirm skirmish fresh baseline remains unchanged at 97/200
  expect(fresh.attackerWins).toBe(97);
});
