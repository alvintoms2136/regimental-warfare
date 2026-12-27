import { chooseNextCommand } from "../ai/policy";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
} from "../engine/campaignLog";
import type {
  CampaignBattleRuntime,
  CampaignChoice,
  CampaignOrderStep,
  CampaignRun,
} from "../engine/campaignLog";
import type { Command } from "../engine/types";
import { saveCampaignCheckpoint } from "./campaignStorage";
import type { CampaignSaveOutcome, StorageLike } from "./campaignStorage";

export interface CampaignSessionResult {
  readonly ok: true;
  readonly run: CampaignRun;
  readonly steps: readonly CampaignOrderStep[];
  readonly checkpoint: CampaignSaveOutcome | null;
}

export type CampaignActionResult =
  | CampaignSessionResult
  | { readonly ok: false; readonly error: string };

export interface CheckpointOptions {
  readonly storage?: StorageLike | null;
  readonly maxAiOrders?: number;
  readonly onCheckpoint?: (run: CampaignRun, outcome: CampaignSaveOutcome) => void;
}

export function activeCampaignBattle(run: CampaignRun): CampaignBattleRuntime | null {
  if (run.stage === "red_gorge") return run.redGorge;
  if (run.stage === "twin_fords") return run.twinFords;
  return null;
}

export function isCampaignComputerTurn(run: CampaignRun): boolean {
  const battle = activeCampaignBattle(run);
  return Boolean(battle && !battle.state.outcome && battle.state.activeSide !== battle.scenario.soloSide);
}

function persist(run: CampaignRun, options?: CheckpointOptions): CampaignSaveOutcome | null {
  if (!options || (options.storage === undefined && !options.onCheckpoint)) return null;
  const outcome = saveCampaignCheckpoint(run, options.storage);
  options.onCheckpoint?.(run, outcome);
  return outcome;
}

export function advanceCampaignAiTurn(
  run: CampaignRun,
  options?: CheckpointOptions,
  preceding: readonly CampaignOrderStep[] = [],
): CampaignActionResult {
  let current = run;
  const steps = [...preceding];
  let lastCheckpoint: CampaignSaveOutcome | null = null;
  const battle = activeCampaignBattle(current);
  const hasCustomCap = options?.maxAiOrders !== undefined;
  const limit = options?.maxAiOrders ?? ((battle?.scenario.startingUnits.length ?? 0) + 2);

  for (let order = 0; isCampaignComputerTurn(current) && order < limit; order++) {
    const active = activeCampaignBattle(current)!;
    const policy = `${active.state.activeSide}_${current.veteran ? "veteran" : "standard"}` as const;
    const command = chooseNextCommand(active.state, policy, active.scenario);
    if (!command) return { ok: false, error: "The computer could not complete its turn." };
    const next = applyCampaignCommand(current, command);
    if (!next.ok) return next;
    steps.push(next.step);
    current = next.run;
    lastCheckpoint = persist(current, options) ?? lastCheckpoint;
  }
  if (!hasCustomCap && isCampaignComputerTurn(current)) {
    return { ok: false, error: "The computer could not complete its turn." };
  }
  return { ok: true, run: current, steps, checkpoint: lastCheckpoint };
}

export function startCampaignSession(seed: number, options?: CheckpointOptions, veteran = false): CampaignActionResult {
  let run: CampaignRun;
  try {
    run = createCampaignRun(seed, undefined, undefined, veteran);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Invalid campaign seed" };
  }
  const initialCheckpoint = persist(run, options);
  const advanced = advanceCampaignAiTurn(run, options);
  if (!advanced.ok) return advanced;
  return {
    ...advanced,
    checkpoint: advanced.checkpoint ?? initialCheckpoint,
  };
}

export function playCampaignOrder(
  run: CampaignRun,
  command: Command,
  options?: CheckpointOptions,
): CampaignActionResult {
  if (isCampaignComputerTurn(run)) {
    return { ok: false, error: "The computer controls this side." };
  }
  const applied = applyCampaignCommand(run, command);
  if (!applied.ok) return applied;
  const playerCheckpoint = persist(applied.run, options);
  const advanced = advanceCampaignAiTurn(applied.run, options, [applied.step]);
  if (!advanced.ok) return advanced;
  return {
    ...advanced,
    checkpoint: advanced.checkpoint ?? playerCheckpoint,
  };
}

export function confirmCampaignDecision(
  run: CampaignRun,
  choice: CampaignChoice,
  options?: CheckpointOptions,
): CampaignActionResult {
  const confirmed = confirmCampaignChoice(run, choice);
  if (!confirmed.ok) return confirmed;
  const choiceCheckpoint = persist(confirmed.run, options);
  const advanced = advanceCampaignAiTurn(confirmed.run, options);
  if (!advanced.ok) return advanced;
  return {
    ...advanced,
    checkpoint: advanced.checkpoint ?? choiceCheckpoint,
  };
}
