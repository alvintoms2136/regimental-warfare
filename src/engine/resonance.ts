import resonanceFixture from "../../fixtures/resonance-variant.v1.json" with { type: "json" };
import resonanceV2Fixture from "../../fixtures/resonance-v2.v1.json" with { type: "json" };
import { hexDistance } from "./hex";
import { redGorge, twinFords } from "./scenario";
import type {
  BridgeMemoryRules,
  GameState,
  PaladinConductorRules,
  ResonanceResource,
  ResonanceRoleWorking,
  ResonanceVariant,
  RoleId,
  Scenario,
  Unit,
} from "./types";

function invalid(field: string): never {
  throw new Error(`Invalid resonance variant fixture at ${field}`);
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function label(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) invalid(field);
  return value;
}

function integer(value: unknown, field: string, min = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min) invalid(field);
  return value;
}

function bool(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") invalid(field);
  return value;
}

function readRoleWorking(value: unknown, role: RoleId): ResonanceRoleWorking {
  const field = `rules.roleWorkings.${role}`;
  const data = record(value, field);
  const canTune = bool(data.canTune, `${field}.canTune`);
  if (data.working === null) {
    return Object.freeze({ working: null, canTune });
  }
  const allowAfterMove = bool(data.allowAfterMove, `${field}.allowAfterMove`);
  const minRange = integer(data.minRange, `${field}.minRange`, 0);
  const maxRange = integer(data.maxRange, `${field}.maxRange`, minRange);
  if (data.working === "shelter_chord") {
    if (data.targetSide !== "friendly") invalid(`${field}.targetSide`);
    const stars = record(data.wardStars, `${field}.wardStars`);
    return Object.freeze({
      working: "shelter_chord",
      canTune,
      allowAfterMove,
      minRange,
      maxRange,
      targetSide: "friendly",
      wardStars: Object.freeze({
        tuned: integer(stars.tuned, `${field}.wardStars.tuned`, 1),
        quartz: integer(stars.quartz, `${field}.wardStars.quartz`, 1),
      }),
    });
  }
  if (data.working === "fracture_note") {
    if (data.targetSide !== "enemy") invalid(`${field}.targetSide`);
    const stars = record(data.ignoredStars, `${field}.ignoredStars`);
    return Object.freeze({
      working: "fracture_note",
      canTune,
      allowAfterMove,
      minRange,
      maxRange,
      targetSide: "enemy",
      ignoredStars: Object.freeze({
        tuned: integer(stars.tuned, `${field}.ignoredStars.tuned`, 1),
        quartz: integer(stars.quartz, `${field}.ignoredStars.quartz`, 1),
      }),
    });
  }
  invalid(`${field}.working`);
}

function readBridgeMemory(value: unknown): BridgeMemoryRules | undefined {
  if (value === undefined || value === null) return undefined;
  const field = "rules.bridgeMemory";
  const data = record(value, field);
  return Object.freeze({
    enabled: bool(data.enabled, `${field}.enabled`),
    wardStars: integer(data.wardStars, `${field}.wardStars`, 1),
    expiresAfterCasterTurns: integer(data.expiresAfterCasterTurns, `${field}.expiresAfterCasterTurns`, 1),
    maxImprintsPerBridge: integer(data.maxImprintsPerBridge, `${field}.maxImprintsPerBridge`, 1),
    requiresTuned: bool(data.requiresTuned, `${field}.requiresTuned`),
  });
}

function readPaladinConductor(value: unknown): PaladinConductorRules | undefined {
  if (value === undefined || value === null) return undefined;
  const field = "rules.paladinConductor";
  const data = record(value, field);
  if (!Array.isArray(data.hostUnitIds)) invalid(`${field}.hostUnitIds`);
  const hostUnitIds = Object.freeze(data.hostUnitIds.map((id, i) => label(id, `${field}.hostUnitIds[${i}]`)));
  return Object.freeze({
    enabled: bool(data.enabled, `${field}.enabled`),
    hostUnitIds,
    passiveDefenseStars: integer(data.passiveDefenseStars, `${field}.passiveDefenseStars`, 0),
    meterMax: integer(data.meterMax, `${field}.meterMax`, 1),
    healAmount: integer(data.healAmount, `${field}.healAmount`, 0),
    auraRadius: integer(data.auraRadius, `${field}.auraRadius`, 1),
    auraDefenseStars: integer(data.auraDefenseStars, `${field}.auraDefenseStars`, 1),
    allowAfterMove: bool(data.allowAfterMove, `${field}.allowAfterMove`),
  });
}

