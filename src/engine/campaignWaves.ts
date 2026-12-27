import wavesFixture from "../../fixtures/campaign-waves.v1.json" with { type: "json" };
import { applyCommand } from "./game";
import { readCommand, replayCommands } from "./replay";
import { createGameState, stoneGate } from "./scenario";
import type { Command, GameEvent, GameState, Outcome, RoleId, Scenario, Unit } from "./types";

export const WAVE_ENCOUNTER_FILE_TYPE = "regimental-warfare-wave-encounter" as const;
export const WAVE_ENCOUNTER_FORMAT_VERSION = "1.0.0" as const;

export type WaveDecision = "withdraw" | "stand";
export type WaveEncounterStage = "stand_or_withdraw" | "wave2_active" | "complete";
export type ReserveStatus = "ready" | "wounded" | "absent" | "exhausted" | "deployed";

export interface ReserveTemplate {
  readonly regimentId: string;
  readonly officerName: string;
  readonly name: string;
  readonly role: RoleId;
  readonly defaultStrength: number;
  readonly maxStrength: number;
}

export interface ReserveUnitState {
  readonly regimentId: string;
  readonly officerName: string;
  readonly name: string;
  readonly role: RoleId;
  readonly strength: number;
  readonly maxStrength: number;
  readonly status: ReserveStatus;
}

export interface ReserveSubstitution {
  readonly reserveRegimentId: string;
  readonly targetSlotId: string;
}

export interface WaveGarrisonEntry {
  readonly unitId: string;
  readonly regimentId: string;
  readonly name: string;
  readonly role: RoleId;
  readonly hex: string;
  readonly strength: number;
  readonly source: "wave1_survivor" | "reserve_relief";
  readonly relievedRegimentId: string | null;
}

export interface ReserveSubstitutionPreview {
  readonly reserve: ReserveUnitState;
  readonly targetSlotId: string;
  readonly targetHex: string;
  readonly targetStatus: "survivor" | "fallen";
  readonly replacedRegimentId: string;
  readonly previousStrength: number;
  readonly deployedStrength: number;
  readonly strengthDelta: number;
}

export interface WaveManifest {
  readonly schemaVersion: string;
  readonly wavesVersion: string;
  readonly sourceScenarioId: string;
  readonly sourceScenarioVersion: string;
  readonly waveScenarioId: string;
  readonly waveScenarioName: string;
  readonly provisional: boolean;
  readonly deadlineRounds: number;
  readonly standReward: {
    readonly supplyBonus: number;
    readonly honourTag: string;
    readonly summary: string;
  };
  readonly withdrawSummary: string;
  readonly defenderSlots: Readonly<Record<string, string>>;
  readonly slotIdentities: Readonly<Record<string, string>>;
  readonly reserveRelief: {
    readonly maxSubstitutions: number;
    readonly reserves: readonly ReserveTemplate[];
  };
  readonly incomingWaveAttackers: readonly {
    readonly id: string;
    readonly name: string;
    readonly side: "attacker";
    readonly role: RoleId;
    readonly hex: string;
    readonly strength: number;
    readonly maxStrength: number;
    readonly isCommander: boolean;
  }[];
}

export interface WaveRewardOutcome {
  readonly decision: WaveDecision | null;
  readonly earnedWave1Outcome: Outcome;
  readonly withdrewSafely: boolean;
  readonly waveTriggeredCount: 0 | 1;
  readonly wave2Outcome: Outcome | null;
  readonly wave2Held: boolean;
  readonly bonusAwarded: boolean;
  readonly supplyBonus: number;
  readonly honourTag: string | null;
}

export interface WaveEncounterOptions {
  readonly manifest?: WaveManifest;
  readonly slotIdentities?: Readonly<Record<string, string>>;
  readonly initialReserves?: readonly ReserveUnitState[];
}

export interface WaveEncounterRun {
  readonly fileType: typeof WAVE_ENCOUNTER_FILE_TYPE;
  readonly formatVersion: typeof WAVE_ENCOUNTER_FORMAT_VERSION;
  readonly wavesVersion: string;
  readonly seed: number;
  readonly stage: WaveEncounterStage;
  readonly deadlineRounds: number;
  readonly wave1Scenario: Scenario;
  readonly wave1State: GameState;
  readonly wave1Commands: readonly Command[];
  readonly wave1Events: readonly GameEvent[];
  readonly slotIdentities: Readonly<Record<string, string>>;
  readonly initialReserves: readonly ReserveUnitState[];
  readonly reservePool: readonly ReserveUnitState[];
  readonly reserveSubstitution: ReserveSubstitution | null;
  readonly decision: WaveDecision | null;
  readonly wave2Scenario: Scenario | null;
  readonly wave2Roster: readonly WaveGarrisonEntry[];
  readonly relievedRegiments: readonly string[];
  readonly wave2State: GameState | null;
  readonly wave2Commands: readonly Command[];
  readonly wave2Events: readonly GameEvent[];
  readonly reward: WaveRewardOutcome;
}

