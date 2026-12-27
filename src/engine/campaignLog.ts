import campaign from "../../fixtures/campaign.v1.json" with { type: "json" };
import { musterForTwinFords } from "./campaign";
import type { MusterEntry } from "./campaign";
import {
  convoyEncounter,
  CROSSING_FLANK_OPTIONS,
  ESCORT_SLOT_OPTIONS,
  OPENING_CART_OPTIONS,
  previewEscortChoice,
  previewFlankDeployment,
  resolveCampaignEnding,
} from "./campaignConvoy";
import type {
  CampaignEnding,
  ConvoyEncounter,
  CrossingFlankOption,
  EscortPreview,
  EscortSlotOption,
  FlankDeployment,
  OpeningCartOption,
} from "./campaignConvoy";
import { applyCommand } from "./game";
import { readCommand, replayCommands } from "./replay";
import { createGameState, redGorge, twinFords } from "./scenario";
import type { Command, GameEvent, GameState, Scenario } from "./types";

export const CAMPAIGN_FILE_TYPE = "regimental-warfare-campaign" as const;
export const CAMPAIGN_FORMAT_VERSION = "1.0.0" as const;

export type CampaignPlan = typeof campaign;

export interface OpeningCartChoice {
  readonly step: "opening_cart";
  readonly option: OpeningCartOption;
}

export interface MusterEscortChoice {
  readonly step: "muster_escort";
  readonly option: EscortSlotOption;
}

export interface CrossingFlankChoice {
  readonly step: "crossing_flank";
  readonly option: CrossingFlankOption;
}

export type CampaignChoice = OpeningCartChoice | MusterEscortChoice | CrossingFlankChoice;

export type CampaignStage = "opening" | "red_gorge" | "muster" | "deployment" | "twin_fords" | "complete";

export interface CampaignDecisions {
  readonly openingCart: OpeningCartOption | null;
  readonly escortSlot: EscortSlotOption | null;
  readonly crossingFlank: CrossingFlankOption | null;
}

export interface CampaignBattleRecord {
  readonly scenarioId: string;
  readonly scenarioVersion: string;
  readonly seed: number;
  readonly commands: readonly Command[];
}

export interface CampaignSaveFile {
  readonly fileType: typeof CAMPAIGN_FILE_TYPE;
  readonly formatVersion: typeof CAMPAIGN_FORMAT_VERSION;
  readonly schemaVersion: string;
  readonly campaignId: string;
  readonly campaignVersion: string;
  readonly contentVersion: string;
  readonly encounterId: string;
  readonly encounterVersion: string;
  readonly rulesVersion: string;
  readonly seed: number;
  readonly veteran?: true;
  readonly choices: readonly CampaignChoice[];
  readonly battles: {
    readonly redGorge: CampaignBattleRecord;
    readonly twinFords: CampaignBattleRecord;
  };
}

export interface CampaignBattleRuntime {
  readonly scenario: Scenario;
  readonly seed: number;
  readonly state: GameState;
  readonly commands: readonly Command[];
  readonly events: readonly GameEvent[];
}

export interface CampaignMusterSummary {
  readonly scenario: Scenario;
  readonly roster: readonly MusterEntry[];
}

export interface CampaignRun {
  readonly campaignId: string;
  readonly campaignVersion: string;
  readonly contentVersion: string;
  readonly encounterId: string;
  readonly encounterVersion: string;
  readonly seed: number;
  readonly veteran?: true;
  readonly stage: CampaignStage;
  readonly choices: readonly CampaignChoice[];
  readonly decisions: CampaignDecisions;
  readonly redGorge: CampaignBattleRuntime;
  readonly muster: CampaignMusterSummary | null;
  readonly escortPreview: EscortPreview | null;
  readonly deployment: FlankDeployment | null;
  readonly twinFords: CampaignBattleRuntime | null;
  readonly ending: CampaignEnding | null;
}

export interface CampaignOrderStep {
  readonly before: GameState;
  readonly after: GameState;
  readonly events: readonly GameEvent[];
  readonly eventOffset: number;
}

type Failure = { readonly ok: false; readonly error: string };

