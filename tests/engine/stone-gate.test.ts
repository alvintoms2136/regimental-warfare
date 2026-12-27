import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { musterForTwinFords } from "../../src/engine/campaign";
import { musterForStoneGate } from "../../src/engine/campaignChapter3";
import { previewFlankDeployment } from "../../src/engine/campaignConvoy";
import { applyCommand } from "../../src/engine/game";
import { replayCommands } from "../../src/engine/replay";
import { createGameState, redGorge, stoneGate } from "../../src/engine/scenario";
import type { Command, GameState, Scenario, VictoryReason } from "../../src/engine/types";

function runSweep(scenario: Scenario, seedCount: number) {
  let attackerWins = 0;
  let defenderWins = 0;
  let totalRounds = 0;
  let earlyCaptures = 0;
  let illegalCommands = 0;
  let replayDrift = 0;
  let firstWinSeed: number | null = null;
  let firstLossSeed: number | null = null;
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
    let guard = 0;
    while (!state.outcome && guard < 240) {
      const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
      const order = chooseNextCommand(state, policy, scenario);
      if (!order) {
        illegalCommands++;
        break;
      }
      const next = applyCommand(scenario, state, order);
      if (!next.ok) {
        illegalCommands++;
        break;
      }
      commands.push(order);
      state = next.state;
      guard++;
    }
    if (!state.outcome) throw new Error(`Seed ${seed} did not terminate`);
    if (state.round === 1 && state.outcome.reason === "tower_captured") earlyCaptures++;
    outcomes[state.outcome.reason]++;
    totalRounds += state.round;
    if (state.outcome.winner === "attacker") {
      attackerWins++;
      if (firstWinSeed === null) firstWinSeed = seed;
    } else {
      defenderWins++;
      if (firstLossSeed === null) firstLossSeed = seed;
    }
    const replayed = replayCommands(scenario, seed, commands);
    if (!replayed.ok || JSON.stringify(replayed.state) !== JSON.stringify(state)) {
      replayDrift++;
    }
  }

  return {
    seeds: seedCount,
    attackerWins,
    defenderWins,
    attackerWinRate: Number((attackerWins / seedCount).toFixed(4)),
    avgRounds: Number((totalRounds / seedCount).toFixed(2)),
    outcomes,
    earlyCaptures,
    illegalCommands,
    replayDrift,
    firstWinSeed,
    firstLossSeed,
  };
}

function makeTerminalRedGorge(g1: number, g2: number, wb: number): GameState {
  const base = createGameState(redGorge, 1337);
  const str: Record<string, number> = { G1: g1, G2: g2, WB: wb };
  const units = base.units
    .map((u) => ({ ...u, acted: true, strength: str[u.id] ?? u.strength }))
    .filter((u) => u.strength > 0);
  return {
    ...base,
    units,
    round: redGorge.rules.maxRounds,
    activeSide: "defender",
    outcome: g1 || g2 || wb
      ? { winner: "defender", reason: "hold_signal" }
      : { winner: "attacker", reason: "defenders_routed" },
  };
}