export interface WaveEncounterSaveFile {
  readonly fileType: typeof WAVE_ENCOUNTER_FILE_TYPE;
  readonly formatVersion: typeof WAVE_ENCOUNTER_FORMAT_VERSION;
  readonly wavesVersion: string;
  readonly seed: number;
  readonly wave1ScenarioId: string;
  readonly wave1ScenarioVersion: string;
  readonly wave1Commands: readonly Command[];
  readonly slotIdentities?: Readonly<Record<string, string>>;
  readonly initialReserves?: readonly ReserveUnitState[];
  readonly reserveSubstitution?: ReserveSubstitution | null;
  readonly decision: WaveDecision | null;
  readonly wave2Commands: readonly Command[];
}

type Failure = { readonly ok: false; readonly error: string };

const VALID_RESERVE_STATUSES = new Set<ReserveStatus>([
  "ready",
  "wounded",
  "absent",
  "exhausted",
  "deployed",
]);
const VALID_ROLES = new Set<RoleId>(["infantry", "heavy", "battery"]);

export const campaignWaves: WaveManifest = Object.freeze({
  ...wavesFixture,
  standReward: Object.freeze({ ...wavesFixture.standReward }),
  defenderSlots: Object.freeze({ ...wavesFixture.defenderSlots }),
  slotIdentities: Object.freeze({ ...wavesFixture.slotIdentities }),
  reserveRelief: Object.freeze({
    maxSubstitutions: wavesFixture.reserveRelief.maxSubstitutions,
    reserves: Object.freeze(
      wavesFixture.reserveRelief.reserves.map((r) =>
        Object.freeze({
          ...r,
          role: r.role as RoleId,
        }),
      ),
    ),
  }),
  incomingWaveAttackers: Object.freeze(
    wavesFixture.incomingWaveAttackers.map((u) =>
      Object.freeze({
        ...u,
        side: "attacker" as const,
        role: u.role as RoleId,
      }),
    ),
  ),
});

export function createDefaultReservePool(
  manifest: WaveManifest = campaignWaves,
): readonly ReserveUnitState[] {
  return Object.freeze(
    manifest.reserveRelief.reserves.map((spec) =>
      Object.freeze({
        regimentId: spec.regimentId,
        officerName: spec.officerName,
        name: spec.name,
        role: spec.role,
        strength: spec.defaultStrength,
        maxStrength: spec.maxStrength,
        status: spec.defaultStrength < spec.maxStrength ? ("wounded" as const) : ("ready" as const),
      }),
    ),
  );
}

function validateReservePool(
  reserves: readonly ReserveUnitState[],
  slotIdentities: Readonly<Record<string, string>>,
): { readonly ok: true } | Failure {
  const seenReserveIds = new Set<string>();
  const activeRegimentIds = new Set(Object.values(slotIdentities));

  for (const reserve of reserves) {
    if (!reserve.regimentId || typeof reserve.regimentId !== "string") {
      return { ok: false, error: "Reserve regimentId must be a non-empty string" };
    }
    if (seenReserveIds.has(reserve.regimentId)) {
      return { ok: false, error: `Duplicate reserve regimentId ${reserve.regimentId}` };
    }
    if (activeRegimentIds.has(reserve.regimentId)) {
      return {
        ok: false,
        error: `Reserve ${reserve.regimentId} is already deployed in Wave 1 and cannot deploy twice`,
      };
    }
    if (!VALID_ROLES.has(reserve.role)) {
      return { ok: false, error: `Unsupported reserve role for ${reserve.regimentId}` };
    }
    if (!VALID_RESERVE_STATUSES.has(reserve.status)) {
      return { ok: false, error: `Invalid reserve status for ${reserve.regimentId}` };
    }
    if (
      !Number.isSafeInteger(reserve.maxStrength) ||
      reserve.maxStrength < 1 ||
      !Number.isSafeInteger(reserve.strength) ||
      reserve.strength < 0 ||
      reserve.strength > reserve.maxStrength
    ) {
      return { ok: false, error: `Invalid reserve strength for ${reserve.regimentId}` };
    }
    if ((reserve.status === "ready" || reserve.status === "wounded") && reserve.strength === 0) {
      return { ok: false, error: `Active reserve ${reserve.regimentId} cannot have 0 Strength` };
    }
    seenReserveIds.add(reserve.regimentId);
  }
  return { ok: true };
}

