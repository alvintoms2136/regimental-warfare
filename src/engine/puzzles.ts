import puzzlesFixture from "../../fixtures/tactical-puzzles.v1.json" with { type: "json" };
import { applyCommand } from "./game";
import { redGorgeResonance, twinFordsResonanceV2 } from "./resonance";
import { createGameState, redGorge } from "./scenario";
import type {
  Command,
  ConductorAura,
  GameEvent,
  GameState,
  Readiness,
  Scenario,
  Side,
  Unit,
  WardState,
} from "./types";

export type PuzzleBaseScenarioKey =
  | "red_gorge"
  | "red_gorge_resonance"
  | "twin_fords_resonance_v2";

export interface PuzzleUnitSpec {
  readonly id: string;
  readonly hex: string;
  readonly strength: number;
  readonly maxStrength?: number;
  readonly acted?: boolean;
  readonly readiness?: Readiness | null;
  readonly ward?: WardState | null;
  readonly conductorPips?: number;
  readonly conductorAura?: ConductorAura | null;
}

export type PuzzleObjectiveSpec =
  | {
      readonly type: "destroy_target";
      readonly targetUnitId: string;
      readonly requireTowerReset?: boolean;
    }
  | {
      readonly type: "survive_enemy_turn";
      readonly requiredSurvivors: readonly string[];
      readonly requireEventTypes?: readonly GameEvent["type"][];
      readonly requireUnitOnEastOfRiver?: readonly string[];
    };

export interface TacticalPuzzle {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly subtitle: string;
  readonly mechanicTag: string;
  readonly baseScenario: PuzzleBaseScenarioKey;
  readonly seed: number;
  readonly startingRound: number;
  readonly playerSide: Side;
  readonly maxPlayerTurns: number;
  readonly quartz?: Readonly<Record<Side, number>>;
  readonly tower?: {
    readonly remainingPoints: number;
    readonly capturerUnitId: string | null;
  };
  readonly units: readonly PuzzleUnitSpec[];
  readonly briefing: string;
  readonly goalLabel: string;
  readonly hint: string;
  readonly enemyScript: readonly Command[];
  readonly objective: PuzzleObjectiveSpec;
}

export type PuzzleStatus = "in_progress" | "solved" | "failed";

export interface PuzzleStep {
  readonly before: GameState;
  readonly after: GameState;
  readonly events: readonly GameEvent[];
  readonly eventOffset: number;
}

export interface PuzzleSession {
  readonly puzzle: TacticalPuzzle;
  readonly scenario: Scenario;
  readonly state: GameState;
  readonly commands: readonly Command[];
  readonly events: readonly GameEvent[];
  readonly playerOrders: number;
  readonly playerTurnsCompleted: number;
  readonly status: PuzzleStatus;
  readonly message: string;
}

export type PuzzleCommandResult =
  | { readonly ok: true; readonly session: PuzzleSession; readonly steps: readonly PuzzleStep[] }
  | { readonly ok: false; readonly error: string };

function invalid(field: string): never {
  throw new Error(`Invalid tactical puzzles fixture at ${field}`);
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function list(value: unknown, field: string): readonly unknown[] {
  if (!Array.isArray(value)) invalid(field);
  return value;
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) invalid(field);
  return value;
}

function int(value: unknown, field: string, min = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) invalid(field);
  return value;
}

function readSide(value: unknown, field: string): Side {
  if (value !== "attacker" && value !== "defender") invalid(field);
  return value;
}

function readBaseKey(value: unknown, field: string): PuzzleBaseScenarioKey {
  if (value === "red_gorge" || value === "red_gorge_resonance" || value === "twin_fords_resonance_v2") {
    return value;
  }
  invalid(field);
}

function readReadiness(value: unknown, field: string): Readiness | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "neutral" || value === "tuned" || value === "scattered") return value;
  invalid(field);
}

function readWard(value: unknown, field: string): WardState | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const data = record(value, field);
  return Object.freeze({
    stars: int(data.stars, `${field}.stars`, 1),
    expiresOnSide: readSide(data.expiresOnSide, `${field}.expiresOnSide`),
  });
}

