import { expect, test } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { applyCommand } from "../../src/engine/game";
import { reachableHexes } from "../../src/engine/movement";
import { exportSave, importSave, replayCommands } from "../../src/engine/replay";
import { createGameState, redGorge, scenarios, twinFords } from "../../src/engine/scenario";
import type { Command } from "../../src/engine/types";
import { advanceSoloTurn, playOrder, startMatch } from "../../src/ui/match";

const end = { type: "end_turn" } as const;

test("Twin Fords deploys both flanks within a march of their respective crossings", () => {
  const state = createGameState(twinFords, 1337);
  expect(twinFords.cells).toHaveLength(99);
  expect(twinFords.riverLine).toEqual({ axis: "col", index: 5 });
  expect(twinFords.roles).toEqual(redGorge.roles);
  expect(twinFords.rules.combat).toEqual(redGorge.rules.combat);
  expect(state.tower.hex).toBe("J5");
  expect(state.units).toHaveLength(9);
  for (const [id, bridge] of [["N1", "F3"], ["S1", "F7"]]) {
    const routes = reachableHexes(twinFords, state, id);
    expect(routes.find(move => move.hex === bridge)?.cost).toBe(3);
    expect(routes.flatMap(move => move.path).some(hex => twinFords.cellsById[hex]?.terrain === "river")).toBe(false);
  }
});

test("solo turns resume exactly once and reject a human order during a saved AI turn", () => {
  const game = startMatch("solo_attacker", 1337, twinFords);
  if (!game.ok) throw Error(game.error);
  expect(game.match.commands).toEqual([]);
  const first = playOrder(game.match, { type: "unit_action", unitId: "S1", path: ["C7","D7","E7","F7"], action: "wait" });
  if (!first.ok) throw Error(first.error);
  const saved = exportSave(twinFords, 1337, "solo_attacker", [...first.match.commands, end]);
  const loaded = importSave(scenarios, saved);
  if (!loaded.ok) throw Error(loaded.error);
  const pending = { ...loaded, commands: loaded.save.commands, mode: loaded.save.mode };
  expect(playOrder(pending, end).ok).toBe(false);
  const next = playOrder(first.match, end);
  const resumed = advanceSoloTurn(pending);
  if (!resumed.ok || !next.ok) throw Error("Expected the Defender to complete its turn");
  expect(resumed.match.commands).toEqual(next.match.commands);
  expect(resumed.match.state).toEqual(next.match.state);
  expect(resumed.match.state).toMatchObject({ round: 2, activeSide: "attacker" });
  expect(resumed.match.events.some(event => event.type === "strike" && event.targetUnitId === "S1")).toBe(true);
  expect(importSave(redGorge, saved).ok).toBe(false);
  expect(importSave(scenarios, saved.replace("solo_attacker", "solo_defender")).ok).toBe(false);
  expect(importSave(scenarios, saved.replace("twin-fords", "unknown")).ok).toBe(false);
});

test("eight passes concede the East Fort to the defenders", () => {
  let game = startMatch("solo_attacker", 1337, twinFords);
  for (let round = 1; round <= 8; round++) {
    if (!game.ok) throw Error(game.error);
    expect(game.match.state.outcome).toBeNull();
    game = playOrder(game.match, end);
  }
  if (!game.ok) throw Error(game.error);
  expect(game.match.state.outcome).toEqual({ winner: "defender", reason: "hold_signal" });
});

test("both armies can win across 200 legal Twin Fords matches with deterministic replay", { timeout: 60_000 }, () => {
  const wins = { defender: 0, attacker: 0 };
  for (let seed = 1; seed <= 200; seed++) {
    let state = createGameState(twinFords, seed);
    const commands: Command[] = [];
    const limit = twinFords.rules.maxRounds * (state.units.length + 2);
    while (!state.outcome) {
      const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
      const command = chooseNextCommand(state, policy, twinFords);
      if (!command || commands.length >= limit) throw Error(`No result at seed ${seed}`);
      const result = applyCommand(twinFords, state, command);
      if (!result.ok) throw Error(`Seed ${seed}: ${result.error}`);
      commands.push(command);
      state = result.state;
    }
    wins[state.outcome.winner]++;
    const replay = replayCommands(twinFords, seed, commands);
    if (!replay.ok) throw Error(replay.error);
    expect(replay.state).toEqual(state);
  }
  console.log("Twin Fords scripted wins", wins);
  expect(wins.attacker).toBeGreaterThan(0);
  expect(wins.defender).toBeGreaterThan(0);
});
