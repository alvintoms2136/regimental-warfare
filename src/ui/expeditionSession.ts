import { chooseNextCommand } from "../ai/policy";
import type { CampaignOrderStep, CampaignRun } from "../engine/campaignLog";
import {
  applyChapter3WaveCommand,
  applyChapter4Command,
  applyExpeditionCommand,
  campaignRoutes,
  confirmChapter3Route,
  confirmChapter3Timing,
  confirmChapter3WaveDecision,
  startChapter4Expedition,
  startExpeditionChapter3,
} from "../engine/campaignRoutes";
import type {
  CampTimingOption,
  CivilianAidOption,
  ExpeditionChapter3Run,
  ExpeditionRouteId,
} from "../engine/campaignRoutes";
import type { ReserveSubstitution, WaveDecision } from "../engine/campaignWaves";
import type { Command, GameState, Scenario } from "../engine/types";
import type { StorageLike } from "./campaignStorage";
import { saveExpeditionCheckpoint } from "./expeditionStorage";
import type { ExpeditionSaveOutcome } from "./expeditionStorage";

export interface ExpeditionSessionResult {
  readonly ok: true;
  readonly expedition: ExpeditionChapter3Run;
  readonly steps: readonly CampaignOrderStep[];
  readonly checkpoint: ExpeditionSaveOutcome | null;
}

export type ExpeditionActionResult =
  | ExpeditionSessionResult
  | { readonly ok: false; readonly error: string };

export interface ExpeditionCheckpointOptions {
  readonly storage?: StorageLike | null;
  readonly maxAiOrders?: number;
}

function activeBattle(expedition: ExpeditionChapter3Run): { scenario: Scenario; state: GameState } | null {
  if (expedition.stage === "ashen_causeway" && expedition.ashenCauseway) {
    return { scenario: expedition.ashenCauseway.scenario, state: expedition.ashenCauseway.state };
  }
  if (expedition.stage === "stone_gate" && expedition.stoneGate) {
    return { scenario: expedition.stoneGate.scenario, state: expedition.stoneGate.state };
  }
  if (
    expedition.stage === "wave2_active" &&
    expedition.waveEncounter?.wave2Scenario &&
    expedition.waveEncounter.wave2State
  ) {
    return {
      scenario: expedition.waveEncounter.wave2Scenario,
      state: expedition.waveEncounter.wave2State,
    };
  }
  return null;
}

export function isExpeditionComputerTurn(expedition: ExpeditionChapter3Run): boolean {
  const active = activeBattle(expedition);
  return Boolean(active && !active.state.outcome && active.state.activeSide !== active.scenario.soloSide);
}

function persist(
  expedition: ExpeditionChapter3Run,
  options?: ExpeditionCheckpointOptions,
): ExpeditionSaveOutcome | null {
  if (!options || options.storage === undefined) return null;
  return saveExpeditionCheckpoint(expedition, options.storage);
}

export function advanceExpeditionAiTurn(
  expedition: ExpeditionChapter3Run,
  options?: ExpeditionCheckpointOptions,
  preceding: readonly CampaignOrderStep[] = [],
): ExpeditionActionResult {
  let current = expedition;
  const steps = [...preceding];
  let lastCheckpoint: ExpeditionSaveOutcome | null = null;
  const hasCustomCap = options?.maxAiOrders !== undefined;
  const initialActive = activeBattle(current);
  const limit = options?.maxAiOrders ?? ((initialActive?.scenario.startingUnits.length ?? 0) + 4);

  for (let order = 0; isExpeditionComputerTurn(current) && order < limit; order++) {
    const active = activeBattle(current)!;
    const policy = `${active.state.activeSide}_${current.baseCampaign.veteran ? "veteran" : "standard"}` as const;
    const command = chooseNextCommand(active.state, policy, active.scenario);
    if (!command) return { ok: false, error: "The computer could not complete its Stone Gate turn." };
    const next = current.stage === "ashen_causeway"
      ? applyChapter4Command(current, command)
      : current.stage === "wave2_active"
        ? applyChapter3WaveCommand(current, command)
        : applyExpeditionCommand(current, command);
    if (!next.ok) return next;
    steps.push(next.step);
    current = next.expedition;
    lastCheckpoint = persist(current, options) ?? lastCheckpoint;
  }
  if (!hasCustomCap && isExpeditionComputerTurn(current)) {
    return { ok: false, error: "The computer could not complete its Stone Gate turn." };
  }
  return { ok: true, expedition: current, steps, checkpoint: lastCheckpoint };
}