function readConductorAura(value: unknown, field: string): ConductorAura | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const data = record(value, field);
  return Object.freeze({
    stars: int(data.stars, `${field}.stars`, 1),
    expiresOnSide: readSide(data.expiresOnSide, `${field}.expiresOnSide`),
  });
}

function readCommand(value: unknown, field: string): Command {
  const data = record(value, field);
  if (data.type === "end_turn") return Object.freeze({ type: "end_turn" });
  if (data.type !== "unit_action") invalid(`${field}.type`);
  const unitId = text(data.unitId, `${field}.unitId`);
  const path = Object.freeze(list(data.path, `${field}.path`).map((hex, i) => text(hex, `${field}.path[${i}]`)));
  switch (data.action) {
    case "wait":
      return Object.freeze({ type: "unit_action", action: "wait", unitId, path });
    case "capture":
      return Object.freeze({ type: "unit_action", action: "capture", unitId, path });
    case "imprint_bridge":
      return Object.freeze({ type: "unit_action", action: "imprint_bridge", unitId, path });
    case "conduct":
      return Object.freeze({ type: "unit_action", action: "conduct", unitId, path });
    case "attack":
      return Object.freeze({
        type: "unit_action",
        action: "attack",
        unitId,
        path,
        targetUnitId: text(data.targetUnitId, `${field}.targetUnitId`),
      });
    case "shelter":
    case "fracture": {
      const payment =
        data.payment === undefined
          ? undefined
          : data.payment === "tuning" || data.payment === "quartz"
            ? data.payment
            : invalid(`${field}.payment`);
      return Object.freeze({
        type: "unit_action",
        action: data.action,
        unitId,
        path,
        targetUnitId: text(data.targetUnitId, `${field}.targetUnitId`),
        ...(payment ? { payment } : {}),
      });
    }
    default:
      invalid(`${field}.action`);
  }
}

function readUnitSpec(value: unknown, field: string): PuzzleUnitSpec {
  const data = record(value, field);
  const strength = int(data.strength, `${field}.strength`, 1);
  const maxStrength = data.maxStrength === undefined ? undefined : int(data.maxStrength, `${field}.maxStrength`, strength);
  const acted = data.acted === undefined ? undefined : Boolean(data.acted);
  const readiness = readReadiness(data.readiness, `${field}.readiness`);
  const ward = readWard(data.ward, `${field}.ward`);
  const conductorPips = data.conductorPips === undefined ? undefined : int(data.conductorPips, `${field}.conductorPips`, 0);
  const conductorAura = readConductorAura(data.conductorAura, `${field}.conductorAura`);
  return Object.freeze({
    id: text(data.id, `${field}.id`),
    hex: text(data.hex, `${field}.hex`),
    strength,
    ...(maxStrength !== undefined ? { maxStrength } : {}),
    ...(acted !== undefined ? { acted } : {}),
    ...(readiness !== undefined ? { readiness } : {}),
    ...(ward !== undefined ? { ward } : {}),
    ...(conductorPips !== undefined ? { conductorPips } : {}),
    ...(conductorAura !== undefined ? { conductorAura } : {}),
  });
}

function readObjective(value: unknown, field: string): PuzzleObjectiveSpec {
  const data = record(value, field);
  if (data.type === "destroy_target") {
    return Object.freeze({
      type: "destroy_target",
      targetUnitId: text(data.targetUnitId, `${field}.targetUnitId`),
      ...(data.requireTowerReset === true ? { requireTowerReset: true } : {}),
    });
  }
  if (data.type === "survive_enemy_turn") {
    const requiredSurvivors = Object.freeze(
      list(data.requiredSurvivors, `${field}.requiredSurvivors`).map((id, i) => text(id, `${field}.requiredSurvivors[${i}]`)),
    );
    const requireEventTypes = data.requireEventTypes === undefined
      ? undefined
      : Object.freeze(
          list(data.requireEventTypes, `${field}.requireEventTypes`).map(
            (ev, i) => text(ev, `${field}.requireEventTypes[${i}]`) as GameEvent["type"],
          ),
        );
    const requireUnitOnEastOfRiver = data.requireUnitOnEastOfRiver === undefined
      ? undefined
      : Object.freeze(
          list(data.requireUnitOnEastOfRiver, `${field}.requireUnitOnEastOfRiver`).map((id, i) =>
            text(id, `${field}.requireUnitOnEastOfRiver[${i}]`),
          ),
        );
    return Object.freeze({
      type: "survive_enemy_turn",
      requiredSurvivors,
      ...(requireEventTypes ? { requireEventTypes } : {}),
      ...(requireUnitOnEastOfRiver ? { requireUnitOnEastOfRiver } : {}),
    });
  }
  invalid(`${field}.type`);
}