export function validateWaveManifest(
  manifest: WaveManifest = campaignWaves,
  baseScenario: Scenario = stoneGate,
): { readonly ok: true } | Failure {
  if (manifest.schemaVersion !== "1.0.0" || manifest.wavesVersion !== "1.0.0") {
    return { ok: false, error: "Unsupported wave encounter manifest version" };
  }
  if (
    manifest.sourceScenarioId !== baseScenario.scenarioId ||
    manifest.sourceScenarioVersion !== baseScenario.scenarioVersion
  ) {
    return { ok: false, error: "Wave encounter manifest does not match source scenario" };
  }
  if (!Number.isSafeInteger(manifest.deadlineRounds) || manifest.deadlineRounds < 1) {
    return { ok: false, error: "Wave deadlineRounds must be a positive integer" };
  }
  if (!Number.isSafeInteger(manifest.standReward.supplyBonus) || manifest.standReward.supplyBonus < 0) {
    return { ok: false, error: "Wave supplyBonus must be a non-negative integer" };
  }
  if (
    !Number.isSafeInteger(manifest.reserveRelief.maxSubstitutions) ||
    manifest.reserveRelief.maxSubstitutions < 0
  ) {
    return { ok: false, error: "Wave maxSubstitutions must be a non-negative integer" };
  }

  const usedHexes = new Set<string>();
  const usedIds = new Set<string>();

  for (const attacker of manifest.incomingWaveAttackers) {
    if (usedIds.has(attacker.id)) return { ok: false, error: `Duplicate wave attacker id ${attacker.id}` };
    const cell = baseScenario.cellsById[attacker.hex];
    if (!cell) return { ok: false, error: `Unknown wave attacker hex ${attacker.hex}` };
    if (baseScenario.terrainTypes[cell.terrain].moveCost[attacker.role] === null) {
      return { ok: false, error: `Impassable terrain ${cell.terrain} at ${attacker.hex} for ${attacker.id}` };
    }
    if (usedHexes.has(attacker.hex)) return { ok: false, error: `Overlapping wave hex ${attacker.hex}` };
    usedIds.add(attacker.id);
    usedHexes.add(attacker.hex);
  }

  const blueUnits = baseScenario.startingUnits.filter((u) => u.side === baseScenario.soloSide);
  const seenIdentities = new Set<string>();
  for (const unit of blueUnits) {
    const hex = manifest.defenderSlots[unit.id];
    if (!hex) return { ok: false, error: `Missing wave defender slot for ${unit.id}` };
    const cell = baseScenario.cellsById[hex];
    if (!cell) return { ok: false, error: `Unknown wave defender hex ${hex} for ${unit.id}` };
    if (baseScenario.terrainTypes[cell.terrain].moveCost[unit.role] === null) {
      return { ok: false, error: `Impassable terrain ${cell.terrain} at ${hex} for ${unit.id}` };
    }
    if (usedHexes.has(hex)) return { ok: false, error: `Overlapping wave defender hex ${hex}` };
    usedHexes.add(hex);

    const regId = manifest.slotIdentities[unit.id];
    if (!regId) return { ok: false, error: `Missing persistent slot identity for ${unit.id}` };
    if (seenIdentities.has(regId)) return { ok: false, error: `Duplicate persistent slot identity ${regId}` };
    seenIdentities.add(regId);
  }

  const poolCheck = validateReservePool(createDefaultReservePool(manifest), manifest.slotIdentities);
  if (!poolCheck.ok) return poolCheck;

  return { ok: true };
}

export function previewReserveSubstitution(
  encounter: WaveEncounterRun,
  substitution: ReserveSubstitution,
  manifest: WaveManifest = campaignWaves,
): { readonly ok: true; readonly preview: ReserveSubstitutionPreview } | Failure {
  if (encounter.stage !== "stand_or_withdraw" || encounter.decision !== null) {
    return { ok: false, error: "Reserve relief can only be assigned before confirming stand or withdraw" };
  }
  if (manifest.reserveRelief.maxSubstitutions < 1) {
    return { ok: false, error: "Reserve relief is disabled for this encounter" };
  }
  if (encounter.reserveSubstitution !== null) {
    return { ok: false, error: "Reserve substitution limit already reached (max 1)" };
  }

  const reserve = encounter.reservePool.find((r) => r.regimentId === substitution.reserveRegimentId);
  if (!reserve) {
    return { ok: false, error: `Unknown reserve regiment ${substitution.reserveRegimentId}` };
  }
  if (reserve.status === "absent") {
    return { ok: false, error: `Reserve ${reserve.name} is absent and unavailable` };
  }
  if (reserve.status === "exhausted") {
    return { ok: false, error: `Reserve ${reserve.name} is exhausted and cannot deploy` };
  }
  if (reserve.status === "deployed") {
    return { ok: false, error: `Reserve ${reserve.name} is already deployed and cannot deploy twice` };
  }
  if (reserve.strength <= 0) {
    return { ok: false, error: `Reserve ${reserve.name} has no remaining Strength` };
  }

  const blueTemplate = encounter.wave1Scenario.startingUnits.find(
    (u) => u.id === substitution.targetSlotId && u.side === encounter.wave1Scenario.soloSide,
  );
  if (!blueTemplate) {
    return { ok: false, error: `Invalid reserve target slot ${substitution.targetSlotId}` };
  }
  if (blueTemplate.role !== reserve.role) {
    return {
      ok: false,
      error: `Reserve ${reserve.name} (${reserve.role}) cannot fill ${blueTemplate.id} (${blueTemplate.role})`,
    };
  }
  const targetHex = manifest.defenderSlots[blueTemplate.id];
  if (!targetHex) {
    return { ok: false, error: `Missing defender slot hex for ${blueTemplate.id}` };
  }
  const cell = encounter.wave1Scenario.cellsById[targetHex];
  if (!cell || encounter.wave1Scenario.terrainTypes[cell.terrain].moveCost[reserve.role] === null) {
    return { ok: false, error: `Defender slot ${targetHex} is impassable for ${reserve.role}` };
  }
  const attackerCollision = manifest.incomingWaveAttackers.some((a) => a.hex === targetHex);
  if (attackerCollision) {
    return { ok: false, error: `Defender slot ${targetHex} collides with incoming wave attacker` };
  }

  const replacedRegimentId = encounter.slotIdentities[blueTemplate.id] ?? blueTemplate.id;
  if (replacedRegimentId === reserve.regimentId) {
    return { ok: false, error: `Regiment ${reserve.regimentId} cannot substitute for itself` };
  }
  const alreadyInLine = Object.entries(encounter.slotIdentities).some(
    ([slotId, regId]) => slotId !== blueTemplate.id && regId === reserve.regimentId,
  );
  if (alreadyInLine) {
    return { ok: false, error: `Regiment ${reserve.regimentId} is already assigned on the line` };
  }

  const currentUnit = encounter.wave1State.units.find((u) => u.id === blueTemplate.id);
  const previousStrength = currentUnit?.strength ?? 0;

  return {
    ok: true,
    preview: Object.freeze({
      reserve,
      targetSlotId: blueTemplate.id,
      targetHex,
      targetStatus: previousStrength > 0 ? ("survivor" as const) : ("fallen" as const),
      replacedRegimentId,
      previousStrength,
      deployedStrength: Math.min(blueTemplate.maxStrength, reserve.strength),
      strengthDelta: Math.min(blueTemplate.maxStrength, reserve.strength) - previousStrength,
    }),
  };
}

