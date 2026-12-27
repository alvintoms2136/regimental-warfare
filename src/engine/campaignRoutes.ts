import routesFixture from "../../fixtures/campaign-routes.v1.json" with { type: "json" };
import type { MusterEntry } from "./campaign";
import { musterForStoneGate } from "./campaignChapter3";
import { musterForAshenCauseway } from "./campaignChapter4";
import type { CampaignEnding } from "./campaignConvoy";
import {
  exportCampaignSave,
  importCampaignSave,
  toCampaignSaveFile,
} from "./campaignLog";
import type {
  CampaignBattleRuntime,
  CampaignOrderStep,
  CampaignRun,
  CampaignSaveFile,
} from "./campaignLog";
import { applyResonanceToStoneGate } from "./campaignResonanceChapter";
import {
  applyWaveCommand,
  campaignWaves,
  confirmWaveDecision,
  startWaveEncounter,
} from "./campaignWaves";
import type {
  ReserveSubstitution,
  WaveDecision,
  WaveEncounterRun,
} from "./campaignWaves";
import { applyCommand } from "./game";
import { readCommand, replayCommands } from "./replay";
import { ashenCauseway, createGameState, stoneGate } from "./scenario";
import type { Command, Outcome, Scenario } from "./types";

export const EXPEDITION_FILE_TYPE = "regimental-warfare-expedition" as const;
export const EXPEDITION_FORMAT_VERSION = "1.0.0" as const;

export type ExpeditionRouteId = "highland_ridge" | "timber_hollow";
export type CampTimingOption = "rest" | "march_early";
export type CivilianAidOption = "none" | "timber_causeway";
export type ExpeditionStage =
  | "route_select"
  | "camp_timing"
  | "stone_gate"
  | "wave2_active"
  | "ashen_causeway"
  | "expedition_complete";

export interface RouteDefinition {
  readonly id: ExpeditionRouteId;
  readonly title: string;
  readonly conditionId: string;
  readonly supplyCost: number;
  readonly summary: string;
  readonly previewEffect: string;
  readonly unitHexOverrides: Readonly<Record<string, string>>;
}

export interface CampTimingSpec {
  readonly id: CampTimingOption;
  readonly title: string;
  readonly supplyCost: number;
  readonly healPerCompany: number;
  readonly bonusRounds: number;
  readonly enemyBatteryPenalty: number;
  readonly summary: string;
  readonly previewEffect: string;
}

export interface CivilianSpecialistSpec {
  readonly id: "timber_causeway";
  readonly title: string;
  readonly requiredFamiliesFate: CampaignEnding["familiesFate"];
  readonly terrainChanges: Readonly<Record<string, string>>;
  readonly summary: string;
  readonly previewEffect: string;
}

export interface CampaignRoutesManifest {
  readonly schemaVersion: string;
  readonly routesVersion: string;
  readonly campaignId: string;
  readonly destinationScenarioId: string;
  readonly destinationScenarioVersion: string;
  readonly provisional: boolean;
  readonly supplyRules: {
    readonly fortCapturedBonus: number;
    readonly preservedCartBonus: number;
    readonly minSupplies: number;
    readonly maxSupplies: number;
  };
  readonly campTimings: Readonly<Record<CampTimingOption, CampTimingSpec>>;
  readonly civilianSpecialist: CivilianSpecialistSpec;
  readonly routes: readonly RouteDefinition[];
}

export interface RoutePreview {
  readonly routeId: ExpeditionRouteId;
  readonly title: string;
  readonly conditionId: string;
  readonly summary: string;
  readonly previewEffect: string;
  readonly startingSupplies: number;
  readonly supplyCost: number;
  readonly remainingSupplies: number;
  readonly destinationScenarioId: string;
  readonly scenario: Scenario;
  readonly placements: readonly {
    readonly unitId: string;
    readonly regimentId: string;
    readonly hex: string;
    readonly strength: number;
  }[];
}

export interface CampTimingPreview {
  readonly timing: CampTimingOption;
  readonly title: string;
  readonly summary: string;
  readonly previewEffect: string;
  readonly available: boolean;
  readonly disabledReason: string | null;
  readonly suppliesBefore: number;
  readonly supplyCost: number;
  readonly remainingSupplies: number;
  readonly healedTotal: number;
  readonly maxRounds: number;
  readonly enemyBatteryPenaltyApplied: number;
  readonly scenario: Scenario;
  readonly companies: readonly {
    readonly unitId: string;
    readonly regimentId: string;
    readonly hex: string;
    readonly beforeStrength: number;
    readonly healed: number;
    readonly strength: number;
    readonly maxStrength: number;
  }[];
}

export interface CivilianSpecialistPreview {
  readonly aid: CivilianAidOption;
  readonly title: string;
  readonly available: boolean;
  readonly applied: boolean;
  readonly disabledReason: string | null;
  readonly familiesFate: CampaignEnding["familiesFate"];
  readonly terrainChanges: readonly { readonly hex: string; readonly from: string; readonly to: string }[];
  readonly summary: string;
  readonly previewEffect: string;
  readonly scenario: Scenario;
}

