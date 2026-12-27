import { chooseNextCommand } from "../ai/policy";
import { applyCommand } from "../engine/game";
import type { PlayMode } from "../engine/replay";
import { supportsMode } from "../engine/replay";
import { createGameState, redGorge } from "../engine/scenario";
import type { Command, GameEvent, GameState, Scenario } from "../engine/types";

export interface Match {
  readonly scenario: Scenario;
  readonly mode: PlayMode;
  readonly veteran?: boolean;
  readonly state: GameState;
  readonly commands: readonly Command[];
  readonly events: readonly GameEvent[];
}

// Keep command boundaries for playback, including every order in a solo turn.
// These references are transient and never enter the replay or save.
export interface OrderStep {
  readonly before: GameState;
  readonly after: GameState;
  readonly events: readonly GameEvent[];
  readonly eventOffset: number;
}

type MatchResult =
  | { readonly ok: true; readonly match: Match; readonly steps: readonly OrderStep[] }
  | { readonly ok: false; readonly error: string };

function apply(match: Match, command: Command): MatchResult {
  const result = applyCommand(match.scenario, match.state, command);
  if (!result.ok) return result;
  return {
    ok: true,
    steps: [{ before: match.state, after: result.state, events: result.events, eventOffset: match.events.length }],
    match: {
      ...match,
      state: result.state,
      commands: [...match.commands, command],
      events: [...match.events, ...result.events],
    },
  };
}

export function computerTurn({ mode, state, scenario }: Match): boolean {
  return mode !== "local_two_player" && state.activeSide !== scenario.soloSide && !state.outcome;
}

export function advanceSoloTurn(match: Match, preceding: readonly OrderStep[] = []): MatchResult {
  let current = match;
  const steps = [...preceding];
  const maxOrders = match.scenario.startingUnits.length + 1;
  for (let order = 0; computerTurn(current); order++) {
    const policy = `${current.state.activeSide}_${current.veteran ? "veteran" : "standard"}` as const;
    const command = chooseNextCommand(current.state, policy, match.scenario);
    if (!command || order >= maxOrders) return { ok: false, error: "The computer could not complete its turn." };
    const next = apply(current, command);
    if (!next.ok) return next;
    steps.push(...next.steps);
    current = next.match;
  }
  return { ok: true, match: current, steps };
}

export function startMatch(mode: PlayMode, seed: number, scenario: Scenario = redGorge, veteran = false): MatchResult {
  if (!supportsMode(scenario, mode)) {
    return { ok: false, error: "This battlefield does not support the selected solo side." };
  }
  return advanceSoloTurn({ scenario, mode, ...(veteran && mode !== "local_two_player" ? { veteran } : {}), state: createGameState(scenario, seed), commands: [], events: [] });
}

export function playOrder(match: Match, command: Command): MatchResult {
  if (computerTurn(match)) {
    return { ok: false, error: "The computer controls this side." };
  }
  const next = apply(match, command);
  return next.ok ? advanceSoloTurn(next.match, next.steps) : next;
}