function readUnitStrengthOverrides(value: unknown): Readonly<Record<string, number>> | undefined {
  if (value === undefined || value === null) return undefined;
  const data = record(value, "rules.unitStrengthOverrides");
  return Object.freeze(
    Object.fromEntries(
      Object.entries(data).map(([id, str]) => [id, integer(str, `rules.unitStrengthOverrides.${id}`, 1)]),
    ),
  );
}

export function loadResonanceVariant(value: unknown): ResonanceVariant {
  const data = record(value, "root");
  const rules = record(data.rules, "rules");
  const quartz = record(rules.startingQuartz, "rules.startingQuartz");
  const workings = record(rules.roleWorkings, "rules.roleWorkings");
  const bridgeMemory = readBridgeMemory(rules.bridgeMemory);
  const paladinConductor = readPaladinConductor(rules.paladinConductor);
  const unitStrengthOverrides = readUnitStrengthOverrides(rules.unitStrengthOverrides);
  return Object.freeze({
    schemaVersion: label(data.schemaVersion, "schemaVersion"),
    variantId: label(data.variantId, "variantId"),
    variantVersion: label(data.variantVersion, "variantVersion"),
    baseScenarioId: label(data.baseScenarioId, "baseScenarioId"),
    baseScenarioVersion: label(data.baseScenarioVersion, "baseScenarioVersion"),
    baseRulesVersion: label(data.baseRulesVersion, "baseRulesVersion"),
    name: label(data.name, "name"),
    rules: Object.freeze({
      startingQuartz: Object.freeze({
        attacker: integer(quartz.attacker, "rules.startingQuartz.attacker", 0),
        defender: integer(quartz.defender, "rules.startingQuartz.defender", 0),
      }),
      scatterLossThreshold: integer(rules.scatterLossThreshold, "rules.scatterLossThreshold", 1),
      recoveryBlockedLossThreshold: integer(rules.recoveryBlockedLossThreshold, "rules.recoveryBlockedLossThreshold", 1),
      stationaryWaitSetsTuned: bool(rules.stationaryWaitSetsTuned, "rules.stationaryWaitSetsTuned"),
      moveThenWaitIsOrdinaryOrder: bool(rules.moveThenWaitIsOrdinaryOrder, "rules.moveThenWaitIsOrdinaryOrder"),
      endTurnPreservesReadiness: bool(rules.endTurnPreservesReadiness, "rules.endTurnPreservesReadiness"),
      tunedMustSpendTuning: bool(rules.tunedMustSpendTuning, "rules.tunedMustSpendTuning"),
      allowWardOverwrite: bool(rules.allowWardOverwrite, "rules.allowWardOverwrite"),
      wardConsumedOnZeroLoss: bool(rules.wardConsumedOnZeroLoss, "rules.wardConsumedOnZeroLoss"),
      wardConsumedOnRetaliation: bool(rules.wardConsumedOnRetaliation, "rules.wardConsumedOnRetaliation"),
      wardExpiresAtStartOfCastingSideTurn: bool(
        rules.wardExpiresAtStartOfCastingSideTurn,
        "rules.wardExpiresAtStartOfCastingSideTurn",
      ),
      fractureRequiresStrictMitigationReduction: bool(
        rules.fractureRequiresStrictMitigationReduction,
        "rules.fractureRequiresStrictMitigationReduction",
      ),
      commanderAuraAppliesToFracture: bool(
        rules.commanderAuraAppliesToFracture,
        "rules.commanderAuraAppliesToFracture",
      ),
      roleWorkings: Object.freeze({
        infantry: readRoleWorking(workings.infantry, "infantry"),
        heavy: readRoleWorking(workings.heavy, "heavy"),
        battery: readRoleWorking(workings.battery, "battery"),
      }),
      ...(bridgeMemory ? { bridgeMemory } : {}),
      ...(paladinConductor ? { paladinConductor } : {}),
      ...(unitStrengthOverrides ? { unitStrengthOverrides } : {}),
    }),
  });
}