export interface ExpeditionChapter3Run {
  readonly fileType: typeof EXPEDITION_FILE_TYPE;
  readonly formatVersion: typeof EXPEDITION_FORMAT_VERSION;
  readonly routesVersion: string;
  readonly seed: number;
  readonly stage: ExpeditionStage;
  readonly baseCampaign: CampaignRun;
  readonly baseMuster: readonly MusterEntry[];
  readonly startingSupplies: number;
  readonly remainingSupplies: number;
  readonly selectedRoute: RoutePreview | null;
  readonly selectedTiming: CampTimingPreview | null;
  readonly selectedAid: CivilianSpecialistPreview | null;
  readonly resonanceEnabled: boolean;
  readonly stoneGate: CampaignBattleRuntime | null;
  readonly stoneGateOutcome: Outcome | null;
  readonly waveEncounter: WaveEncounterRun | null;
  readonly chapter4Muster: readonly MusterEntry[] | null;
  readonly chapter4SupplyBonus: number;
  readonly ashenCauseway: CampaignBattleRuntime | null;
  readonly ashenCausewayOutcome: Outcome | null;
}

export interface ExpeditionSaveFile {
  readonly fileType: typeof EXPEDITION_FILE_TYPE;
  readonly formatVersion: typeof EXPEDITION_FORMAT_VERSION;
  readonly routesVersion: string;
  readonly baseCampaign: CampaignSaveFile;
  readonly chapter3: {
    readonly routeId: ExpeditionRouteId | null;
    readonly campTiming: CampTimingOption | null;
    readonly civilianAid: CivilianAidOption | null;
    readonly resonanceEnabled?: boolean;
    readonly scenarioId: string;
    readonly scenarioVersion: string;
    readonly seed: number;
    readonly commands: readonly Command[];
    readonly waveDecision?: WaveDecision | null;
    readonly reserveSubstitution?: ReserveSubstitution | null;
    readonly wave2Commands?: readonly Command[];
  };
  readonly chapter4?: {
    readonly scenarioId: string;
    readonly scenarioVersion: string;
    readonly seed: number;
    readonly commands: readonly Command[];
  };
}

type Failure = { readonly ok: false; readonly error: string };

export const campaignRoutes: CampaignRoutesManifest = Object.freeze({
  ...routesFixture,
  campTimings: Object.freeze({
    rest: Object.freeze({ ...routesFixture.campTimings.rest, id: "rest" as const }),
    march_early: Object.freeze({ ...routesFixture.campTimings.march_early, id: "march_early" as const }),
  }),
  civilianSpecialist: Object.freeze({
    ...routesFixture.civilianSpecialist,
    id: "timber_causeway" as const,
    requiredFamiliesFate: routesFixture.civilianSpecialist.requiredFamiliesFate as CampaignEnding["familiesFate"],
    terrainChanges: Object.freeze({ ...routesFixture.civilianSpecialist.terrainChanges }),
  }),
  routes: Object.freeze(
    routesFixture.routes.map((route) =>
      Object.freeze({
        ...route,
        id: route.id as ExpeditionRouteId,
        unitHexOverrides: Object.freeze({ ...route.unitHexOverrides }),
      }),
    ),
  ),
});

export function validateRoutesManifest(
  manifest: CampaignRoutesManifest = campaignRoutes,
): { readonly ok: true } | Failure {
  if (manifest.schemaVersion !== "1.0.0" || manifest.routesVersion !== "1.0.0") {
    return { ok: false, error: "Unsupported campaign routes version" };
  }
  if (
    manifest.destinationScenarioId !== stoneGate.scenarioId ||
    manifest.destinationScenarioVersion !== stoneGate.scenarioVersion
  ) {
    return { ok: false, error: "Routes destination does not match The Stone Gate" };
  }
  if (manifest.routes.length < 2) {
    return { ok: false, error: "At least two reconverging routes are required" };
  }

  for (const key of ["rest", "march_early"] as const) {
    const spec = manifest.campTimings[key];
    if (!spec || spec.id !== key) return { ok: false, error: `Missing camp timing spec: ${key}` };
    if (
      !Number.isSafeInteger(spec.supplyCost) ||
      spec.supplyCost < 0 ||
      !Number.isSafeInteger(spec.healPerCompany) ||
      spec.healPerCompany < 0 ||
      !Number.isSafeInteger(spec.bonusRounds) ||
      spec.bonusRounds < 0 ||
      !Number.isSafeInteger(spec.enemyBatteryPenalty) ||
      spec.enemyBatteryPenalty < 0
    ) {
      return { ok: false, error: `Invalid camp timing values for ${key}` };
    }
  }
  if (manifest.campTimings.march_early.supplyCost !== 0) {
    return { ok: false, error: "march_early must cost 0 supplies so a zero-supply army is never stranded" };
  }

  for (const [hex, terrain] of Object.entries(manifest.civilianSpecialist.terrainChanges)) {
    if (!stoneGate.cellsById[hex]) {
      return { ok: false, error: `Unknown specialist terrain hex ${hex}` };
    }
    if (!Object.hasOwn(stoneGate.terrainTypes, terrain)) {
      return { ok: false, error: `Unknown specialist terrain type ${terrain} at ${hex}` };
    }
  }

  const seenIds = new Set<string>();
  const seenConditions = new Set<string>();
  const attackerSlots = new Map(
    stoneGate.startingUnits.filter((u) => u.side === stoneGate.soloSide).map((u) => [u.id, u]),
  );
  const defenderHexes = new Set(
    stoneGate.startingUnits.filter((u) => u.side !== stoneGate.soloSide).map((u) => u.hex),
  );

  for (const route of manifest.routes) {
    if (seenIds.has(route.id) || seenConditions.has(route.conditionId)) {
      return { ok: false, error: `Duplicate route identity or condition: ${route.id}` };
    }
    if (!Number.isSafeInteger(route.supplyCost) || route.supplyCost < 0) {
      return { ok: false, error: `Invalid supply cost on route ${route.id}` };
    }
    seenIds.add(route.id);
    seenConditions.add(route.conditionId);

    const usedHexes = new Set<string>(defenderHexes);
    for (const [unitId, template] of attackerSlots.entries()) {
      const hex = route.unitHexOverrides[unitId] ?? template.hex;
      const cell = stoneGate.cellsById[hex];
      if (!cell) return { ok: false, error: `Unknown hex ${hex} for ${unitId} on route ${route.id}` };
      if (stoneGate.terrainTypes[cell.terrain].moveCost[template.role] === null) {
        return { ok: false, error: `Impassable terrain ${cell.terrain} at ${hex} for ${unitId} on route ${route.id}` };
      }
      if (usedHexes.has(hex)) {
        return { ok: false, error: `Overlapping hex ${hex} on route ${route.id}` };
      }
      usedHexes.add(hex);
    }
  }

  return { ok: true };
}