export function loadTacticalPuzzles(value: unknown): readonly TacticalPuzzle[] {
  const root = record(value, "root");
  text(root.schemaVersion, "schemaVersion");
  text(root.puzzlesVersion, "puzzlesVersion");
  const seen = new Set<string>();
  return Object.freeze(
    list(root.puzzles, "puzzles").map((entry, index) => {
      const field = `puzzles[${index}]`;
      const data = record(entry, field);
      const id = text(data.id, `${field}.id`);
      if (seen.has(id)) invalid(`${field}.id`);
      seen.add(id);
      const quartz = data.quartz === undefined
        ? undefined
        : (() => {
            const q = record(data.quartz, `${field}.quartz`);
            return Object.freeze({
              attacker: int(q.attacker, `${field}.quartz.attacker`, 0),
              defender: int(q.defender, `${field}.quartz.defender`, 0),
            });
          })();
      const tower = data.tower === undefined
        ? undefined
        : (() => {
            const t = record(data.tower, `${field}.tower`);
            return Object.freeze({
              remainingPoints: int(t.remainingPoints, `${field}.tower.remainingPoints`, 0),
              capturerUnitId: t.capturerUnitId === null ? null : text(t.capturerUnitId, `${field}.tower.capturerUnitId`),
            });
          })();
      return Object.freeze({
        id,
        number: int(data.number, `${field}.number`, 1),
        title: text(data.title, `${field}.title`),
        subtitle: text(data.subtitle, `${field}.subtitle`),
        mechanicTag: text(data.mechanicTag, `${field}.mechanicTag`),
        baseScenario: readBaseKey(data.baseScenario, `${field}.baseScenario`),
        seed: int(data.seed, `${field}.seed`, 0),
        startingRound: int(data.startingRound, `${field}.startingRound`, 1),
        playerSide: readSide(data.playerSide, `${field}.playerSide`),
        maxPlayerTurns: int(data.maxPlayerTurns, `${field}.maxPlayerTurns`, 1),
        ...(quartz ? { quartz } : {}),
        ...(tower ? { tower } : {}),
        units: Object.freeze(list(data.units, `${field}.units`).map((u, i) => readUnitSpec(u, `${field}.units[${i}]`))),
        briefing: text(data.briefing, `${field}.briefing`),
        goalLabel: text(data.goalLabel, `${field}.goalLabel`),
        hint: text(data.hint, `${field}.hint`),
        enemyScript: Object.freeze(
          list(data.enemyScript, `${field}.enemyScript`).map((c, i) => readCommand(c, `${field}.enemyScript[${i}]`)),
        ),
        objective: readObjective(data.objective, `${field}.objective`),
      });
    }),
  );
}

export const tacticalPuzzles: readonly TacticalPuzzle[] = loadTacticalPuzzles(puzzlesFixture);

export function getTacticalPuzzle(id: string): TacticalPuzzle | undefined {
  return tacticalPuzzles.find((puzzle) => puzzle.id === id);
}

export function resolvePuzzleBaseScenario(key: PuzzleBaseScenarioKey): Scenario {
  switch (key) {
    case "red_gorge":
      return redGorge;
    case "red_gorge_resonance":
      return redGorgeResonance;
    case "twin_fords_resonance_v2":
      return twinFordsResonanceV2;
  }
}