export function withResonanceVariant(scenario: Scenario, variant: ResonanceVariant): Scenario {
  if (variant.baseScenarioId !== scenario.scenarioId) {
    throw new Error(`Variant ${variant.variantId} requires scenario ${variant.baseScenarioId}`);
  }
  if (variant.baseScenarioVersion !== scenario.scenarioVersion) {
    throw new Error(`Variant ${variant.variantId} requires scenario version ${variant.baseScenarioVersion}`);
  }
  if (variant.baseRulesVersion !== scenario.rulesVersion) {
    throw new Error(`Variant ${variant.variantId} requires rules version ${variant.baseRulesVersion}`);
  }
  const conductor = variant.rules.paladinConductor;
  const hostIds = conductor?.enabled ? new Set(conductor.hostUnitIds) : null;
  const overrides = variant.rules.unitStrengthOverrides;
  const startingUnits = Object.freeze(scenario.startingUnits.map((unit) => {
    const overridden = overrides && Object.hasOwn(overrides, unit.id) ? overrides[unit.id]! : unit.strength;
    return Object.freeze({
      ...unit,
      strength: overridden,
      maxStrength: Math.max(unit.maxStrength, overridden),
      readiness: variant.rules.roleWorkings[unit.role].canTune ? "neutral" as const : null,
      ward: null,
      ...(hostIds?.has(unit.id)
        ? { conductor: Object.freeze({ pips: 0, maxPips: conductor!.meterMax }) }
        : {}),
      ...(conductor?.enabled ? { conductorAura: null } : {}),
    });
  }));
  return Object.freeze({
    ...scenario,
    startingUnits,
    resonance: variant,
  });
}

export const resonanceStarter = loadResonanceVariant(resonanceFixture);
export const redGorgeResonance = withResonanceVariant(redGorge, resonanceStarter);
export const resonanceCodexV2 = loadResonanceVariant(resonanceV2Fixture);
export const twinFordsResonanceV2 = withResonanceVariant(twinFords, resonanceCodexV2);

export function effectiveDefense(scenario: Scenario, target: Unit, ignoredStars = 0) {
  const combat = scenario.rules.combat;
  const terrain = scenario.terrainTypes[scenario.cellsById[target.hex]!.terrain];
  const terrainStars = terrain.defenseStars;
  const wardStars = scenario.resonance ? (target.ward?.stars ?? 0) : 0;
  const conductor = scenario.resonance?.rules.paladinConductor;
  const passiveStars = conductor?.enabled && target.conductor ? conductor.passiveDefenseStars : 0;
  const auraStars = conductor?.enabled ? (target.conductorAura?.stars ?? 0) : 0;

  // Codex p. 6 precedence: apply Fracture to terrain first, then Shelter Ward;
  // compare remaining Shelter with Paladin's temporary aura and take the larger;
  // add the Paladin host's passive separately. Identical to starter when conductor is off.
  const ignoredTerrain = Math.min(terrainStars, ignoredStars);
  const remainingTerrain = terrainStars - ignoredTerrain;
  const remainingIgnored = ignoredStars - ignoredTerrain;
  const remainingWard = Math.max(0, wardStars - remainingIgnored);
  const tempBonus = Math.max(remainingWard, auraStars);
  const effectiveStars = remainingTerrain + tempBonus + passiveStars;
  const totalStars = terrainStars + Math.max(wardStars, auraStars) + passiveStars;

  const mitigationPct = Math.min(
    combat.maxMitigationPct,
    scenario.roles[target.role].armor * combat.armorMitigationPct +
      effectiveStars * combat.terrainStarMitigationPct,
  );
  return { effectiveStars, mitigationPct, totalStars };
}