function isSeed(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readChoice(raw: unknown): CampaignChoice | null {
  const data = record(raw);
  if (!data) return null;
  if (data.step === "opening_cart" && typeof data.option === "string" &&
      (OPENING_CART_OPTIONS as readonly string[]).includes(data.option)) {
    return Object.freeze({ step: "opening_cart", option: data.option as OpeningCartOption });
  }
  if (data.step === "muster_escort" && typeof data.option === "string" &&
      (ESCORT_SLOT_OPTIONS as readonly string[]).includes(data.option)) {
    return Object.freeze({ step: "muster_escort", option: data.option as EscortSlotOption });
  }
  if (data.step === "crossing_flank" && typeof data.option === "string" &&
      (CROSSING_FLANK_OPTIONS as readonly string[]).includes(data.option)) {
    return Object.freeze({ step: "crossing_flank", option: data.option as CrossingFlankOption });
  }
  return null;
}

function readCommands(raw: unknown, label: string): { readonly ok: true; readonly commands: readonly Command[] } | Failure {
  if (!Array.isArray(raw)) return { ok: false, error: `${label} commands must be an array` };
  const commands: Command[] = [];
  for (const [index, item] of raw.entries()) {
    const command = readCommand(item);
    if (!command) return { ok: false, error: `${label} command ${index + 1} has an invalid format` };
    commands.push(command);
  }
  return { ok: true, commands: Object.freeze(commands) };
}

function readBattleRecord(
  raw: unknown,
  label: string,
  expectedScenario: Scenario,
  expectedSeed: number,
): { readonly ok: true; readonly battle: CampaignBattleRecord } | Failure {
  const data = record(raw);
  if (!data) return { ok: false, error: `Missing ${label} battle record` };
  if (data.scenarioId !== expectedScenario.scenarioId) {
    return { ok: false, error: `${label} scenario does not match this campaign` };
  }
  if (data.scenarioVersion !== expectedScenario.scenarioVersion) {
    return { ok: false, error: `${label} scenario version does not match` };
  }
  if (!isSeed(data.seed)) {
    return { ok: false, error: `${label} seed must be an unsigned 32-bit integer` };
  }
  if (data.seed !== expectedSeed) {
    return { ok: false, error: `${label} seed must match the campaign seed` };
  }
  const commands = readCommands(data.commands, label);
  if (!commands.ok) return commands;
  return {
    ok: true,
    battle: Object.freeze({
      scenarioId: expectedScenario.scenarioId,
      scenarioVersion: expectedScenario.scenarioVersion,
      seed: data.seed,
      commands: commands.commands,
    }),
  };
}

export function createCampaignRun(
  seed: number,
  plan: CampaignPlan = campaign,
  encounter: ConvoyEncounter = convoyEncounter,
  veteran = false,
): CampaignRun {
  if (!isSeed(seed)) {
    throw new Error("A campaign seed must be an unsigned 32-bit integer");
  }
  const redGorgeBattle: CampaignBattleRuntime = Object.freeze({
    scenario: redGorge,
    seed,
    state: createGameState(redGorge, seed),
    commands: Object.freeze([]),
    events: Object.freeze([]),
  });
  return Object.freeze({
    campaignId: plan.campaignId,
    campaignVersion: plan.campaignVersion,
    contentVersion: plan.contentVersion,
    encounterId: encounter.encounterId,
    encounterVersion: encounter.encounterVersion,
    seed,
    ...(veteran ? { veteran: true as const } : {}),
    stage: "opening",
    choices: Object.freeze([]),
    decisions: Object.freeze({ openingCart: null, escortSlot: null, crossingFlank: null }),
    redGorge: redGorgeBattle,
    muster: null,
    escortPreview: null,
    deployment: null,
    twinFords: null,
    ending: null,
  });
}

export function applyCampaignCommand(
  run: CampaignRun,
  command: Command,
  plan: CampaignPlan = campaign,
): { readonly ok: true; readonly run: CampaignRun; readonly step: CampaignOrderStep } | Failure {
  const normalized = readCommand(command);
  if (!normalized) return { ok: false, error: "Unsupported command" };

  if (run.stage === "red_gorge") {
    const result = applyCommand(run.redGorge.scenario, run.redGorge.state, normalized);
    if (!result.ok) return result;
    const step: CampaignOrderStep = {
      before: run.redGorge.state,
      after: result.state,
      events: result.events,
      eventOffset: run.redGorge.events.length,
    };
    const nextRedGorge: CampaignBattleRuntime = Object.freeze({
      ...run.redGorge,
      state: result.state,
      commands: Object.freeze([...run.redGorge.commands, normalized]),
      events: Object.freeze([...run.redGorge.events, ...result.events]),
    });
    if (result.state.outcome) {
      const mustered = musterForTwinFords(result.state, plan);
      if (!mustered.ok) return mustered;
      return {
        ok: true,
        step,
        run: Object.freeze({
          ...run,
          stage: "muster",
          redGorge: nextRedGorge,
          muster: Object.freeze({ scenario: mustered.scenario, roster: mustered.roster }),
        }),
      };
    }
    return {
      ok: true,
      step,
      run: Object.freeze({ ...run, redGorge: nextRedGorge }),
    };
  }

  if (run.stage === "twin_fords" && run.twinFords && run.deployment && run.redGorge.state.outcome) {
    const result = applyCommand(run.twinFords.scenario, run.twinFords.state, normalized);
    if (!result.ok) return result;
    const step: CampaignOrderStep = {
      before: run.twinFords.state,
      after: result.state,
      events: result.events,
      eventOffset: run.twinFords.events.length,
    };
    const nextTwinFords: CampaignBattleRuntime = Object.freeze({
      ...run.twinFords,
      state: result.state,
      commands: Object.freeze([...run.twinFords.commands, normalized]),
      events: Object.freeze([...run.twinFords.events, ...result.events]),
    });
    if (result.state.outcome) {
      const resolved = resolveCampaignEnding(run.redGorge.state.outcome, result.state, run.deployment);
      if (!resolved.ok) return resolved;
      return {
        ok: true,
        step,
        run: Object.freeze({
          ...run,
          stage: "complete",
          twinFords: nextTwinFords,
          ending: resolved.ending,
        }),
      };
    }
    return {
      ok: true,
      step,
      run: Object.freeze({
        ...run,
        stage: "twin_fords",
        twinFords: nextTwinFords,
      }),
    };
  }

  if (run.stage === "opening") {
    return { ok: false, error: "Confirm the supply cart decision before starting Red Gorge" };
  }
  if (run.stage === "muster") {
    return { ok: false, error: "Assign a convoy escort at muster before giving Twin Fords orders" };
  }
  if (run.stage === "deployment") {
    return { ok: false, error: "Choose the convoy crossing flank before giving Twin Fords orders" };
  }
  return { ok: false, error: "This campaign has already ended" };
}

export function confirmCampaignChoice(
  run: CampaignRun,
  choice: CampaignChoice,
  encounter: ConvoyEncounter = convoyEncounter,
): { readonly ok: true; readonly run: CampaignRun } | Failure {
  const parsed = readChoice(choice);
  if (!parsed) return { ok: false, error: "Unsupported campaign choice" };
  if (run.choices.some((entry) => entry.step === parsed.step)) {
    return { ok: false, error: "This campaign decision has already been confirmed" };
  }

  if (parsed.step === "opening_cart") {
    if (run.stage !== "opening") {
      return { ok: false, error: "The supply cart decision can only be made before Red Gorge" };
    }
    return {
      ok: true,
      run: Object.freeze({
        ...run,
        stage: "red_gorge",
        choices: Object.freeze([...run.choices, parsed]),
        decisions: Object.freeze({ ...run.decisions, openingCart: parsed.option }),
      }),
    };
  }

  if (parsed.step === "muster_escort") {
    if (run.stage !== "muster" || !run.muster || !run.decisions.openingCart) {
      return { ok: false, error: "Red Gorge must conclude before assigning a convoy escort" };
    }
    const preview = previewEscortChoice(run.muster.roster, run.decisions.openingCart, parsed.option, encounter);
    if (!preview.ok) return preview;
    return {
      ok: true,
      run: Object.freeze({
        ...run,
        stage: "deployment",
        choices: Object.freeze([...run.choices, parsed]),
        decisions: Object.freeze({ ...run.decisions, escortSlot: parsed.option }),
        escortPreview: preview.preview,
      }),
    };
  }

  if (parsed.step === "crossing_flank") {
    if (run.stage !== "deployment" || !run.muster || !run.decisions.openingCart || !run.decisions.escortSlot) {
      return { ok: false, error: "Assign a convoy escort before choosing the crossing flank" };
    }
    const deployed = previewFlankDeployment(
      run.muster.roster,
      run.decisions.openingCart,
      run.decisions.escortSlot,
      parsed.option,
      encounter,
    );
    if (!deployed.ok) return deployed;
    const twinFordsBattle: CampaignBattleRuntime = Object.freeze({
      scenario: deployed.deployment.scenario,
      seed: run.seed,
      state: createGameState(deployed.deployment.scenario, run.seed),
      commands: Object.freeze([]),
      events: Object.freeze([]),
    });
    return {
      ok: true,
      run: Object.freeze({
        ...run,
        stage: "twin_fords",
        choices: Object.freeze([...run.choices, parsed]),
        decisions: Object.freeze({ ...run.decisions, crossingFlank: parsed.option }),
        deployment: deployed.deployment,
        twinFords: twinFordsBattle,
      }),
    };
  }

  return { ok: false, error: "Unsupported campaign choice" };
}

export function toCampaignSaveFile(run: CampaignRun): CampaignSaveFile {
  return Object.freeze({
    fileType: CAMPAIGN_FILE_TYPE,
    formatVersion: CAMPAIGN_FORMAT_VERSION,
    schemaVersion: redGorge.schemaVersion,
    campaignId: run.campaignId,
    campaignVersion: run.campaignVersion,
    contentVersion: run.contentVersion,
    encounterId: run.encounterId,
    encounterVersion: run.encounterVersion,
    rulesVersion: redGorge.rulesVersion,
    seed: run.seed,
    ...(run.veteran ? { veteran: true as const } : {}),
    choices: run.choices,
    battles: Object.freeze({
      redGorge: Object.freeze({
        scenarioId: redGorge.scenarioId,
        scenarioVersion: redGorge.scenarioVersion,
        seed: run.redGorge.seed,
        commands: run.redGorge.commands,
      }),
      twinFords: Object.freeze({
        scenarioId: twinFords.scenarioId,
        scenarioVersion: twinFords.scenarioVersion,
        seed: run.twinFords?.seed ?? run.seed,
        commands: run.twinFords?.commands ?? Object.freeze([]),
      }),
    }),
  });
}

export function exportCampaignSave(run: CampaignRun): string {
  return JSON.stringify(toCampaignSaveFile(run));
}

export function replayCampaignLog(
  save: CampaignSaveFile,
  plan: CampaignPlan = campaign,
  encounter: ConvoyEncounter = convoyEncounter,
): { readonly ok: true; readonly run: CampaignRun } | Failure {
  if (save.fileType !== CAMPAIGN_FILE_TYPE) {
    return { ok: false, error: "Unsupported campaign save format" };
  }
  if (save.formatVersion !== CAMPAIGN_FORMAT_VERSION) {
    return { ok: false, error: "Campaign save format version is unsupported" };
  }
  if (save.schemaVersion !== redGorge.schemaVersion) {
    return { ok: false, error: "Campaign schema version is unsupported" };
  }
  if (save.campaignId !== plan.campaignId) {
    return { ok: false, error: "Save is for a different campaign" };
  }
  if (save.campaignVersion !== plan.campaignVersion) {
    return { ok: false, error: "Campaign version does not match" };
  }
  if (save.contentVersion !== plan.contentVersion) {
    return { ok: false, error: "Campaign content version does not match" };
  }
  if (save.encounterId !== encounter.encounterId) {
    return { ok: false, error: "Campaign encounter does not match" };
  }
  if (save.encounterVersion !== encounter.encounterVersion) {
    return { ok: false, error: "Campaign encounter version does not match" };
  }
  if (save.rulesVersion !== redGorge.rulesVersion) {
    return { ok: false, error: "Campaign rules version does not match" };
  }
  if (!isSeed(save.seed)) {
    return { ok: false, error: "Campaign seed must be an unsigned 32-bit integer" };
  }
  if (save.battles.redGorge.scenarioId !== redGorge.scenarioId ||
      save.battles.redGorge.scenarioVersion !== redGorge.scenarioVersion ||
      save.battles.redGorge.seed !== save.seed) {
    return { ok: false, error: "Red Gorge battle header does not match this campaign" };
  }
  if (save.battles.twinFords.scenarioId !== twinFords.scenarioId ||
      save.battles.twinFords.scenarioVersion !== twinFords.scenarioVersion ||
      save.battles.twinFords.seed !== save.seed) {
    return { ok: false, error: "Twin Fords battle header does not match this campaign" };
  }

  const expectedOrder = ["opening_cart", "muster_escort", "crossing_flank"] as const;
  const validatedChoices: CampaignChoice[] = [];
  const seen = new Set<string>();
  for (const [index, rawChoice] of save.choices.entries()) {
    const parsed = readChoice(rawChoice);
    if (!parsed) return { ok: false, error: "Campaign save contains an unknown decision" };
    if (seen.has(parsed.step)) {
      return { ok: false, error: `Duplicate campaign decision for ${parsed.step}` };
    }
    if (parsed.step !== expectedOrder[index]) {
      return { ok: false, error: `Campaign decision ${parsed.step} is out of sequence` };
    }
    seen.add(parsed.step);
    validatedChoices.push(parsed);
  }

  const openingChoice = validatedChoices[0]?.step === "opening_cart" ? validatedChoices[0] : null;
  const escortChoice = validatedChoices[1]?.step === "muster_escort" ? validatedChoices[1] : null;
  const flankChoice = validatedChoices[2]?.step === "crossing_flank" ? validatedChoices[2] : null;

  if (!openingChoice) {
    if (save.battles.redGorge.commands.length > 0) {
      return { ok: false, error: "Red Gorge orders cannot appear before the supply cart decision" };
    }
    if (save.battles.twinFords.commands.length > 0) {
      return { ok: false, error: "Twin Fords orders cannot appear before Red Gorge ends" };
    }
    return { ok: true, run: createCampaignRun(save.seed, plan, encounter, Boolean(save.veteran)) };
  }

  const redGorgeReplay = replayCommands(redGorge, save.battles.redGorge.seed, save.battles.redGorge.commands);
  if (!redGorgeReplay.ok) {
    return { ok: false, error: `Red Gorge: ${redGorgeReplay.error}` };
  }
  const redGorgeRuntime: CampaignBattleRuntime = Object.freeze({
    scenario: redGorge,
    seed: save.battles.redGorge.seed,
    state: redGorgeReplay.state,
    commands: Object.freeze([...save.battles.redGorge.commands]),
    events: Object.freeze(redGorgeReplay.events),
  });

  if (!redGorgeReplay.state.outcome) {
    if (escortChoice || flankChoice) {
      return { ok: false, error: "Muster and deployment choices cannot appear before Red Gorge ends" };
    }
    if (save.battles.twinFords.commands.length > 0) {
      return { ok: false, error: "Twin Fords orders cannot appear before Red Gorge ends" };
    }
    return {
      ok: true,
      run: Object.freeze({
        campaignId: plan.campaignId,
        campaignVersion: plan.campaignVersion,
        contentVersion: plan.contentVersion,
        encounterId: encounter.encounterId,
        encounterVersion: encounter.encounterVersion,
        seed: save.seed,
        ...(save.veteran ? { veteran: true as const } : {}),
        stage: "red_gorge",
        choices: Object.freeze(validatedChoices),
        decisions: Object.freeze({ openingCart: openingChoice.option, escortSlot: null, crossingFlank: null }),
        redGorge: redGorgeRuntime,
        muster: null,
        escortPreview: null,
        deployment: null,
        twinFords: null,
        ending: null,
      }),
    };
  }

  const mustered = musterForTwinFords(redGorgeReplay.state, plan);
  if (!mustered.ok) return mustered;
  const musterSummary: CampaignMusterSummary = Object.freeze({
    scenario: mustered.scenario,
    roster: mustered.roster,
  });

  if (!escortChoice) {
    if (save.battles.twinFords.commands.length > 0) {
      return { ok: false, error: "Twin Fords orders cannot appear before escort and flank are confirmed" };
    }
    return {
      ok: true,
      run: Object.freeze({
        campaignId: plan.campaignId,
        campaignVersion: plan.campaignVersion,
        contentVersion: plan.contentVersion,
        encounterId: encounter.encounterId,
        encounterVersion: encounter.encounterVersion,
        seed: save.seed,
        ...(save.veteran ? { veteran: true as const } : {}),
        stage: "muster",
        choices: Object.freeze(validatedChoices),
        decisions: Object.freeze({ openingCart: openingChoice.option, escortSlot: null, crossingFlank: null }),
        redGorge: redGorgeRuntime,
        muster: musterSummary,
        escortPreview: null,
        deployment: null,
        twinFords: null,
        ending: null,
      }),
    };
  }

  const escortPreviewed = previewEscortChoice(musterSummary.roster, openingChoice.option, escortChoice.option, encounter);
  if (!escortPreviewed.ok) return escortPreviewed;

  if (!flankChoice) {
    if (save.battles.twinFords.commands.length > 0) {
      return { ok: false, error: "Twin Fords orders cannot appear before crossing flank is confirmed" };
    }
    return {
      ok: true,
      run: Object.freeze({
        campaignId: plan.campaignId,
        campaignVersion: plan.campaignVersion,
        contentVersion: plan.contentVersion,
        encounterId: encounter.encounterId,
        encounterVersion: encounter.encounterVersion,
        seed: save.seed,
        ...(save.veteran ? { veteran: true as const } : {}),
        stage: "deployment",
        choices: Object.freeze(validatedChoices),
        decisions: Object.freeze({
          openingCart: openingChoice.option,
          escortSlot: escortChoice.option,
          crossingFlank: null,
        }),
        redGorge: redGorgeRuntime,
        muster: musterSummary,
        escortPreview: escortPreviewed.preview,
        deployment: null,
        twinFords: null,
        ending: null,
      }),
    };
  }

  const deployed = previewFlankDeployment(
    musterSummary.roster,
    openingChoice.option,
    escortChoice.option,
    flankChoice.option,
    encounter,
  );
  if (!deployed.ok) return deployed;

  const twinFordsReplay = replayCommands(
    deployed.deployment.scenario,
    save.battles.twinFords.seed,
    save.battles.twinFords.commands,
  );
  if (!twinFordsReplay.ok) {
    return { ok: false, error: `Twin Fords: ${twinFordsReplay.error}` };
  }
  const twinFordsRuntime: CampaignBattleRuntime = Object.freeze({
    scenario: deployed.deployment.scenario,
    seed: save.battles.twinFords.seed,
    state: twinFordsReplay.state,
    commands: Object.freeze([...save.battles.twinFords.commands]),
    events: Object.freeze(twinFordsReplay.events),
  });

  let ending: CampaignEnding | null = null;
  if (twinFordsReplay.state.outcome) {
    const resolved = resolveCampaignEnding(
      redGorgeReplay.state.outcome,
      twinFordsReplay.state,
      deployed.deployment,
    );
    if (!resolved.ok) return resolved;
    ending = resolved.ending;
  }

  return {
    ok: true,
    run: Object.freeze({
      campaignId: plan.campaignId,
      campaignVersion: plan.campaignVersion,
      contentVersion: plan.contentVersion,
      encounterId: encounter.encounterId,
      encounterVersion: encounter.encounterVersion,
      seed: save.seed,
      ...(save.veteran ? { veteran: true as const } : {}),
      stage: ending ? "complete" : "twin_fords",
      choices: Object.freeze(validatedChoices),
      decisions: Object.freeze({
        openingCart: openingChoice.option,
        escortSlot: escortChoice.option,
        crossingFlank: flankChoice.option,
      }),
      redGorge: redGorgeRuntime,
      muster: musterSummary,
      escortPreview: escortPreviewed.preview,
      deployment: deployed.deployment,
      twinFords: twinFordsRuntime,
      ending,
    }),
  };
}

export function importCampaignSave(
  json: string,
  plan: CampaignPlan = campaign,
  encounter: ConvoyEncounter = convoyEncounter,
): { readonly ok: true; readonly run: CampaignRun; readonly save: CampaignSaveFile } | Failure {
  let data: Record<string, unknown> | null;
  try {
    data = record(JSON.parse(json));
  } catch {
    return { ok: false, error: "Campaign save is not valid JSON" };
  }
  if (!data) return { ok: false, error: "Campaign save must be a JSON object" };

  if (data.fileType !== CAMPAIGN_FILE_TYPE) {
    if ("mode" in data && "scenarioId" in data) {
      return { ok: false, error: "Standalone skirmish saves cannot be imported as a campaign" };
    }
    return { ok: false, error: "Unsupported campaign save format" };
  }
  if (data.variantId !== undefined || data.variantVersion !== undefined) {
    return { ok: false, error: "Campaign saves do not support optional rules variants" };
  }
  if (data.formatVersion !== CAMPAIGN_FORMAT_VERSION) {
    return { ok: false, error: "Campaign save format version is unsupported" };
  }
  if (data.schemaVersion !== redGorge.schemaVersion) {
    return { ok: false, error: "Campaign schema version is unsupported" };
  }
  if (data.campaignId !== plan.campaignId) {
    return { ok: false, error: "Save is for a different campaign" };
  }
  if (data.campaignVersion !== plan.campaignVersion) {
    return { ok: false, error: "Campaign version does not match" };
  }
  if (data.contentVersion !== plan.contentVersion) {
    return { ok: false, error: "Campaign content version does not match" };
  }
  if (data.encounterId !== encounter.encounterId) {
    return { ok: false, error: "Campaign encounter does not match" };
  }
  if (data.encounterVersion !== encounter.encounterVersion) {
    return { ok: false, error: "Campaign encounter version does not match" };
  }
  if (data.rulesVersion !== redGorge.rulesVersion) {
    return { ok: false, error: "Campaign rules version does not match" };
  }
  if (!isSeed(data.seed)) {
    return { ok: false, error: "Campaign seed must be an unsigned 32-bit integer" };
  }
  if (data.veteran !== undefined && data.veteran !== true) {
    return { ok: false, error: "Invalid campaign difficulty" };
  }
  if (!Array.isArray(data.choices)) {
    return { ok: false, error: "Campaign choices must be an array" };
  }
  const choices: CampaignChoice[] = [];
  for (const rawChoice of data.choices) {
    const choice = readChoice(rawChoice);
    if (!choice) return { ok: false, error: "Campaign save contains an unknown decision" };
    choices.push(choice);
  }

  const battles = record(data.battles);
  if (!battles) return { ok: false, error: "Campaign save is missing battle records" };
  const redGorgeRecord = readBattleRecord(battles.redGorge, "Red Gorge", redGorge, data.seed);
  if (!redGorgeRecord.ok) return redGorgeRecord;
  const twinFordsRecord = readBattleRecord(battles.twinFords, "Twin Fords", twinFords, data.seed);
  if (!twinFordsRecord.ok) return twinFordsRecord;

  const save: CampaignSaveFile = Object.freeze({
    fileType: CAMPAIGN_FILE_TYPE,
    formatVersion: CAMPAIGN_FORMAT_VERSION,
    schemaVersion: redGorge.schemaVersion,
    campaignId: plan.campaignId,
    campaignVersion: plan.campaignVersion,
    contentVersion: plan.contentVersion,
    encounterId: encounter.encounterId,
    encounterVersion: encounter.encounterVersion,
    rulesVersion: redGorge.rulesVersion,
    seed: data.seed,
    ...(data.veteran === true ? { veteran: true as const } : {}),
    choices: Object.freeze(choices),
    battles: Object.freeze({
      redGorge: redGorgeRecord.battle,
      twinFords: twinFordsRecord.battle,
    }),
  });

  const replayed = replayCampaignLog(save, plan, encounter);
  if (!replayed.ok) return replayed;
  return { ok: true, run: replayed.run, save };
}