export function buildPuzzleScenario(puzzle: TacticalPuzzle): Scenario {
  const base = resolvePuzzleBaseScenario(puzzle.baseScenario);
  const byId = new Map(base.startingUnits.map((unit) => [unit.id, unit]));
  const conductorRules = base.resonance?.rules.paladinConductor;
  const startingUnits: Unit[] = puzzle.units.map((spec) => {
    const template = byId.get(spec.id);
    if (!template) {
      throw new Error(`Puzzle ${puzzle.id} references unknown regiment ${spec.id}`);
    }
    if (!base.cellsById[spec.hex]) {
      throw new Error(`Puzzle ${puzzle.id} places ${spec.id} on unknown hex ${spec.hex}`);
    }
    const maxStrength = spec.maxStrength ?? template.maxStrength;
    const conductor =
      spec.conductorPips !== undefined && conductorRules?.enabled
        ? Object.freeze({ pips: Math.min(spec.conductorPips, conductorRules.meterMax), maxPips: conductorRules.meterMax })
        : template.conductor;
    return Object.freeze({
      ...template,
      hex: spec.hex,
      strength: spec.strength,
      maxStrength,
      acted: spec.acted ?? false,
      ...(spec.readiness !== undefined ? { readiness: spec.readiness } : {}),
      ...(spec.ward !== undefined ? { ward: spec.ward } : {}),
      ...(conductor !== undefined ? { conductor } : {}),
      ...(spec.conductorAura !== undefined ? { conductorAura: spec.conductorAura } : {}),
    });
  });

  // Set maxRounds beyond the puzzle turn limit so clicking End Turn cannot hand a Defender drill a free hold_signal win.
  const maxRounds = puzzle.startingRound + puzzle.maxPlayerTurns;
  return Object.freeze({
    ...base,
    soloSide: puzzle.playerSide,
    startingUnits: Object.freeze(startingUnits),
    rules: Object.freeze({
      ...base.rules,
      maxRounds,
      firstSide: puzzle.playerSide,
    }),
  });
}

export function createPuzzleState(puzzle: TacticalPuzzle): GameState {
  const scenario = buildPuzzleScenario(puzzle);
  const baseState = createGameState(scenario, puzzle.seed);
  return Object.freeze({
    ...baseState,
    round: puzzle.startingRound,
    activeSide: puzzle.playerSide,
    ...(puzzle.quartz && scenario.resonance ? { quartz: Object.freeze({ ...puzzle.quartz }) } : {}),
    ...(puzzle.tower
      ? {
          tower: Object.freeze({
            ...baseState.tower,
            remainingPoints: puzzle.tower.remainingPoints,
            capturerUnitId: puzzle.tower.capturerUnitId,
          }),
        }
      : {}),
  });
}

export function startPuzzleSession(puzzle: TacticalPuzzle): PuzzleSession {
  const scenario = buildPuzzleScenario(puzzle);
  const state = createPuzzleState(puzzle);
  return Object.freeze({
    puzzle,
    scenario,
    state,
    commands: Object.freeze([]),
    events: Object.freeze([]),
    playerOrders: 0,
    playerTurnsCompleted: 0,
    status: "in_progress",
    message: puzzle.goalLabel,
  });
}

function allPlayerUnitsActed(state: GameState, playerSide: Side): boolean {
  const units = state.units.filter((unit) => unit.side === playerSide && unit.strength > 0);
  return units.length === 0 || units.every((unit) => unit.acted);
}

function unitLabel(scenario: Scenario, unitId: string): string {
  return scenario.startingUnits.find((unit) => unit.id === unitId)?.name ?? unitId;
}