function resolveCastCost(
  variant: ResonanceVariant,
  state: GameState,
  unit: Unit,
  payment?: ResonanceResource,
): { readonly ok: true; readonly resourceSpent: ResonanceResource } | { readonly ok: false; readonly error: string } {
  if (unit.readiness === "scattered") {
    return { ok: false, error: "Scattered — cannot cast" };
  }
  if (unit.readiness === "tuned") {
    if (payment === "quartz" && variant.rules.tunedMustSpendTuning) {
      return { ok: false, error: "Tuned regiments must spend Tuning" };
    }
    return { ok: true, resourceSpent: "tuning" };
  }
  if (unit.readiness !== "neutral") {
    return { ok: false, error: "This regiment cannot cast Resonance workings" };
  }
  if (payment === "tuning") {
    return { ok: false, error: "Regiment is not Tuned" };
  }
  if ((state.quartz?.[unit.side] ?? 0) < 1) {
    return { ok: false, error: "Needs quartz or tuning" };
  }
  return { ok: true, resourceSpent: "quartz" };
}

export function validateShelter(
  scenario: Scenario,
  state: GameState,
  caster: Unit,
  targetUnitId: string,
  moved: boolean,
  payment?: ResonanceResource,
):
  | { readonly ok: true; readonly target: Unit; readonly resourceSpent: ResonanceResource; readonly wardStars: number }
  | { readonly ok: false; readonly error: string } {
  const variant = scenario.resonance;
  if (!variant) return { ok: false, error: "Resonance workings require the Resonance variant" };
  const working = variant.rules.roleWorkings[caster.role];
  if (working.working !== "shelter_chord") {
    return { ok: false, error: "This regiment cannot cast Shelter Chord" };
  }
  if (moved && !working.allowAfterMove) {
    return { ok: false, error: "Moved this turn" };
  }
  const cost = resolveCastCost(variant, state, caster, payment);
  if (!cost.ok) return cost;
  const target = targetUnitId === caster.id ? caster : state.units.find((entry) => entry.id === targetUnitId);
  if (!target || target.side !== caster.side || target.strength <= 0) {
    return { ok: false, error: "Choose a living friendly regiment to shelter" };
  }
  const from = scenario.cellsById[caster.hex];
  const to = scenario.cellsById[target.hex];
  if (!from || !to) return { ok: false, error: "Both regiments must be on the board" };
  const distance = hexDistance(from, to);
  if (distance < working.minRange || distance > working.maxRange) {
    return { ok: false, error: "Target is out of Shelter range" };
  }
  if (!variant.rules.allowWardOverwrite && target.ward) {
    return { ok: false, error: "Target already warded" };
  }
  const wardStars = cost.resourceSpent === "tuning" ? working.wardStars.tuned : working.wardStars.quartz;
  return { ok: true, target, resourceSpent: cost.resourceSpent, wardStars };
}

export function validateFracture(
  scenario: Scenario,
  state: GameState,
  caster: Unit,
  targetUnitId: string,
  moved: boolean,
  payment?: ResonanceResource,
):
  | { readonly ok: true; readonly target: Unit; readonly resourceSpent: ResonanceResource; readonly ignoredStars: number }
  | { readonly ok: false; readonly error: string } {
  const variant = scenario.resonance;
  if (!variant) return { ok: false, error: "Resonance workings require the Resonance variant" };
  const working = variant.rules.roleWorkings[caster.role];
  if (working.working !== "fracture_note") {
    return { ok: false, error: "This regiment cannot cast Fracture Note" };
  }
  if (moved && !working.allowAfterMove) {
    return { ok: false, error: "Moved this turn" };
  }
  const cost = resolveCastCost(variant, state, caster, payment);
  if (!cost.ok) return cost;
  const target = state.units.find((entry) => entry.id === targetUnitId);
  if (!target || target.side === caster.side || target.strength <= 0) {
    return { ok: false, error: "Choose a living enemy target" };
  }
  const from = scenario.cellsById[caster.hex];
  const to = scenario.cellsById[target.hex];
  if (!from || !to) return { ok: false, error: "Both regiments must be on the board" };
  const distance = hexDistance(from, to);
  if (distance < working.minRange || distance > working.maxRange) {
    return { ok: false, error: "The target is out of range" };
  }
  const ignoredStars = cost.resourceSpent === "tuning" ? working.ignoredStars.tuned : working.ignoredStars.quartz;
  if (variant.rules.fractureRequiresStrictMitigationReduction) {
    const ordinary = effectiveDefense(scenario, target, 0);
    const fractured = effectiveDefense(scenario, target, ignoredStars);
    if (fractured.mitigationPct >= ordinary.mitigationPct) {
      return {
        ok: false,
        error: ordinary.totalStars === 0
          ? "No stars to fracture"
          : `Target at ${scenario.rules.combat.maxMitigationPct}% mitigation cap`,
      };
    }
  }
  return { ok: true, target, resourceSpent: cost.resourceSpent, ignoredStars };
}

