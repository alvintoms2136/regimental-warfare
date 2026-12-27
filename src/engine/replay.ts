import { applyCommand } from "./game";
import { createGameState } from "./scenario";
import type { Command, GameEvent, GameState, Scenario } from "./types";

export type PlayMode = "local_two_player" | "solo_defender" | "solo_attacker";

export function soloMode(scenario: Scenario) {
  return scenario.soloSide === "attacker" ? "solo_attacker" : "solo_defender";
}

export function supportsMode(scenario: Scenario, mode: unknown): mode is PlayMode {
  return mode === "local_two_player" || mode === soloMode(scenario);
}

export interface SaveFile {
  readonly schemaVersion: string;
  readonly scenarioId: string;
  readonly scenarioVersion: string;
  readonly rulesVersion: string;
  readonly variantId?: string;
  readonly variantVersion?: string;
  readonly seed: number;
  readonly mode: PlayMode;
  readonly veteran?: true;
  readonly commands: readonly Command[];
}

type Failure = { readonly ok: false; readonly error: string };
type Replay = { readonly ok: true; readonly state: GameState; readonly events: readonly GameEvent[] };

export interface ReplayStep {
  readonly index: number;
  readonly command: Command | null;
  readonly state: GameState;
  readonly events: readonly GameEvent[];
  readonly totalEvents: number;
}

export type ReplayTimeline =
  | { readonly ok: true; readonly steps: readonly ReplayStep[]; readonly events: readonly GameEvent[] }
  | Failure;