describe("CARD-30 third battlefield (The Stone Gate)", () => {
  it("keeps campaignChapter3 pure under src/engine/ with zero React, DOM, UI or AI imports", () => {
    const source = readFileSync("src/engine/campaignChapter3.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
  });

  it("loads The Stone Gate fixture with distinct highland geometry and valid starting units", () => {
    expect(stoneGate.scenarioId).toBe("stone-gate");
    expect(stoneGate.rows).toBe(9);
    expect(stoneGate.cols).toBe(11);
    expect(stoneGate.riverLine).toBeNull();
    expect(stoneGate.rules.towerHex).toBe("J5");
    expect(stoneGate.terrainTypes.tower.label).toBe("Gate Keep");
    expect(stoneGate.startingUnits.filter((u) => u.side === "attacker").map((u) => u.id)).toEqual([
      "N1", "C1", "S1", "FC", "WB",
    ]);
    expect(stoneGate.startingUnits.filter((u) => u.side === "defender").length).toBeGreaterThanOrEqual(4);
  });

  it("passes 200-seed deterministic standard AI sweep on fresh and post-rout carryover rosters with seeded win and loss paths", () => {
    const freshReport = runSweep(stoneGate, 200);
    console.log("Stone Gate fresh 200-seed report:", JSON.stringify(freshReport));
    expect(freshReport.illegalCommands).toBe(0);
    expect(freshReport.replayDrift).toBe(0);
    expect(freshReport.earlyCaptures).toBe(0);
    expect(freshReport.firstWinSeed).not.toBeNull();
    expect(freshReport.firstLossSeed).not.toBeNull();
    expect(freshReport.attackerWinRate).toBeGreaterThanOrEqual(0.35);
    expect(freshReport.attackerWinRate).toBeLessThanOrEqual(0.65);

    // Also measure worst legal post-Twin-Fords-rout carryover muster (8/8/8/8/9)
    const musteredRg = musterForTwinFords(makeTerminalRedGorge(0, 0, 0));
    if (!musteredRg.ok) throw new Error(musteredRg.error);
    const deployed = previewFlankDeployment(musteredRg.roster, "rescue_families", "west-guard", "north");
    if (!deployed.ok) throw new Error(deployed.error);
    const baseTf = createGameState(deployed.deployment.scenario, 1337);
    const tfTotalRout: GameState = {
      ...baseTf,
      units: baseTf.units.filter((u) => u.side === "defender"),
      outcome: { winner: "defender", reason: "commander_broken" },
    };
    const worstStoneGate = musterForStoneGate(tfTotalRout, deployed.deployment);
    expect(worstStoneGate.ok).toBe(true);
    if (!worstStoneGate.ok) return;
    const worstReport = runSweep(worstStoneGate.scenario, 200);
    console.log("Stone Gate worst-carryover 200-seed report:", JSON.stringify(worstReport));
    expect(worstReport.illegalCommands).toBe(0);
    expect(worstReport.replayDrift).toBe(0);
    expect(worstReport.earlyCaptures).toBe(0);
    expect(worstReport.firstWinSeed).not.toBeNull();
    expect(worstReport.firstLossSeed).not.toBeNull();
  });

  it("produces a legal Stone Gate opening after every supported Twin Fords terminal outcome and rejects unfinished states", () => {
    const musteredRg = musterForTwinFords(makeTerminalRedGorge(9, 0, 4));
    expect(musteredRg.ok).toBe(true);
    if (!musteredRg.ok) return;
    const deployed = previewFlankDeployment(musteredRg.roster, "keep_cart", "west-guard", "north");
    expect(deployed.ok).toBe(true);
    if (!deployed.ok) return;

    const baseTf = createGameState(deployed.deployment.scenario, 1337);
    // Unfinished Twin Fords must be rejected cleanly
    expect(musterForStoneGate(baseTf, deployed.deployment).ok).toBe(false);

    // 1. tower_captured (Attacker win, N1 on J5)
    const tfCaptured: GameState = {
      ...baseTf,
      tower: { ...baseTf.tower, remainingPoints: 0, capturerUnitId: "N1" },
      outcome: { winner: "attacker", reason: "tower_captured" },
    };
    // 2. defenders_routed (Attacker win, S1 lost in battle)
    const tfRouted: GameState = {
      ...baseTf,
      units: baseTf.units.filter((u) => u.side === "attacker" && u.id !== "S1"),
      outcome: { winner: "attacker", reason: "defenders_routed" },
    };
    // 3. commander_broken (Defender win, FC fell!)
    const tfCommanderBroken: GameState = {
      ...baseTf,
      units: baseTf.units.filter((u) => u.id !== "FC"),
      outcome: { winner: "defender", reason: "commander_broken" },
    };
    // 4. hold_signal (Defender win, Round 8 end, N1 wounded to 3)
    const tfHold: GameState = {
      ...baseTf,
      round: deployed.deployment.scenario.rules.maxRounds,
      activeSide: "defender",
      units: baseTf.units.map((u) => (u.id === "N1" ? { ...u, strength: 3 } : u)),
      outcome: { winner: "defender", reason: "hold_signal" },
    };
    // 5. total rout (Defender win via commander_broken with all 5 attackers gone)
    const tfTotalRout: GameState = {
      ...baseTf,
      units: baseTf.units.filter((u) => u.side === "defender"),
      outcome: { winner: "defender", reason: "commander_broken" },
    };

    for (const [label, tfState] of [
      ["tower_captured", tfCaptured],
      ["defenders_routed", tfRouted],
      ["commander_broken", tfCommanderBroken],
      ["hold_signal", tfHold],
      ["total_rout", tfTotalRout],
    ] as const) {
      const res = musterForStoneGate(tfState, deployed.deployment);
      expect(res.ok, `${label} should produce legal Stone Gate muster`).toBe(true);
      if (!res.ok) continue;
      expect(res.roster.length).toBe(5);
      const opening = createGameState(res.scenario, 1337);
      const firstOrder = chooseNextCommand(opening, "attacker_standard", res.scenario);
      expect(firstOrder, `${label} should have legal opening order`).not.toBeNull();
      const applied = applyCommand(res.scenario, opening, firstOrder!);
      expect(applied.ok, `${label} first order should succeed`).toBe(true);
    }

    // Specifically confirm commander_broken raises a replacement Field Commander at commander floor 9
    const cmdRes = musterForStoneGate(tfCommanderBroken, deployed.deployment);
    expect(cmdRes.ok).toBe(true);
    if (cmdRes.ok) {
      const fcEntry = cmdRes.roster.find((r) => r.unitId === "FC")!;
      expect(fcEntry.status).toBe("replacement");
      expect(fcEntry.regimentId).toBe("field-commander-replacement");
      expect(fcEntry.lostRegimentId).toBe("field-commander");
      expect(fcEntry.strength).toBe(9);
    }
  });
});