export function validateBridgeImprint(
  scenario: Scenario,
  state: GameState,
  caster: Unit,
):
  | { readonly ok: true; readonly hex: string; readonly wardStars: number; readonly expiresAfterCasterTurns: number }
  | { readonly ok: false; readonly error: string } {
  const rules = scenario.resonance?.rules.bridgeMemory;
  if (!rules?.enabled) {
    return { ok: false, error: "Bridge Memory requires Resonance Codex v2" };
  }
  const working = scenario.resonance!.rules.roleWorkings[caster.role];
  if (working.working !== "shelter_chord") {
    return { ok: false, error: "Only infantry chorus regiments can imprint Bridge Memory" };
  }
  if (rules.requiresTuned && caster.readiness !== "tuned") {
    return { ok: false, error: "Needs Tuned readiness to imprint Bridge Memory" };
  }
  const cell = scenario.cellsById[caster.hex];
  if (!cell || cell.terrain !== "bridge") {
    return { ok: false, error: "Must stand on a bridge hex to imprint Bridge Memory" };
  }
  const existing = (state.bridgeImprints ?? []).filter((entry) => entry.hex === caster.hex).length;
  if (existing >= rules.maxImprintsPerBridge) {
    return { ok: false, error: "Bridge already holds an active imprint" };
  }
  return {
    ok: true,
    hex: caster.hex,
    wardStars: rules.wardStars,
    expiresAfterCasterTurns: rules.expiresAfterCasterTurns,
  };
}

export function validateConduct(
  scenario: Scenario,
  state: GameState,
  host: Unit,
  moved: boolean,
):
  | {
      readonly ok: true;
      readonly healed: number;
      readonly newStrength: number;
      readonly recipientIds: readonly string[];
      readonly auraStars: number;
    }
  | { readonly ok: false; readonly error: string } {
  const rules = scenario.resonance?.rules.paladinConductor;
  if (!rules?.enabled) {
    return { ok: false, error: "Paladin Conductor requires Resonance Codex v2" };
  }
  if (!host.conductor) {
    return { ok: false, error: "This regiment is not a Paladin Conductor" };
  }
  if (moved && !rules.allowAfterMove) {
    return { ok: false, error: "Moved this turn" };
  }
  if (host.conductor.pips < rules.meterMax) {
    return { ok: false, error: `Needs ${rules.meterMax}/${rules.meterMax} conductor pips (${host.conductor.pips} charged)` };
  }
  const origin = scenario.cellsById[host.hex];
  if (!origin) return { ok: false, error: "Host must be on the board" };
  const healed = Math.min(rules.healAmount, Math.max(0, host.maxStrength - host.strength));
  const newStrength = host.strength + healed;
  const recipientIds = Object.freeze(
    state.units
      .filter((ally) => {
        if (ally.side !== host.side || ally.id === host.id || ally.strength <= 0) return false;
        const cell = scenario.cellsById[ally.hex];
        return Boolean(cell && hexDistance(origin, cell) <= rules.auraRadius);
      })
      .map((ally) => ally.id)
      .sort(),
  );
  return {
    ok: true,
    healed,
    newStrength,
    recipientIds,
    auraStars: rules.auraDefenseStars,
  };
}
