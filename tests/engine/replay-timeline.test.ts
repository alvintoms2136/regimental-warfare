import { describe, expect, it } from "vitest";
import replays from "../../fixtures/replays/red-gorge.v1.json" with { type: "json" };
import { chooseNextCommand } from "../../src/ai/policy";
import { stoneGateResonance } from "../../src/engine/campaignResonanceChapter";
import { applyCommand } from "../../src/engine/game";
import { buildReplayTimeline, replayCommands } from "../../src/engine/replay";
import { redGorgeResonance } from "../../src/engine/resonance";
import { createGameState, redGorge, stoneGate, twinFords } from "../../src/engine/scenario";
import type { Command, Scenario } from "../../src/engine/types";

function recordMatch(scenario: Scenario, seed: number, maxOrders = 24) {
  let state = createGameState(scenario, seed);
  const commands: Command[] = [];
  for (let i = 0; i < maxOrders && !state.outcome; i++) {
    const cmd = chooseNextCommand(state, `${state.activeSide}_standard`, scenario)!;
    const next = applyCommand(scenario, state, cmd);
    if (!next.ok) throw new Error(next.error);
    commands.push(cmd);
    state = next.state;
  }
  return { commands, state };
}

describe("CARD-43 deterministic replay timeline builder (buildReplayTimeline)", () => {
  it("reconstructs step-by-step states matching replayCommands across all four Red Gorge golden outcomes", () => {
    for (const golden of replays) {
      const timeline = buildReplayTimeline(redGorge, golden.seed, golden.commands);
      expect(timeline.ok).toBe(true);
      if (!timeline.ok) continue;

      const full = replayCommands(redGorge, golden.seed, golden.commands);
      expect(full.ok).toBe(true);
      if (!full.ok) continue;

      expect(timeline.steps).toHaveLength(golden.commands.length + 1);
      expect(timeline.steps[0]!.index).toBe(0);
      expect(timeline.steps[0]!.command).toBeNull();
      expect(timeline.steps[0]!.state).toEqual(createGameState(redGorge, golden.seed));
      expect(timeline.steps[0]!.totalEvents).toBe(0);
      expect(timeline.steps.at(-1)!.state).toEqual(full.state);
      expect(timeline.events).toEqual(full.events);
      expect(timeline.steps.at(-1)!.totalEvents).toBe(full.events.length);

      // Monotonic event totals and exact per-step delta
      let prevTotal = 0;
      for (let i = 1; i < timeline.steps.length; i++) {
        const step = timeline.steps[i]!;
        expect(step.index).toBe(i);
        expect(step.totalEvents).toBe(prevTotal + step.events.length);
        prevTotal = step.totalEvents;
      }
    }
  });

  it("supports Twin Fords, Stone Gate, Red Gorge Resonance, and Stone Gate Resonance with zero RNG or state drift", () => {
    for (const scenario of [twinFords, stoneGate, redGorgeResonance, stoneGateResonance]) {
      const { commands, state } = recordMatch(scenario, 17, 16);
      const beforeJson = JSON.stringify(commands);
      const timeline = buildReplayTimeline(scenario, 17, commands);
      expect(timeline.ok).toBe(true);
      if (!timeline.ok) continue;
      expect(timeline.steps).toHaveLength(commands.length + 1);
      expect(timeline.steps.at(-1)!.state).toEqual(state);
      expect(JSON.stringify(commands)).toBe(beforeJson);
    }
  });

  it("rejects invalid seeds and illegal commands cleanly without throwing", () => {
    expect(buildReplayTimeline(redGorge, -1, []).ok).toBe(false);
    expect(buildReplayTimeline(redGorge, 1337, [{ type: "bad" }]).ok).toBe(false);
    expect(
      buildReplayTimeline(redGorge, 1337, [{ type: "unit_action", action: "wait", unitId: "NOPE", path: ["A1"] }]).ok,
    ).toBe(false);
  });
});