export function startChapter3Session(
  campaignRun: CampaignRun,
  options?: ExpeditionCheckpointOptions,
): ExpeditionActionResult {
  const started = startExpeditionChapter3(campaignRun, campaignRoutes);
  if (!started.ok) return started;
  const checkpoint = persist(started.expedition, options);
  return { ok: true, expedition: started.expedition, steps: [], checkpoint };
}

export function confirmChapter3RouteDecision(
  expedition: ExpeditionChapter3Run,
  routeId: ExpeditionRouteId,
  options?: ExpeditionCheckpointOptions,
): ExpeditionActionResult {
  const routed = confirmChapter3Route(expedition, routeId, campaignRoutes);
  if (!routed.ok) return routed;
  const checkpoint = persist(routed.expedition, options);
  return { ok: true, expedition: routed.expedition, steps: [], checkpoint };
}

export function confirmChapter3CampDecision(
  expedition: ExpeditionChapter3Run,
  timing: CampTimingOption,
  aid: CivilianAidOption,
  resonanceEnabled = false,
  options?: ExpeditionCheckpointOptions,
): ExpeditionActionResult {
  const timed = confirmChapter3Timing(expedition, timing, campaignRoutes, aid, resonanceEnabled);
  if (!timed.ok) return timed;
  const initialCheckpoint = persist(timed.expedition, options);
  const advanced = advanceExpeditionAiTurn(timed.expedition, options);
  if (!advanced.ok) return advanced;
  return {
    ...advanced,
    checkpoint: advanced.checkpoint ?? initialCheckpoint,
  };
}

export function confirmChapter3WaveStandOrWithdraw(
  expedition: ExpeditionChapter3Run,
  decision: WaveDecision,
  reserveSubstitution: ReserveSubstitution | null = null,
  options?: ExpeditionCheckpointOptions,
): ExpeditionActionResult {
  const decided = confirmChapter3WaveDecision(expedition, decision, reserveSubstitution);
  if (!decided.ok) return decided;
  const initialCheckpoint = persist(decided.expedition, options);
  const advanced = advanceExpeditionAiTurn(decided.expedition, options);
  if (!advanced.ok) return advanced;
  return {
    ...advanced,
    checkpoint: advanced.checkpoint ?? initialCheckpoint,
  };
}

export function startChapter4Session(
  expedition: ExpeditionChapter3Run,
  options?: ExpeditionCheckpointOptions,
): ExpeditionActionResult {
  const started = startChapter4Expedition(expedition);
  if (!started.ok) return started;
  const initialCheckpoint = persist(started.expedition, options);
  const advanced = advanceExpeditionAiTurn(started.expedition, options);
  if (!advanced.ok) return advanced;
  return {
    ...advanced,
    checkpoint: advanced.checkpoint ?? initialCheckpoint,
  };
}

export function playExpeditionOrder(
  expedition: ExpeditionChapter3Run,
  command: Command,
  options?: ExpeditionCheckpointOptions,
): ExpeditionActionResult {
  if (isExpeditionComputerTurn(expedition)) {
    return { ok: false, error: "The computer controls this side." };
  }
  const applied = expedition.stage === "ashen_causeway"
    ? applyChapter4Command(expedition, command)
    : expedition.stage === "wave2_active"
      ? applyChapter3WaveCommand(expedition, command)
      : applyExpeditionCommand(expedition, command);
  if (!applied.ok) return applied;
  const playerCheckpoint = persist(applied.expedition, options);
  const advanced = advanceExpeditionAiTurn(applied.expedition, options, [applied.step]);
  if (!advanced.ok) return advanced;
  return {
    ...advanced,
    checkpoint: advanced.checkpoint ?? playerCheckpoint,
  };
}