function buildWave2Scenario(
  encounter: WaveEncounterRun,
  manifest: WaveManifest,
  substitution: ReserveSubstitution | null,
):
  | {
      readonly ok: true;
      readonly scenario: Scenario;
      readonly roster: readonly WaveGarrisonEntry[];
      readonly relievedRegiments: readonly string[];
      readonly nextReservePool: readonly ReserveUnitState[];
    }
  | Failure {
  let subPreview: ReserveSubstitutionPreview | null = null;
  if (substitution !== null) {
    const checked = previewReserveSubstitution(encounter, substitution, manifest);
    if (!checked.ok) return checked;
    subPreview = checked.preview;
  }

  const blueTemplates = encounter.wave1Scenario.startingUnits.filter(
    (u) => u.side === encounter.wave1Scenario.soloSide,
  );
  const defendingBlue: Unit[] = [];
  const roster: WaveGarrisonEntry[] = [];
  const relievedRegiments: string[] = [];
  const usedHexes = new Set<string>(manifest.incomingWaveAttackers.map((a) => a.hex));
  const deployedRegimentIds = new Set<string>();
  const deployedUnitIds = new Set<string>();

  for (const template of blueTemplates) {
    const wave1Unit = encounter.wave1State.units.find((u) => u.id === template.id);
    const hex = manifest.defenderSlots[template.id];
    if (!hex) return { ok: false, error: `Missing defender slot for ${template.id}` };

    const isSubstituted = subPreview !== null && subPreview.targetSlotId === template.id;
    if (isSubstituted && subPreview) {
      const cell = encounter.wave1Scenario.cellsById[hex];
      if (!cell || encounter.wave1Scenario.terrainTypes[cell.terrain].moveCost[subPreview.reserve.role] === null) {
        return { ok: false, error: `Impassable terrain at ${hex} for reserve ${subPreview.reserve.regimentId}` };
      }
      if (usedHexes.has(hex)) {
        return { ok: false, error: `Duplicate Wave 2 deployment hex ${hex}` };
      }
      if (deployedRegimentIds.has(subPreview.reserve.regimentId)) {
        return { ok: false, error: `Regiment ${subPreview.reserve.regimentId} cannot deploy twice` };
      }
      if (deployedUnitIds.has(template.id)) {
        return { ok: false, error: `Unit slot ${template.id} cannot deploy twice` };
      }
      usedHexes.add(hex);
      deployedRegimentIds.add(subPreview.reserve.regimentId);
      deployedUnitIds.add(template.id);
      if (subPreview.previousStrength > 0) {
        relievedRegiments.push(subPreview.replacedRegimentId);
      }

      defendingBlue.push(
        Object.freeze({
          id: template.id,
          name: subPreview.reserve.name,
          side: "defender" as const,
          role: subPreview.reserve.role,
          hex,
          strength: subPreview.deployedStrength,
          maxStrength: template.maxStrength,
          isCommander: false,
          acted: false,
        }),
      );
      roster.push(
        Object.freeze({
          unitId: template.id,
          regimentId: subPreview.reserve.regimentId,
          name: subPreview.reserve.name,
          role: subPreview.reserve.role,
          hex,
          strength: subPreview.deployedStrength,
          source: "reserve_relief" as const,
          relievedRegimentId: subPreview.previousStrength > 0 ? subPreview.replacedRegimentId : null,
        }),
      );
      continue;
    }

    if (!wave1Unit || wave1Unit.strength <= 0) continue;

    const regId = encounter.slotIdentities[template.id] ?? template.id;
    const cell = encounter.wave1Scenario.cellsById[hex];
    if (!cell || encounter.wave1Scenario.terrainTypes[cell.terrain].moveCost[wave1Unit.role] === null) {
      return { ok: false, error: `Impassable terrain at ${hex} for ${wave1Unit.id}` };
    }
    if (usedHexes.has(hex)) {
      return { ok: false, error: `Duplicate Wave 2 deployment hex ${hex}` };
    }
    if (deployedRegimentIds.has(regId)) {
      return { ok: false, error: `Regiment ${regId} cannot deploy twice` };
    }
    if (deployedUnitIds.has(wave1Unit.id)) {
      return { ok: false, error: `Unit slot ${wave1Unit.id} cannot deploy twice` };
    }
    usedHexes.add(hex);
    deployedRegimentIds.add(regId);
    deployedUnitIds.add(wave1Unit.id);

    defendingBlue.push(
      Object.freeze({
        // The counter-wave is a fresh, non-Resonance battle. Only the regiment
        // and its surviving strength carry forward, never a Ward or readiness.
        id: wave1Unit.id,
        name: wave1Unit.name,
        role: wave1Unit.role,
        strength: wave1Unit.strength,
        maxStrength: wave1Unit.maxStrength,
        side: "defender" as const,
        hex,
        isCommander: false,
        acted: false,
      }),
    );
    roster.push(
      Object.freeze({
        unitId: wave1Unit.id,
        regimentId: regId,
        name: wave1Unit.name,
        role: wave1Unit.role,
        hex,
        strength: wave1Unit.strength,
        source: "wave1_survivor" as const,
        relievedRegimentId: null,
      }),
    );
  }

  if (defendingBlue.length === 0) {
    return { ok: false, error: "No surviving or reserve companies remain to stand against the counter-wave" };
  }

  // Final strict anti-duplication guard: relieved regiments cannot also be on the line
  for (const relieved of relievedRegiments) {
    if (deployedRegimentIds.has(relieved)) {
      return { ok: false, error: `Relieved regiment ${relieved} cannot remain deployed` };
    }
  }

  const incomingAttackers: Unit[] = manifest.incomingWaveAttackers.map((spec) =>
    Object.freeze({
      id: spec.id,
      name: spec.name,
      side: "attacker" as const,
      role: spec.role,
      hex: spec.hex,
      strength: spec.strength,
      maxStrength: spec.maxStrength,
      isCommander: spec.isCommander,
      acted: false,
    }),
  );

  const nextReservePool = Object.freeze(
    encounter.reservePool.map((r) =>
      subPreview && r.regimentId === subPreview.reserve.regimentId
        ? Object.freeze({ ...r, status: "deployed" as const })
        : r,
    ),
  );

  const scenario: Scenario = Object.freeze({
    ...encounter.wave1Scenario,
    scenarioId: manifest.waveScenarioId,
    name: manifest.waveScenarioName,
    soloSide: "defender" as const,
    resonance: undefined,
    rules: Object.freeze({
      ...encounter.wave1Scenario.rules,
      maxRounds: manifest.deadlineRounds,
      firstSide: "attacker" as const,
    }),
    startingUnits: Object.freeze([...incomingAttackers, ...defendingBlue]),
  });

  return {
    ok: true,
    scenario,
    roster: Object.freeze(roster),
    relievedRegiments: Object.freeze(relievedRegiments),
    nextReservePool,
  };
}