function evaluateSurviveObjective(
  puzzle: TacticalPuzzle,
  scenario: Scenario,
  state: GameState,
  events: readonly GameEvent[],
): { readonly status: "solved" | "failed"; readonly message: string } {
  const obj = puzzle.objective;
  if (obj.type !== "survive_enemy_turn") {
    return { status: "failed", message: "Drill objective did not match." };
  }
  const enemySide: Side = puzzle.playerSide === "attacker" ? "defender" : "attacker";
  for (const id of obj.requiredSurvivors) {
    if (!state.units.some((unit) => unit.id === id && unit.strength > 0)) {
      return { status: "failed", message: `${unitLabel(scenario, id)} was lost during the counter-assault.` };
    }
  }
  if (state.outcome?.winner === enemySide) {
    return { status: "failed", message: "Your force broke before holding the line." };
  }
  if (obj.requireEventTypes) {
    for (const evType of obj.requireEventTypes) {
      if (!events.some((event) => event.type === evType)) {
        if (evType === "unit_conducted") {
          return { status: "failed", message: "Field Commander did not Conduct Resonance before the enemy strike." };
        }
        if (evType === "bridge_imprinted" || evType === "bridge_imprint_triggered") {
          return { status: "failed", message: "Bridge Memory was not imprinted and claimed on the crossing." };
        }
        return { status: "failed", message: `Required tactical action (${evType}) was not performed.` };
      }
    }
  }
  if (obj.requireUnitOnEastOfRiver && scenario.riverLine?.axis === "col") {
    for (const id of obj.requireUnitOnEastOfRiver) {
      const unit = state.units.find((entry) => entry.id === id);
      const cell = unit ? scenario.cellsById[unit.hex] : undefined;
      if (!cell || cell.col <= scenario.riverLine.index) {
        return { status: "failed", message: `${unitLabel(scenario, id)} did not cross east of the river.` };
      }
    }
  }
  return { status: "solved", message: `Drill complete — ${puzzle.title} mastered.` };
}

function checkDestroySolved(puzzle: TacticalPuzzle, state: GameState): boolean {
  const obj = puzzle.objective;
  if (obj.type !== "destroy_target") return false;
  const targetAlive = state.units.some((unit) => unit.id === obj.targetUnitId && unit.strength > 0);
  if (targetAlive) return false;
  if (obj.requireTowerReset) {
    return state.tower.capturerUnitId === null && state.tower.remainingPoints === state.tower.maxPoints;
  }
  return true;
}