export function deriveChapter3Supplies(
  ending: CampaignEnding,
  manifest: CampaignRoutesManifest = campaignRoutes,
): number {
  let supplies = 0;
  if (ending.fortTaken) supplies += manifest.supplyRules.fortCapturedBonus;
  if (ending.cartFate === "provisions_preserved") supplies += manifest.supplyRules.preservedCartBonus;
  return Math.max(manifest.supplyRules.minSupplies, Math.min(manifest.supplyRules.maxSupplies, supplies));
}

export function previewRouteApproach(
  baseScenario: Scenario,
  roster: readonly MusterEntry[],
  routeId: ExpeditionRouteId,
  startingSupplies: number,
  manifest: CampaignRoutesManifest = campaignRoutes,
): { readonly ok: true; readonly preview: RoutePreview } | Failure {
  const valid = validateRoutesManifest(manifest);
  if (!valid.ok) return valid;
  if (!Number.isSafeInteger(startingSupplies) || startingSupplies < 0) {
    return { ok: false, error: "Starting supplies must be a non-negative integer" };
  }
  const route = manifest.routes.find((entry) => entry.id === routeId);
  if (!route) return { ok: false, error: `Unknown route: ${routeId}` };
  if (startingSupplies < route.supplyCost) {
    return { ok: false, error: `Insufficient supplies for ${route.title}` };
  }

  const rosterByUnit = new Map(roster.map((entry) => [entry.unitId, entry]));
  const placements: { unitId: string; regimentId: string; hex: string; strength: number }[] = [];

  const startingUnits = baseScenario.startingUnits.map((unit) => {
    if (unit.side !== baseScenario.soloSide) return unit;
    const entry = rosterByUnit.get(unit.id);
    const hex = route.unitHexOverrides[unit.id] ?? unit.hex;
    const strength = entry ? entry.strength : unit.strength;
    placements.push(
      Object.freeze({
        unitId: unit.id,
        regimentId: entry?.regimentId ?? unit.id,
        hex,
        strength,
      }),
    );
    return Object.freeze({ ...unit, hex, strength });
  });

  const scenario: Scenario = Object.freeze({
    ...baseScenario,
    startingUnits: Object.freeze(startingUnits),
  });

  return {
    ok: true,
    preview: Object.freeze({
      routeId: route.id,
      title: route.title,
      conditionId: route.conditionId,
      summary: route.summary,
      previewEffect: route.previewEffect,
      startingSupplies,
      supplyCost: route.supplyCost,
      remainingSupplies: startingSupplies - route.supplyCost,
      destinationScenarioId: scenario.scenarioId,
      scenario,
      placements: Object.freeze(placements),
    }),
  };
}

export function previewCampTiming(
  routePreview: RoutePreview,
  timing: CampTimingOption,
  manifest: CampaignRoutesManifest = campaignRoutes,
): { readonly ok: true; readonly preview: CampTimingPreview } | Failure {
  const valid = validateRoutesManifest(manifest);
  if (!valid.ok) return valid;
  const spec = manifest.campTimings[timing];
  if (!spec) return { ok: false, error: `Unknown camp timing: ${timing}` };

  const suppliesBefore = routePreview.remainingSupplies;
  const available = suppliesBefore >= spec.supplyCost;
  const disabledReason = available
    ? null
    : `Requires ${spec.supplyCost} supply (${suppliesBefore} available) — force-march early instead.`;

  const placementByUnit = new Map(routePreview.placements.map((p) => [p.unitId, p]));
  let healedTotal = 0;
  let enemyBatteryPenaltyApplied = 0;
  const companies: {
    unitId: string;
    regimentId: string;
    hex: string;
    beforeStrength: number;
    healed: number;
    strength: number;
    maxStrength: number;
  }[] = [];

  const startingUnits = routePreview.scenario.startingUnits.map((unit) => {
    if (unit.side === routePreview.scenario.soloSide) {
      const beforeStrength = unit.strength;
      const healed = Math.min(unit.maxStrength - beforeStrength, spec.healPerCompany);
      const strength = beforeStrength + healed;
      healedTotal += healed;
      const placement = placementByUnit.get(unit.id);
      companies.push(
        Object.freeze({
          unitId: unit.id,
          regimentId: placement?.regimentId ?? unit.id,
          hex: unit.hex,
          beforeStrength,
          healed,
          strength,
          maxStrength: unit.maxStrength,
        }),
      );
      return Object.freeze({ ...unit, strength });
    }
    if (unit.role === "battery" && spec.enemyBatteryPenalty > 0) {
      const reduced = Math.max(1, unit.strength - spec.enemyBatteryPenalty);
      enemyBatteryPenaltyApplied += unit.strength - reduced;
      return Object.freeze({ ...unit, strength: reduced });
    }
    return unit;
  });

  const maxRounds = routePreview.scenario.rules.maxRounds + spec.bonusRounds;
  const scenario: Scenario = Object.freeze({
    ...routePreview.scenario,
    rules: Object.freeze({ ...routePreview.scenario.rules, maxRounds }),
    startingUnits: Object.freeze(startingUnits),
  });

  return {
    ok: true,
    preview: Object.freeze({
      timing,
      title: spec.title,
      summary: spec.summary,
      previewEffect: spec.previewEffect,
      available,
      disabledReason,
      suppliesBefore,
      supplyCost: spec.supplyCost,
      remainingSupplies: available ? suppliesBefore - spec.supplyCost : suppliesBefore,
      healedTotal,
      maxRounds,
      enemyBatteryPenaltyApplied,
      scenario,
      companies: Object.freeze(companies),
    }),
  };
}

