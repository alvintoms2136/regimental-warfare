import { deepStrictEqual, ok } from "node:assert";
import { test } from "vitest";
import { chooseNextCommand, type Policy } from "../../src/ai/policy";
import { applyCommand } from "../../src/engine/game";
import { stoneGateResonance } from "../../src/engine/campaignResonanceChapter";
import { redGorgeResonance } from "../../src/engine/resonance";
import { createGameState, redGorge, stoneGate, twinFords } from "../../src/engine/scenario";
import type { GameEvent, Scenario, Unit } from "../../src/engine/types";
import { boardFrames } from "../../src/ui/boardPlayback";
import type { OrderStep } from "../../src/ui/match";

function token(unit: Unit) {
  return { side: unit.side, hex: unit.hex, strength: unit.strength, acted: unit.acted, ward: unit.ward?.stars ?? 0 };
}

function checkPlayback(scenario: Scenario, attacker: Policy, seed: number) {
  const start = createGameState(scenario, seed);
  const steps: OrderStep[] = [];
  const log: GameEvent[] = [];
  let state = start;
  while (!state.outcome) {
    const policy = state.activeSide === "attacker" ? attacker : "defender_standard";
    const command = chooseNextCommand(state, policy, scenario);
    ok(command && steps.length < scenario.rules.maxRounds * (start.units.length + 2), `Stalled at seed ${seed}`);
    const result = applyCommand(scenario, state, command);
    if (!result.ok) throw Error(`Seed ${seed}: ${result.error}`);
    steps.push({ before: state, after: result.state, events: result.events, eventOffset: log.length });
    log.push(...result.events);
    state = result.state;
  }

  // Read only the events visible at this frame. Never use the resolved order
  // to predict which units, Ward badges or counters a player should see.
  const frames = boardFrames(steps, false);
  // Catch missing or duplicate cues even if every remaining snapshot is correct.
  const moves = log.flatMap(event => "path" in event && event.path.length > 1 ? [event.path] : []);
  deepStrictEqual(frames.flatMap(f => f.type === "move" ? [f.path] : []), moves, `Seed ${seed}`);
  deepStrictEqual(frames.flatMap(f => f.type === "strike" ? [f.strike] : []),
    log.filter(e => e.type === "strike"), `Seed ${seed}`);
  deepStrictEqual(frames.flatMap(f => f.type === "resonance" && f.cue === "Ward expired" ? [f.unitId] : []),
    log.flatMap(e => e.type === "ward_expired" ? [e.unitId] : []), `Seed ${seed}`);
  deepStrictEqual(boardFrames(steps, true), frames.filter(frame => frame.type !== "move"), `Seed ${seed}`);
  const units = new Map(start.units.map(unit => [unit.id, token(unit)]));
  const quartz = start.quartz && { ...start.quartz };
  let { round, activeSide: side } = start;
  let points = start.tower.remainingPoints;
  let cursor = 0;
  for (const frame of frames) {
    const label = `Seed ${seed}, ${frame.type} after ${frame.eventsShown} events`;
    ok(cursor <= frame.eventsShown && frame.eventsShown <= log.length, label);
    while (cursor < frame.eventsShown) {
      const event = log[cursor++];
      if ("path" in event) {
        const actor = units.get(event.unitId)!;
        actor.hex = event.path.at(-1)!;
        actor.acted = true;
        if ("resourceSpent" in event && event.resourceSpent === "quartz") quartz![actor.side]--;
      }
      if (event.type === "turn_ended" && event.nextSide) {
        side = event.nextSide;
        round = event.nextRound!;
        for (const unit of units.values()) if (unit.side === side) unit.acted = false;
      }
      if (event.type === "tower_reset" || event.type === "tower_captured_progress") points = event.remainingPoints;
      if (event.type === "unit_sheltered") units.get(event.targetUnitId)!.ward = event.wardStars;
      if (event.type === "ward_expired") units.get(event.unitId)!.ward = 0;
      if (event.type === "strike") {
        const target = units.get(event.targetUnitId)!;
        target.strength = event.targetRemaining;
        target.ward = 0;
        if (!target.strength) units.delete(event.targetUnitId);
      }
    }
    deepStrictEqual([frame.side, frame.round, frame.towerPoints, frame.quartz], [side, round, points, quartz], label);
    deepStrictEqual(new Map(frame.units.map(unit => [unit.id, token(unit)])), units, label);
  }
}

for (const scenario of [redGorge, redGorgeResonance, twinFords, stoneGate, stoneGateResonance]) {
  const title = scenario.resonance?.variantId ?? scenario.name;
  const isStoneGate = scenario === stoneGate || scenario === stoneGateResonance;
  const count = isStoneGate ? 50 : 200;
  for (const policy of ["attacker_standard", "attacker_hide_fc"] as const) {
    if ((scenario === twinFords || isStoneGate) && policy === "attacker_hide_fc") continue;
    test(`${title} · ${policy} playback follows the visible log across ${count} seeds`, { timeout: 60_000 }, () => {
      for (let seed = 1; seed <= count; seed++) checkPlayback(scenario, policy, seed);
    });
  }
}