function deriveReward(
  earnedWave1Outcome: Outcome,
  decision: WaveDecision | null,
  wave2Outcome: Outcome | null,
  manifest: WaveManifest,
): WaveRewardOutcome {
  if (decision === "withdraw") {
    return Object.freeze({
      decision,
      earnedWave1Outcome,
      withdrewSafely: true,
      waveTriggeredCount: 0 as const,
      wave2Outcome: null,
      wave2Held: false,
      bonusAwarded: false,
      supplyBonus: 0,
      honourTag: null,
    });
  }
  if (decision === "stand") {
    const wave2Held = wave2Outcome?.winner === "defender";
    return Object.freeze({
      decision,
      earnedWave1Outcome,
      withdrewSafely: false,
      waveTriggeredCount: 1 as const,
      wave2Outcome,
      wave2Held,
      bonusAwarded: wave2Held,
      supplyBonus: wave2Held ? manifest.standReward.supplyBonus : 0,
      honourTag: wave2Held ? manifest.standReward.honourTag : null,
    });
  }
  return Object.freeze({
    decision: null,
    earnedWave1Outcome,
    withdrewSafely: false,
    waveTriggeredCount: 0 as const,
    wave2Outcome: null,
    wave2Held: false,
    bonusAwarded: false,
    supplyBonus: 0,
    honourTag: null,
  });
}