export function previewCivilianSpecialist(
  timingPreview: CampTimingPreview,
  baseEnding: CampaignEnding,
  aid: CivilianAidOption,
  manifest: CampaignRoutesManifest = campaignRoutes,
): { readonly ok: true; readonly preview: CivilianSpecialistPreview } | Failure {
  const valid = validateRoutesManifest(manifest);
  if (!valid.ok) return valid;

  const spec = manifest.civilianSpecialist;
  if (aid === "none") {
    return {
      ok: true,
      preview: Object.freeze({
        aid: "none",
        title: "Unaided Approach",
        available: true,
        applied: false,
        disabledReason: null,
        familiesFate: baseEnding.familiesFate,
        terrainChanges: Object.freeze([]),
        summary: "Advance on The Stone Gate over its natural mountain approaches.",
        previewEffect: "Leaves the central ridge spine unchanged; always available regardless of convoy outcome.",
        scenario: timingPreview.scenario,
      }),
    };
  }

  const available = baseEnding.familiesFate === spec.requiredFamiliesFate;
  const disabledReason = available
    ? null
    : baseEnding.familiesFate === "left_behind"
      ? "Requires rescuing the stranded families before Red Gorge (supply cart was kept instead)."
      : "Rescued families were lost when the Twin Fords convoy escort broke.";

  const changes: { hex: string; from: string; to: string }[] = [];
  const nextCells = timingPreview.scenario.cells.map((cell) => {
    const replacement = spec.terrainChanges[cell.id];
    if (!replacement) return cell;
    changes.push(Object.freeze({ hex: cell.id, from: cell.terrain, to: replacement }));
    return Object.freeze({ ...cell, terrain: replacement });
  });
  const nextCellsById: Record<string, (typeof nextCells)[number] | undefined> = Object.create(null);
  for (const cell of nextCells) nextCellsById[cell.id] = cell;

  const scenario: Scenario = available
    ? Object.freeze({
        ...timingPreview.scenario,
        cells: Object.freeze(nextCells),
        cellsById: Object.freeze(nextCellsById),
      })
    : timingPreview.scenario;

  return {
    ok: true,
    preview: Object.freeze({
      aid,
      title: spec.title,
      available,
      applied: available,
      disabledReason,
      familiesFate: baseEnding.familiesFate,
      terrainChanges: Object.freeze(changes),
      summary: spec.summary,
      previewEffect: spec.previewEffect,
      scenario,
    }),
  };
}

export function startExpeditionChapter3(
  baseCampaign: CampaignRun,
  manifest: CampaignRoutesManifest = campaignRoutes,
  overrideSupplies?: number,
): { readonly ok: true; readonly expedition: ExpeditionChapter3Run } | Failure {
  const valid = validateRoutesManifest(manifest);
  if (!valid.ok) return valid;
  if (
    baseCampaign.stage !== "complete" ||
    !baseCampaign.twinFords ||
    !baseCampaign.deployment ||
    !baseCampaign.ending
  ) {
    return { ok: false, error: "Complete the two-battle Gorge to Fords campaign before entering Chapter 3" };
  }
  const mustered = musterForStoneGate(baseCampaign.twinFords.state, baseCampaign.deployment);
  if (!mustered.ok) return mustered;

  const startingSupplies =
    overrideSupplies !== undefined
      ? overrideSupplies
      : deriveChapter3Supplies(baseCampaign.ending, manifest);
  if (!Number.isSafeInteger(startingSupplies) || startingSupplies < 0) {
    return { ok: false, error: "Starting supplies must be a non-negative integer" };
  }

  return {
    ok: true,
    expedition: Object.freeze({
      fileType: EXPEDITION_FILE_TYPE,
      formatVersion: EXPEDITION_FORMAT_VERSION,
      routesVersion: manifest.routesVersion,
      seed: baseCampaign.seed,
      stage: "route_select",
      baseCampaign,
      baseMuster: mustered.roster,
      startingSupplies,
      remainingSupplies: startingSupplies,
      selectedRoute: null,
      selectedTiming: null,
      selectedAid: null,
      resonanceEnabled: false,
      stoneGate: null,
      stoneGateOutcome: null,
      waveEncounter: null,
      chapter4Muster: null,
      chapter4SupplyBonus: 0,
      ashenCauseway: null,
      ashenCausewayOutcome: null,
    }),
  };
}