function isSeed(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export function readCommand(raw: unknown): Command | null {
  const data = record(raw);
  if (data?.type === "end_turn") return { type: "end_turn" };
  if (data?.type !== "unit_action" || typeof data.unitId !== "string" ||
      !Array.isArray(data.path) || data.path.length === 0 ||
      data.path.some((hex) => typeof hex !== "string")) return null;
  const base = { type: "unit_action", unitId: data.unitId, path: [...data.path] } as const;
  if (
    data.action === "wait" ||
    data.action === "capture" ||
    data.action === "imprint_bridge" ||
    data.action === "conduct"
  ) {
    return { ...base, action: data.action };
  }
  if (data.action === "attack" && typeof data.targetUnitId === "string") {
    return { ...base, action: "attack", targetUnitId: data.targetUnitId };
  }
  if ((data.action === "shelter" || data.action === "fracture") && typeof data.targetUnitId === "string") {
    if (data.payment !== undefined && data.payment !== "tuning" && data.payment !== "quartz") return null;
    return {
      ...base,
      action: data.action,
      targetUnitId: data.targetUnitId,
      ...(data.payment !== undefined ? { payment: data.payment } : {}),
    };
  }
  return null;
}

export function buildReplayTimeline(scenario: Scenario, seed: number, commands: readonly unknown[]): ReplayTimeline {
  if (!isSeed(seed)) return { ok: false, error: "A game seed must be an unsigned 32-bit integer" };
  let state = createGameState(scenario, seed);
  const events: GameEvent[] = [];
  const steps: ReplayStep[] = [
    Object.freeze({
      index: 0,
      command: null,
      state,
      events: Object.freeze([]),
      totalEvents: 0,
    }),
  ];
  for (const [index, raw] of commands.entries()) {
    const command = readCommand(raw);
    if (!command) return { ok: false, error: `Command ${index + 1} has an invalid format` };
    const result = applyCommand(scenario, state, command);
    if (!result.ok) return { ok: false, error: `Command ${index + 1}: ${result.error}` };
    state = result.state;
    events.push(...result.events);
    steps.push(
      Object.freeze({
        index: index + 1,
        command,
        state,
        events: Object.freeze([...result.events]),
        totalEvents: events.length,
      }),
    );
  }
  return { ok: true, steps: Object.freeze(steps), events: Object.freeze(events) };
}

export function replayCommands(scenario: Scenario, seed: number, commands: readonly unknown[]): Replay | Failure {
  const timeline = buildReplayTimeline(scenario, seed, commands);
  if (!timeline.ok) return timeline;
  return { ok: true, state: timeline.steps.at(-1)!.state, events: timeline.events };
}

export function exportSave(scenario: Scenario, seed: number, mode: PlayMode, commands: readonly Command[], veteran = false): string {
  const variant = scenario.resonance;
  const save: SaveFile = {
    schemaVersion: scenario.schemaVersion,
    scenarioId: scenario.scenarioId,
    scenarioVersion: scenario.scenarioVersion,
    rulesVersion: scenario.rulesVersion,
    ...(variant ? { variantId: variant.variantId, variantVersion: variant.variantVersion } : {}),
    seed,
    mode,
    ...(veteran && mode !== "local_two_player" ? { veteran: true as const } : {}),
    commands,
  };
  return JSON.stringify(save);
}

export function importSave(allowed: Scenario | readonly Scenario[], json: string):
  (Replay & { readonly save: SaveFile; readonly scenario: Scenario }) | Failure {
  let data: Record<string, unknown> | null;
  try {
    data = record(JSON.parse(json));
  } catch {
    return { ok: false, error: "Save is not valid JSON" };
  }
  if (!data) return { ok: false, error: "Save must be a JSON object" };
  if (data.fileType === "regimental-warfare-campaign") {
    return { ok: false, error: "Campaign saves cannot be imported as a standalone skirmish" };
  }
  const saveVariantId = data.variantId === undefined || data.variantId === null ? null : data.variantId;
  const saveVariantVersion = data.variantVersion === undefined || data.variantVersion === null ? null : data.variantVersion;
  const scenario = "scenarioId" in allowed
    ? allowed
    : allowed.find(entry => entry.scenarioId === data.scenarioId && (entry.resonance?.variantId ?? null) === saveVariantId) ??
      allowed.find(entry => entry.scenarioId === data.scenarioId);
  if (!scenario || data.scenarioId !== scenario.scenarioId) return { ok: false, error: "Save is for a different scenario" };
  if (data.schemaVersion !== scenario.schemaVersion) return { ok: false, error: "Save schema version is unsupported" };
  if (data.scenarioVersion !== scenario.scenarioVersion) return { ok: false, error: "Save scenario version does not match" };
  if (data.rulesVersion !== scenario.rulesVersion) return { ok: false, error: "Save rules version does not match" };
  const expectedVariantId = scenario.resonance?.variantId ?? null;
  const expectedVariantVersion = scenario.resonance?.variantVersion ?? null;
  if (saveVariantId !== expectedVariantId) return { ok: false, error: "Save variant does not match" };
  if (saveVariantVersion !== expectedVariantVersion) return { ok: false, error: "Save variant version does not match" };
  if (!isSeed(data.seed)) return { ok: false, error: "Save seed must be an unsigned 32-bit integer" };
  const mode = data.mode;
  if (!supportsMode(scenario, mode)) {
    return { ok: false, error: "Save play mode is unsupported" };
  }
  if (data.veteran !== undefined && (data.veteran !== true || mode === "local_two_player")) {
    return { ok: false, error: "Invalid solo difficulty" };
  }
  if (!Array.isArray(data.commands)) return { ok: false, error: "Save commands must be an array" };
  const commands: Command[] = [];
  for (const [index, raw] of data.commands.entries()) {
    const command = readCommand(raw);
    if (!command) return { ok: false, error: `Command ${index + 1} has an invalid format` };
    commands.push(command);
  }
  const result = replayCommands(scenario, data.seed, commands);
  if (!result.ok) return result;
  return {
    ...result,
    scenario,
    save: {
      schemaVersion: scenario.schemaVersion,
      scenarioId: scenario.scenarioId,
      scenarioVersion: scenario.scenarioVersion,
      rulesVersion: scenario.rulesVersion,
      ...(scenario.resonance ? { variantId: scenario.resonance.variantId, variantVersion: scenario.resonance.variantVersion } : {}),
      seed: data.seed,
      mode,
      ...(data.veteran === true ? { veteran: true as const } : {}),
      commands,
    },
  };
}