export interface WaveDeadlinePreview {
  readonly deadlineRounds: number;
  readonly survivingCompanies: number;
  readonly incomingRegiments: number;
  readonly incomingStrength: number;
  readonly availableReserves: number;
  readonly maxSubstitutions: number;
  readonly standReward: WaveManifest["standReward"];
  readonly withdrawSummary: string;
}

export function previewWaveDeadline(
  encounter: WaveEncounterRun,
  manifest: WaveManifest = campaignWaves,
): WaveDeadlinePreview {
  const survivingCompanies = encounter.wave1State.units.filter(
    (u) => u.side === encounter.wave1Scenario.soloSide && u.strength > 0,
  ).length;
  const incomingStrength = manifest.incomingWaveAttackers.reduce((sum, u) => sum + u.strength, 0);
  const availableReserves = encounter.reservePool.filter(
    (r) => (r.status === "ready" || r.status === "wounded") && r.strength > 0,
  ).length;
  return Object.freeze({
    deadlineRounds: encounter.deadlineRounds,
    survivingCompanies,
    incomingRegiments: manifest.incomingWaveAttackers.length,
    incomingStrength,
    availableReserves,
    maxSubstitutions: manifest.reserveRelief.maxSubstitutions,
    standReward: manifest.standReward,
    withdrawSummary: manifest.withdrawSummary,
  });
}

export function startWaveEncounter(
  wave1Scenario: Scenario,
  seed: number,
  wave1Commands: readonly Command[],
  manifestOrOptions: WaveManifest | WaveEncounterOptions = campaignWaves,
): { readonly ok: true; readonly encounter: WaveEncounterRun } | Failure {
  const isOptions =
    typeof manifestOrOptions === "object" &&
    manifestOrOptions !== null &&
    !("waveScenarioId" in manifestOrOptions);
  const manifest = isOptions ? (manifestOrOptions.manifest ?? campaignWaves) : manifestOrOptions;
  const customIdentities = isOptions ? manifestOrOptions.slotIdentities : undefined;
  const customReserves = isOptions ? manifestOrOptions.initialReserves : undefined;

  const valid = validateWaveManifest(manifest, wave1Scenario);
  if (!valid.ok) return valid;

  const slotIdentities: Readonly<Record<string, string>> = Object.freeze({
    ...manifest.slotIdentities,
    ...(customIdentities ?? {}),
  });
  const blueSlots = wave1Scenario.startingUnits.filter((u) => u.side === wave1Scenario.soloSide);
  const seenSlots = new Set<string>();
  for (const unit of blueSlots) {
    const regId = slotIdentities[unit.id];
    if (!regId) return { ok: false, error: `Missing persistent regiment identity for ${unit.id}` };
    if (seenSlots.has(regId)) return { ok: false, error: `Duplicate active regiment identity ${regId}` };
    seenSlots.add(regId);
  }

  const initialReserves: readonly ReserveUnitState[] = Object.freeze(
    (customReserves ?? createDefaultReservePool(manifest)).map((r) => Object.freeze({ ...r })),
  );
  const poolCheck = validateReservePool(initialReserves, slotIdentities);
  if (!poolCheck.ok) return poolCheck;

  const replayed = replayCommands(wave1Scenario, seed, wave1Commands);
  if (!replayed.ok) return { ok: false, error: `Wave 1 replay failed: ${replayed.error}` };
  if (!replayed.state.outcome) {
    return { ok: false, error: "Wave 1 must finish before the stand-or-withdraw deadline" };
  }
  if (replayed.state.outcome.winner !== wave1Scenario.soloSide) {
    return { ok: false, error: "Stand-or-withdraw counter-wave only triggers after an earned Wave 1 victory" };
  }

  return {
    ok: true,
    encounter: Object.freeze({
      fileType: WAVE_ENCOUNTER_FILE_TYPE,
      formatVersion: WAVE_ENCOUNTER_FORMAT_VERSION,
      wavesVersion: manifest.wavesVersion,
      seed,
      stage: "stand_or_withdraw",
      deadlineRounds: manifest.deadlineRounds,
      wave1Scenario,
      wave1State: replayed.state,
      wave1Commands: Object.freeze([...wave1Commands]),
      wave1Events: Object.freeze(replayed.events),
      slotIdentities,
      initialReserves,
      reservePool: initialReserves,
      reserveSubstitution: null,
      decision: null,
      wave2Scenario: null,
      wave2Roster: Object.freeze([]),
      relievedRegiments: Object.freeze([]),
      wave2State: null,
      wave2Commands: Object.freeze([]),
      wave2Events: Object.freeze([]),
      reward: deriveReward(replayed.state.outcome, null, null, manifest),
    }),
  };
}