export function confirmChapter3Route(
  expedition: ExpeditionChapter3Run,
  routeId: ExpeditionRouteId,
  manifest: CampaignRoutesManifest = campaignRoutes,
): { readonly ok: true; readonly expedition: ExpeditionChapter3Run } | Failure {
  if (expedition.stage !== "route_select" || expedition.selectedRoute !== null) {
    return { ok: false, error: "Chapter 3 route has already been confirmed" };
  }
  const mustered = musterForStoneGate(
    expedition.baseCampaign.twinFords!.state,
    expedition.baseCampaign.deployment!,
  );
  if (!mustered.ok) return mustered;

  const previewed = previewRouteApproach(
    mustered.scenario,
    expedition.baseMuster,
    routeId,
    expedition.startingSupplies,
    manifest,
  );
  if (!previewed.ok) return previewed;

  return {
    ok: true,
    expedition: Object.freeze({
      ...expedition,
      stage: "camp_timing",
      remainingSupplies: previewed.preview.remainingSupplies,
      selectedRoute: previewed.preview,
    }),
  };
}

function buildSlotIdentitiesFromMuster(muster: readonly MusterEntry[]): Readonly<Record<string, string>> {
  const map: Record<string, string> = {};
  for (const entry of muster) map[entry.unitId] = entry.regimentId;
  return Object.freeze(map);
}

function maybeInitWaveEncounter(
  baseMuster: readonly MusterEntry[],
  battle: CampaignBattleRuntime,
): WaveEncounterRun | null {
  if (battle.state.outcome?.winner !== battle.scenario.soloSide) return null;
  const started = startWaveEncounter(battle.scenario, battle.seed, battle.commands, {
    manifest: campaignWaves,
    slotIdentities: buildSlotIdentitiesFromMuster(baseMuster),
  });
  return started.ok ? started.encounter : null;
}

export function confirmChapter3Timing(
  expedition: ExpeditionChapter3Run,
  timing: CampTimingOption,
  manifest: CampaignRoutesManifest = campaignRoutes,
  aid: CivilianAidOption = "none",
  resonanceEnabled = false,
): { readonly ok: true; readonly expedition: ExpeditionChapter3Run } | Failure {
  if (expedition.stage !== "camp_timing" || !expedition.selectedRoute || expedition.selectedTiming !== null) {
    return { ok: false, error: "Choose a route before confirming rest or early march" };
  }
  const previewed = previewCampTiming(expedition.selectedRoute, timing, manifest);
  if (!previewed.ok) return previewed;
  if (!previewed.preview.available) {
    return { ok: false, error: previewed.preview.disabledReason ?? "Insufficient supplies to rest" };
  }
  const aided = previewCivilianSpecialist(
    previewed.preview,
    expedition.baseCampaign.ending!,
    aid,
    manifest,
  );
  if (!aided.ok) return aided;
  if (!aided.preview.available) {
    return { ok: false, error: aided.preview.disabledReason ?? "Civilian specialist is unavailable" };
  }

  let finalScenario = aided.preview.scenario;
  if (resonanceEnabled) {
    const applied = applyResonanceToStoneGate(finalScenario);
    if (!applied.ok) return applied;
    finalScenario = applied.scenario;
  }

  const battleRuntime: CampaignBattleRuntime = Object.freeze({
    scenario: finalScenario,
    seed: expedition.seed,
    state: createGameState(finalScenario, expedition.seed),
    commands: Object.freeze([]),
    events: Object.freeze([]),
  });

  return {
    ok: true,
    expedition: Object.freeze({
      ...expedition,
      stage: "stone_gate",
      remainingSupplies: previewed.preview.remainingSupplies,
      selectedTiming: previewed.preview,
      selectedAid: aided.preview,
      resonanceEnabled,
      stoneGate: battleRuntime,
      waveEncounter: null,
    }),
  };
}

export function applyExpeditionCommand(
  expedition: ExpeditionChapter3Run,
  command: Command,
): { readonly ok: true; readonly expedition: ExpeditionChapter3Run; readonly step: CampaignOrderStep } | Failure {
  if (expedition.stage !== "stone_gate" || !expedition.stoneGate) {
    return { ok: false, error: "Confirm route and camp timing before issuing Stone Gate orders" };
  }
  const normalized = readCommand(command);
  if (!normalized) return { ok: false, error: "Unsupported command" };
  const result = applyCommand(expedition.stoneGate.scenario, expedition.stoneGate.state, normalized);
  if (!result.ok) return result;
  const step: CampaignOrderStep = {
    before: expedition.stoneGate.state,
    after: result.state,
    events: result.events,
    eventOffset: expedition.stoneGate.events.length,
  };
  const nextBattle: CampaignBattleRuntime = Object.freeze({
    ...expedition.stoneGate,
    state: result.state,
    commands: Object.freeze([...expedition.stoneGate.commands, normalized]),
    events: Object.freeze([...expedition.stoneGate.events, ...result.events]),
  });
  const waveEncounter = result.state.outcome
    ? maybeInitWaveEncounter(expedition.baseMuster, nextBattle)
    : null;
  return {
    ok: true,
    step,
    expedition: Object.freeze({
      ...expedition,
      stage: result.state.outcome ? "expedition_complete" : "stone_gate",
      stoneGate: nextBattle,
      stoneGateOutcome: result.state.outcome,
      waveEncounter,
    }),
  };
}