export function applyPuzzleCommand(session: PuzzleSession, command: Command): PuzzleCommandResult {
  if (session.status !== "in_progress") {
    return { ok: false, error: "This tactical drill has concluded. Reset to try again." };
  }
  const { puzzle, scenario } = session;
  if (session.state.activeSide !== puzzle.playerSide) {
    return { ok: false, error: "It is not your side's turn." };
  }

  const first = applyCommand(scenario, session.state, command);
  if (!first.ok) return first;

  let currentState = first.state;
  const commands: Command[] = [...session.commands, command];
  const events: GameEvent[] = [...session.events, ...first.events];
  const steps: PuzzleStep[] = [
    {
      before: session.state,
      after: first.state,
      events: first.events,
      eventOffset: session.events.length,
    },
  ];
  const playerOrders = command.type === "unit_action" ? session.playerOrders + 1 : session.playerOrders;
  let playerTurnsCompleted = session.playerTurnsCompleted;

  // 1. Destroy-target drills resolve immediately upon eliminating the target (and resetting Tower if required).
  if (puzzle.objective.type === "destroy_target") {
    const targetUnitId = puzzle.objective.targetUnitId;
    if (checkDestroySolved(puzzle, currentState)) {
      return {
        ok: true,
        steps,
        session: Object.freeze({
          ...session,
          state: currentState,
          commands: Object.freeze(commands),
          events: Object.freeze(events),
          playerOrders,
          playerTurnsCompleted,
          status: "solved",
          message: `Drill complete — ${unitLabel(scenario, targetUnitId)} eliminated.`,
        }),
      };
    }
    const turnFinished =
      command.type === "end_turn" || allPlayerUnitsActed(currentState, puzzle.playerSide);
    if (turnFinished) playerTurnsCompleted += 1;
    if (currentState.outcome || playerTurnsCompleted >= puzzle.maxPlayerTurns) {
      const targetUnit = currentState.units.find((unit) => unit.id === targetUnitId);
      const failureMsg = targetUnit
        ? `${unitLabel(scenario, targetUnit.id)} survived at ${targetUnit.strength} Strength. Reset and try another line.`
        : "The drill objective was not completed in time.";
      return {
        ok: true,
        steps,
        session: Object.freeze({
          ...session,
          state: currentState,
          commands: Object.freeze(commands),
          events: Object.freeze(events),
          playerOrders,
          playerTurnsCompleted,
          status: "failed",
          message: failureMsg,
        }),
      };
    }
    return {
      ok: true,
      steps,
      session: Object.freeze({
        ...session,
        state: currentState,
        commands: Object.freeze(commands),
        events: Object.freeze(events),
        playerOrders,
        playerTurnsCompleted,
        status: "in_progress",
        message: puzzle.goalLabel,
      }),
    };
  }

  // 2. Survive-enemy-turn drills run the scripted enemy response once the player finishes their turn or acts with all regiments.
  const triggerEnemyTurn =
    !currentState.outcome &&
    (command.type === "end_turn" || allPlayerUnitsActed(currentState, puzzle.playerSide));

  if (triggerEnemyTurn) {
    if (currentState.activeSide === puzzle.playerSide) {
      const passTurn: Command = { type: "end_turn" };
      const passed = applyCommand(scenario, currentState, passTurn);
      if (passed.ok) {
        steps.push({
          before: currentState,
          after: passed.state,
          events: passed.events,
          eventOffset: events.length,
        });
        commands.push(passTurn);
        events.push(...passed.events);
        currentState = passed.state;
      }
    }

    for (const enemyCmd of puzzle.enemyScript) {
      if (currentState.outcome) break;
      const res = applyCommand(scenario, currentState, enemyCmd);
      if (!res.ok) continue;
      steps.push({
        before: currentState,
        after: res.state,
        events: res.events,
        eventOffset: events.length,
      });
      commands.push(enemyCmd);
      events.push(...res.events);
      currentState = res.state;
    }

    if (!currentState.outcome && currentState.activeSide !== puzzle.playerSide) {
      const endEnemy: Command = { type: "end_turn" };
      const ended = applyCommand(scenario, currentState, endEnemy);
      if (ended.ok) {
        steps.push({
          before: currentState,
          after: ended.state,
          events: ended.events,
          eventOffset: events.length,
        });
        commands.push(endEnemy);
        events.push(...ended.events);
        currentState = ended.state;
      }
    }

    playerTurnsCompleted += 1;
    const verdict = evaluateSurviveObjective(puzzle, scenario, currentState, events);
    return {
      ok: true,
      steps,
      session: Object.freeze({
        ...session,
        state: currentState,
        commands: Object.freeze(commands),
        events: Object.freeze(events),
        playerOrders,
        playerTurnsCompleted,
        status: verdict.status,
        message: verdict.message,
      }),
    };
  }

  if (currentState.outcome) {
    const verdict = evaluateSurviveObjective(puzzle, scenario, currentState, events);
    return {
      ok: true,
      steps,
      session: Object.freeze({
        ...session,
        state: currentState,
        commands: Object.freeze(commands),
        events: Object.freeze(events),
        playerOrders,
        playerTurnsCompleted,
        status: verdict.status,
        message: verdict.message,
      }),
    };
  }

  return {
    ok: true,
    steps,
    session: Object.freeze({
      ...session,
      state: currentState,
      commands: Object.freeze(commands),
      events: Object.freeze(events),
      playerOrders,
      playerTurnsCompleted,
      status: "in_progress",
      message: puzzle.goalLabel,
    }),
  };
}

export function verifyPuzzleSequence(
  puzzle: TacticalPuzzle,
  commands: readonly Command[],
): { readonly ok: true; readonly session: PuzzleSession } | { readonly ok: false; readonly error: string } {
  let session = startPuzzleSession(puzzle);
  for (const command of commands) {
    const res = applyPuzzleCommand(session, command);
    if (!res.ok) return res;
    session = res.session;
    if (session.status !== "in_progress") break;
  }
  return { ok: true, session };
}