export function confirmWaveDecision(
  encounter: WaveEncounterRun,
  decision: WaveDecision,
  manifest: WaveManifest = campaignWaves,
  reserveSubstitution: ReserveSubstitution | null = null,
): { readonly ok: true; readonly encounter: WaveEncounterRun } | Failure {
  if (encounter.stage !== "stand_or_withdraw" || encounter.decision !== null) {
    return { ok: false, error: "Stand-or-withdraw decision has already been confirmed" };
  }
  const earned = encounter.wave1State.outcome!;

  if (decision === "withdraw") {
    if (reserveSubstitution !== null) {
      return { ok: false, error: "Cannot commit a reserve substitution when withdrawing" };
    }
    return {
      ok: true,
      encounter: Object.freeze({
        ...encounter,
        stage: "complete",
        decision: "withdraw",
        reward: deriveReward(earned, "withdraw", null, manifest),
      }),
    };
  }

  const built = buildWave2Scenario(encounter, manifest, reserveSubstitution);
  if (!built.ok) return built;
  // Advance wave 2 seed deterministically without colliding with wave 1 opening dice
  const wave2Seed = (encounter.seed ^ 0x9e3779b9) >>> 0;
  const wave2State = createGameState(built.scenario, wave2Seed);

  return {
    ok: true,
    encounter: Object.freeze({
      ...encounter,
      stage: "wave2_active",
      decision: "stand",
      reservePool: built.nextReservePool,
      reserveSubstitution: reserveSubstitution ? Object.freeze({ ...reserveSubstitution }) : null,
      wave2Scenario: built.scenario,
      wave2Roster: built.roster,
      relievedRegiments: built.relievedRegiments,
      wave2State,
      wave2Commands: Object.freeze([]),
      wave2Events: Object.freeze([]),
      reward: deriveReward(earned, "stand", null, manifest),
    }),
  };
}

export function applyWaveCommand(
  encounter: WaveEncounterRun,
  command: Command,
  manifest: WaveManifest = campaignWaves,
): { readonly ok: true; readonly encounter: WaveEncounterRun; readonly events: readonly GameEvent[] } | Failure {
  if (encounter.stage !== "wave2_active" || !encounter.wave2Scenario || !encounter.wave2State) {
    return { ok: false, error: "Wave 2 is not active" };
  }
  const normalized = readCommand(command);
  if (!normalized) return { ok: false, error: "Unsupported wave command" };
  const result = applyCommand(encounter.wave2Scenario, encounter.wave2State, normalized);
  if (!result.ok) return result;

  const wave2Outcome = result.state.outcome;
  // Once Wave 2 ends, any deployed reserve transitions from deployed -> exhausted so it cannot re-deploy.
  const nextReservePool = wave2Outcome
    ? Object.freeze(
        encounter.reservePool.map((r) =>
          r.status === "deployed" ? Object.freeze({ ...r, status: "exhausted" as const }) : r,
        ),
      )
    : encounter.reservePool;

  const nextEncounter: WaveEncounterRun = Object.freeze({
    ...encounter,
    stage: wave2Outcome ? "complete" : "wave2_active",
    reservePool: nextReservePool,
    wave2State: result.state,
    wave2Commands: Object.freeze([...encounter.wave2Commands, normalized]),
    wave2Events: Object.freeze([...encounter.wave2Events, ...result.events]),
    reward: deriveReward(encounter.wave1State.outcome!, "stand", wave2Outcome, manifest),
  });
  return { ok: true, encounter: nextEncounter, events: result.events };
}

export function exportWaveEncounterSave(encounter: WaveEncounterRun): string {
  const save: WaveEncounterSaveFile = Object.freeze({
    fileType: WAVE_ENCOUNTER_FILE_TYPE,
    formatVersion: WAVE_ENCOUNTER_FORMAT_VERSION,
    wavesVersion: encounter.wavesVersion,
    seed: encounter.seed,
    wave1ScenarioId: encounter.wave1Scenario.scenarioId,
    wave1ScenarioVersion: encounter.wave1Scenario.scenarioVersion,
    wave1Commands: encounter.wave1Commands,
    slotIdentities: encounter.slotIdentities,
    initialReserves: encounter.initialReserves,
    reserveSubstitution: encounter.reserveSubstitution,
    decision: encounter.decision,
    wave2Commands: encounter.wave2Commands,
  });
  return JSON.stringify(save);
}

function readReserveUnitState(raw: unknown): ReserveUnitState | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.regimentId !== "string" ||
    typeof r.officerName !== "string" ||
    typeof r.name !== "string" ||
    typeof r.role !== "string" ||
    !VALID_ROLES.has(r.role as RoleId) ||
    typeof r.strength !== "number" ||
    typeof r.maxStrength !== "number" ||
    typeof r.status !== "string" ||
    !VALID_RESERVE_STATUSES.has(r.status as ReserveStatus)
  ) {
    return null;
  }
  return Object.freeze({
    regimentId: r.regimentId,
    officerName: r.officerName,
    name: r.name,
    role: r.role as RoleId,
    strength: r.strength,
    maxStrength: r.maxStrength,
    status: r.status as ReserveStatus,
  });
}