export function confirmChapter3WaveDecision(
  expedition: ExpeditionChapter3Run,
  decision: WaveDecision,
  reserveSubstitution: ReserveSubstitution | null = null,
): { readonly ok: true; readonly expedition: ExpeditionChapter3Run } | Failure {
  if (!expedition.waveEncounter || expedition.waveEncounter.stage !== "stand_or_withdraw") {
    return { ok: false, error: "Stand-or-withdraw wave decision is not available" };
  }
  const decided = confirmWaveDecision(
    expedition.waveEncounter,
    decision,
    campaignWaves,
    reserveSubstitution,
  );
  if (!decided.ok) return decided;
  return {
    ok: true,
    expedition: Object.freeze({
      ...expedition,
      stage: decision === "stand" ? "wave2_active" : "expedition_complete",
      waveEncounter: decided.encounter,
    }),
  };
}

export function applyChapter3WaveCommand(
  expedition: ExpeditionChapter3Run,
  command: Command,
): { readonly ok: true; readonly expedition: ExpeditionChapter3Run; readonly step: CampaignOrderStep } | Failure {
  if (
    expedition.stage !== "wave2_active" ||
    !expedition.waveEncounter ||
    !expedition.waveEncounter.wave2State
  ) {
    return { ok: false, error: "Chapter 3 Wave 2 counter-attack is not active" };
  }
  const before = expedition.waveEncounter.wave2State;
  const eventOffset = expedition.waveEncounter.wave2Events.length;
  const next = applyWaveCommand(expedition.waveEncounter, command, campaignWaves);
  if (!next.ok) return next;
  const step: CampaignOrderStep = {
    before,
    after: next.encounter.wave2State!,
    events: next.events,
    eventOffset,
  };
  const baseSupplies = expedition.selectedTiming?.remainingSupplies ?? expedition.remainingSupplies;
  const remainingSupplies = baseSupplies + next.encounter.reward.supplyBonus;
  return {
    ok: true,
    step,
    expedition: Object.freeze({
      ...expedition,
      stage: next.encounter.stage === "complete" ? "expedition_complete" : "wave2_active",
      remainingSupplies,
      waveEncounter: next.encounter,
    }),
  };
}

export function startChapter4Expedition(
  expedition: ExpeditionChapter3Run,
): { readonly ok: true; readonly expedition: ExpeditionChapter3Run } | Failure {
  if (expedition.ashenCauseway !== null) {
    return { ok: false, error: "Chapter 4 (The Ashen Causeway) has already begun" };
  }
  const mustered = musterForAshenCauseway(expedition);
  if (!mustered.ok) return mustered;
  const battleRuntime: CampaignBattleRuntime = Object.freeze({
    scenario: mustered.scenario,
    seed: expedition.seed,
    state: createGameState(mustered.scenario, expedition.seed),
    commands: Object.freeze([]),
    events: Object.freeze([]),
  });
  return {
    ok: true,
    expedition: Object.freeze({
      ...expedition,
      stage: "ashen_causeway",
      chapter4Muster: mustered.roster,
      chapter4SupplyBonus: mustered.supplyBonusApplied,
      ashenCauseway: battleRuntime,
      ashenCausewayOutcome: null,
    }),
  };
}

export function applyChapter4Command(
  expedition: ExpeditionChapter3Run,
  command: Command,
): { readonly ok: true; readonly expedition: ExpeditionChapter3Run; readonly step: CampaignOrderStep } | Failure {
  if (expedition.stage !== "ashen_causeway" || !expedition.ashenCauseway) {
    return { ok: false, error: "Start Chapter 4 (The Ashen Causeway) before issuing causeway orders" };
  }
  const normalized = readCommand(command);
  if (!normalized) return { ok: false, error: "Unsupported command" };
  const result = applyCommand(expedition.ashenCauseway.scenario, expedition.ashenCauseway.state, normalized);
  if (!result.ok) return result;
  const step: CampaignOrderStep = {
    before: expedition.ashenCauseway.state,
    after: result.state,
    events: result.events,
    eventOffset: expedition.ashenCauseway.events.length,
  };
  const nextBattle: CampaignBattleRuntime = Object.freeze({
    ...expedition.ashenCauseway,
    state: result.state,
    commands: Object.freeze([...expedition.ashenCauseway.commands, normalized]),
    events: Object.freeze([...expedition.ashenCauseway.events, ...result.events]),
  });
  return {
    ok: true,
    step,
    expedition: Object.freeze({
      ...expedition,
      stage: result.state.outcome ? "expedition_complete" : "ashen_causeway",
      ashenCauseway: nextBattle,
      ashenCausewayOutcome: result.state.outcome,
    }),
  };
}

export function toExpeditionSaveFile(expedition: ExpeditionChapter3Run): ExpeditionSaveFile {
  const wave = expedition.waveEncounter;
  return Object.freeze({
    fileType: EXPEDITION_FILE_TYPE,
    formatVersion: EXPEDITION_FORMAT_VERSION,
    routesVersion: expedition.routesVersion,
    baseCampaign: toCampaignSaveFile(expedition.baseCampaign),
    chapter3: Object.freeze({
      routeId: expedition.selectedRoute?.routeId ?? null,
      campTiming: expedition.selectedTiming?.timing ?? null,
      civilianAid: expedition.selectedAid?.aid ?? null,
      ...(expedition.resonanceEnabled ? { resonanceEnabled: true } : {}),
      scenarioId: stoneGate.scenarioId,
      scenarioVersion: stoneGate.scenarioVersion,
      seed: expedition.seed,
      commands: expedition.stoneGate?.commands ?? Object.freeze([]),
      ...(wave?.decision ? { waveDecision: wave.decision } : {}),
      ...(wave?.reserveSubstitution ? { reserveSubstitution: wave.reserveSubstitution } : {}),
      ...(wave && wave.wave2Commands.length > 0 ? { wave2Commands: wave.wave2Commands } : {}),
    }),
    ...(expedition.ashenCauseway
      ? {
          chapter4: Object.freeze({
            scenarioId: ashenCauseway.scenarioId,
            scenarioVersion: ashenCauseway.scenarioVersion,
            seed: expedition.seed,
            commands: expedition.ashenCauseway.commands,
          }),
        }
      : {}),
  });
}

export function exportExpeditionSave(expedition: ExpeditionChapter3Run): string {
  return JSON.stringify(toExpeditionSaveFile(expedition));
}

export function importExpeditionSave(
  json: string,
  manifest: CampaignRoutesManifest = campaignRoutes,
): { readonly ok: true; readonly expedition: ExpeditionChapter3Run; readonly save: ExpeditionSaveFile } | Failure {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, error: "Expedition save is not valid JSON" };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Expedition save must be a JSON object" };
  }
  const data = raw as Record<string, unknown>;
  if (data.fileType !== EXPEDITION_FILE_TYPE) {
    return { ok: false, error: "Unsupported expedition save format" };
  }
  if (data.formatVersion !== EXPEDITION_FORMAT_VERSION) {
    return { ok: false, error: "Expedition save format version is unsupported" };
  }
  if (data.routesVersion !== manifest.routesVersion) {
    return { ok: false, error: "Expedition routes version does not match" };
  }
  if (typeof data.baseCampaign !== "object" || data.baseCampaign === null) {
    return { ok: false, error: "Expedition save is missing base campaign record" };
  }

  const baseImported = importCampaignSave(JSON.stringify(data.baseCampaign));
  if (!baseImported.ok) {
    return { ok: false, error: `Base campaign: ${baseImported.error}` };
  }
  const started = startExpeditionChapter3(baseImported.run, manifest);
  if (!started.ok) return started;

  const ch3 = data.chapter3 as Record<string, unknown> | undefined;
  if (!ch3 || typeof ch3 !== "object" || Array.isArray(ch3)) {
    return { ok: false, error: "Expedition save is missing Chapter 3 record" };
  }
  if (ch3.scenarioId !== stoneGate.scenarioId || ch3.scenarioVersion !== stoneGate.scenarioVersion) {
    return { ok: false, error: "Chapter 3 scenario does not match The Stone Gate" };
  }
  if (ch3.seed !== baseImported.run.seed) {
    return { ok: false, error: "Chapter 3 seed must match the campaign seed" };
  }
  if (!Array.isArray(ch3.commands)) {
    return { ok: false, error: "Chapter 3 commands must be an array" };
  }

  const parsedCommands: Command[] = [];
  for (const [index, item] of ch3.commands.entries()) {
    const cmd = readCommand(item);
    if (!cmd) return { ok: false, error: `Chapter 3 command ${index + 1} has an invalid format` };
    parsedCommands.push(cmd);
  }

  // Early checkpoints must not silently discard later decisions on import.
  if (data.chapter4 !== undefined && data.chapter4 !== null &&
      (ch3.routeId === null || ch3.campTiming == null)) {
    return { ok: false, error: "Chapter 4 cannot appear before Chapter 3 is completed" };
  }
  if ((ch3.routeId === null || ch3.campTiming == null) &&
      (ch3.waveDecision != null || ch3.reserveSubstitution != null ||
       (ch3.wave2Commands !== undefined && (!Array.isArray(ch3.wave2Commands) || ch3.wave2Commands.length > 0)) ||
       (ch3.resonanceEnabled !== undefined && ch3.resonanceEnabled !== false) ||
       (ch3.civilianAid !== undefined && ch3.civilianAid !== null && ch3.civilianAid !== "none"))) {
    return { ok: false, error: "Chapter 3 battle settings and wave orders require a confirmed camp decision" };
  }

  if (ch3.routeId === null) {
    if (ch3.campTiming !== null || parsedCommands.length > 0) {
      return { ok: false, error: "Camp timing and orders cannot appear before confirming a route" };
    }
    return {
      ok: true,
      expedition: started.expedition,
      save: toExpeditionSaveFile(started.expedition),
    };
  }

  if (ch3.routeId !== "highland_ridge" && ch3.routeId !== "timber_hollow") {
    return { ok: false, error: `Unknown Chapter 3 route: ${String(ch3.routeId)}` };
  }

  const routed = confirmChapter3Route(started.expedition, ch3.routeId, manifest);
  if (!routed.ok) return routed;

  if (ch3.campTiming === null || ch3.campTiming === undefined) {
    if (parsedCommands.length > 0) {
      return { ok: false, error: "Stone Gate orders cannot appear before confirming rest or march" };
    }
    return {
      ok: true,
      expedition: routed.expedition,
      save: toExpeditionSaveFile(routed.expedition),
    };
  }

  if (ch3.campTiming !== "rest" && ch3.campTiming !== "march_early") {
    return { ok: false, error: `Unknown camp timing: ${String(ch3.campTiming)}` };
  }
  const aidRaw = ch3.civilianAid ?? "none";
  if (aidRaw !== "none" && aidRaw !== "timber_causeway") {
    return { ok: false, error: `Unknown civilian aid option: ${String(aidRaw)}` };
  }
  const resonanceEnabled = ch3.resonanceEnabled === true;
  if (ch3.resonanceEnabled !== undefined && typeof ch3.resonanceEnabled !== "boolean") {
    return { ok: false, error: "Invalid Chapter 3 resonanceEnabled flag" };
  }

  const timed = confirmChapter3Timing(routed.expedition, ch3.campTiming, manifest, aidRaw, resonanceEnabled);
  if (!timed.ok) return timed;

  const replayed = replayCommands(timed.expedition.stoneGate!.scenario, timed.expedition.seed, parsedCommands);
  if (!replayed.ok) {
    return { ok: false, error: `Stone Gate: ${replayed.error}` };
  }

  const finalBattle: CampaignBattleRuntime = Object.freeze({
    scenario: timed.expedition.stoneGate!.scenario,
    seed: timed.expedition.seed,
    state: replayed.state,
    commands: Object.freeze(parsedCommands),
    events: Object.freeze(replayed.events),
  });
  const initialWave = replayed.state.outcome
    ? maybeInitWaveEncounter(timed.expedition.baseMuster, finalBattle)
    : null;
  let finalExpedition: ExpeditionChapter3Run = Object.freeze({
    ...timed.expedition,
    stage: replayed.state.outcome ? "expedition_complete" : "stone_gate",
    stoneGate: finalBattle,
    stoneGateOutcome: replayed.state.outcome,
    waveEncounter: initialWave,
  });

  // Replay optional Wave 2 decision, reserve substitution, and Wave 2 orders
  const waveDecisionRaw = ch3.waveDecision ?? null;
  const wave2Raw = ch3.wave2Commands ?? [];
  if (!Array.isArray(wave2Raw)) {
    return { ok: false, error: "Chapter 3 wave2Commands must be an array" };
  }
  const parsedWave2: Command[] = [];
  for (const [index, item] of wave2Raw.entries()) {
    const cmd = readCommand(item);
    if (!cmd) return { ok: false, error: `Chapter 3 Wave 2 command ${index + 1} has an invalid format` };
    parsedWave2.push(cmd);
  }

  let reserveSub: ReserveSubstitution | null = null;
  if (ch3.reserveSubstitution !== undefined && ch3.reserveSubstitution !== null) {
    const rawSub = ch3.reserveSubstitution as Record<string, unknown>;
    if (
      typeof rawSub !== "object" ||
      Array.isArray(rawSub) ||
      typeof rawSub.reserveRegimentId !== "string" ||
      typeof rawSub.targetSlotId !== "string"
    ) {
      return { ok: false, error: "Invalid Chapter 3 reserveSubstitution in save" };
    }
    reserveSub = Object.freeze({
      reserveRegimentId: rawSub.reserveRegimentId,
      targetSlotId: rawSub.targetSlotId,
    });
  }

  if (waveDecisionRaw !== null) {
    if (waveDecisionRaw !== "withdraw" && waveDecisionRaw !== "stand") {
      return { ok: false, error: `Unknown Chapter 3 waveDecision: ${String(waveDecisionRaw)}` };
    }
    const decided = confirmChapter3WaveDecision(finalExpedition, waveDecisionRaw, reserveSub);
    if (!decided.ok) return decided;
    finalExpedition = decided.expedition;
    if (waveDecisionRaw === "withdraw" && parsedWave2.length > 0) {
      return { ok: false, error: "Withdrawn Chapter 3 encounter cannot contain Wave 2 orders" };
    }
    for (const cmd of parsedWave2) {
      const next = applyChapter3WaveCommand(finalExpedition, cmd);
      if (!next.ok) return next;
      finalExpedition = next.expedition;
    }
  } else if (parsedWave2.length > 0 || reserveSub !== null) {
    return { ok: false, error: "Wave 2 orders or reserve relief cannot appear before a stand decision" };
  }

  // Replay optional Chapter 4 (The Ashen Causeway) if present in the 4-chapter save
  if (data.chapter4 !== undefined && data.chapter4 !== null) {
    if (typeof data.chapter4 !== "object" || Array.isArray(data.chapter4)) {
      return { ok: false, error: "Invalid Chapter 4 record in expedition save" };
    }
    const ch4 = data.chapter4 as Record<string, unknown>;
    if (ch4.scenarioId !== ashenCauseway.scenarioId || ch4.scenarioVersion !== ashenCauseway.scenarioVersion) {
      return { ok: false, error: "Chapter 4 scenario does not match The Ashen Causeway" };
    }
    if (ch4.seed !== baseImported.run.seed) {
      return { ok: false, error: "Chapter 4 seed must match the campaign seed" };
    }
    if (!Array.isArray(ch4.commands)) {
      return { ok: false, error: "Chapter 4 commands must be an array" };
    }
    const parsedCh4: Command[] = [];
    for (const [index, item] of ch4.commands.entries()) {
      const cmd = readCommand(item);
      if (!cmd) return { ok: false, error: `Chapter 4 command ${index + 1} has an invalid format` };
      parsedCh4.push(cmd);
    }
    const startedCh4 = startChapter4Expedition(finalExpedition);
    if (!startedCh4.ok) return startedCh4;
    finalExpedition = startedCh4.expedition;
    for (const cmd of parsedCh4) {
      const next = applyChapter4Command(finalExpedition, cmd);
      if (!next.ok) return next;
      finalExpedition = next.expedition;
    }
  }

  if (exportCampaignSave(baseImported.run) !== exportCampaignSave(finalExpedition.baseCampaign)) {
    throw new Error("Expedition replay mutated base two-battle campaign save");
  }

  return {
    ok: true,
    expedition: finalExpedition,
    save: toExpeditionSaveFile(finalExpedition),
  };
}