function readReserveSubstitution(raw: unknown): ReserveSubstitution | null | "invalid" {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) return "invalid";
  const s = raw as Record<string, unknown>;
  if (typeof s.reserveRegimentId !== "string" || typeof s.targetSlotId !== "string") return "invalid";
  return Object.freeze({
    reserveRegimentId: s.reserveRegimentId,
    targetSlotId: s.targetSlotId,
  });
}

export function importWaveEncounterSave(
  json: string,
  wave1Scenario: Scenario = stoneGate,
  manifest: WaveManifest = campaignWaves,
): { readonly ok: true; readonly encounter: WaveEncounterRun } | Failure {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: "Wave encounter save is not valid JSON" };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Wave encounter save must be a JSON object" };
  }
  const data = raw as Record<string, unknown>;
  if (data.fileType !== WAVE_ENCOUNTER_FILE_TYPE || data.formatVersion !== WAVE_ENCOUNTER_FORMAT_VERSION) {
    return { ok: false, error: "Unsupported wave encounter save format" };
  }
  if (data.wavesVersion !== manifest.wavesVersion) {
    return { ok: false, error: "Wave encounter version does not match" };
  }
  if (typeof data.seed !== "number" || !Number.isInteger(data.seed) || data.seed < 0 || data.seed > 0xffff_ffff) {
    return { ok: false, error: "Invalid wave encounter seed" };
  }
  if (data.wave1ScenarioId !== wave1Scenario.scenarioId || data.wave1ScenarioVersion !== wave1Scenario.scenarioVersion) {
    return { ok: false, error: "Wave 1 scenario header does not match" };
  }
  if (!Array.isArray(data.wave1Commands) || !Array.isArray(data.wave2Commands)) {
    return { ok: false, error: "Wave encounter commands must be arrays" };
  }

  let slotIdentities: Readonly<Record<string, string>> | undefined;
  if (data.slotIdentities !== undefined) {
    if (typeof data.slotIdentities !== "object" || data.slotIdentities === null || Array.isArray(data.slotIdentities)) {
      return { ok: false, error: "Invalid slotIdentities map in wave save" };
    }
    const entries: Record<string, string> = {};
    for (const [k, v] of Object.entries(data.slotIdentities as Record<string, unknown>)) {
      if (typeof v !== "string") return { ok: false, error: `Invalid slot identity value for ${k}` };
      entries[k] = v;
    }
    slotIdentities = entries;
  }

  let initialReserves: ReserveUnitState[] | undefined;
  if (data.initialReserves !== undefined) {
    if (!Array.isArray(data.initialReserves)) {
      return { ok: false, error: "Invalid initialReserves array in wave save" };
    }
    initialReserves = [];
    for (const item of data.initialReserves) {
      const parsed = readReserveUnitState(item);
      if (!parsed) return { ok: false, error: "Invalid reserve state entry in wave save" };
      initialReserves.push(parsed);
    }
  }

  const reserveSub = readReserveSubstitution(data.reserveSubstitution);
  if (reserveSub === "invalid") {
    return { ok: false, error: "Invalid reserveSubstitution in wave save" };
  }

  const w1Cmds: Command[] = [];
  for (const item of data.wave1Commands) {
    const cmd = readCommand(item);
    if (!cmd) return { ok: false, error: "Invalid Wave 1 command in save" };
    w1Cmds.push(cmd);
  }
  const w2Cmds: Command[] = [];
  for (const item of data.wave2Commands) {
    const cmd = readCommand(item);
    if (!cmd) return { ok: false, error: "Invalid Wave 2 command in save" };
    w2Cmds.push(cmd);
  }

  const started = startWaveEncounter(wave1Scenario, data.seed, w1Cmds, {
    manifest,
    slotIdentities,
    initialReserves,
  });
  if (!started.ok) return started;

  if (data.decision === null) {
    if (w2Cmds.length > 0) return { ok: false, error: "Wave 2 commands cannot appear before stand/withdraw choice" };
    if (reserveSub !== null) return { ok: false, error: "Reserve substitution cannot appear before stand decision" };
    return started;
  }
  if (data.decision !== "withdraw" && data.decision !== "stand") {
    return { ok: false, error: "Unknown wave decision in save" };
  }

  const decided = confirmWaveDecision(started.encounter, data.decision, manifest, reserveSub);
  if (!decided.ok) return decided;

  if (data.decision === "withdraw") {
    if (w2Cmds.length > 0) return { ok: false, error: "Withdrawn encounter cannot contain Wave 2 commands" };
    return decided;
  }

  let current = decided.encounter;
  for (const cmd of w2Cmds) {
    const next = applyWaveCommand(current, cmd, manifest);
    if (!next.ok) return next;
    current = next.encounter;
  }
  return { ok: true, encounter: current };
}
