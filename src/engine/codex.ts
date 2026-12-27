import { forecastStrike } from "./combat";
import type { CombatForecast } from "./combat";
import { neighbors } from "./hex";
import { effectiveDefense, resonanceCodexV2, resonanceStarter, twinFordsResonanceV2 } from "./resonance";
import { roleIds } from "./types";
import type { RoleId, Scenario, Unit } from "./types";

export interface CodexRoleRow {
  readonly id: RoleId;
  readonly label: string;
  readonly move: number;
  readonly minRange: number;
  readonly maxRange: number;
  readonly armor: number;
  readonly armorMitigationPct: number;
  readonly canCapture: boolean;
  readonly canRetaliate: boolean;
  readonly isIndirect: boolean;
}

export interface CodexMatchupCell {
  readonly attacker: RoleId;
  readonly defender: RoleId;
  readonly matchupTwice: number;
  readonly multiplier: number;
}

export interface CodexTerrainRow {
  readonly id: string;
  readonly label: string;
  readonly defenseStars: number;
  readonly defenseMitigationPct: number;
  readonly moveCost: Readonly<Record<RoleId, number | null>>;
}

export interface CodexResonanceSummary {
  readonly starterName: string;
  readonly starterStartingQuartz: number;
  readonly scatterLossThreshold: number;
  readonly recoveryBlockedLossThreshold: number;
  readonly shelterRange: readonly [number, number];
  readonly shelterAllowAfterMove: boolean;
  readonly shelterStars: { readonly tuned: number; readonly quartz: number };
  readonly fractureRange: readonly [number, number];
  readonly fractureAllowAfterMove: boolean;
  readonly fractureIgnoredStars: { readonly tuned: number; readonly quartz: number };
  readonly codexV2Name: string;
  readonly bridgeMemory: {
    readonly wardStars: number;
    readonly expiresAfterCasterTurns: number;
    readonly maxImprintsPerBridge: number;
    readonly requiresTuned: boolean;
  };
  readonly paladinConductor: {
    readonly hostUnitIds: readonly string[];
    readonly passiveDefenseStars: number;
    readonly meterMax: number;
    readonly healAmount: number;
    readonly auraRadius: number;
    readonly auraDefenseStars: number;
    readonly allowAfterMove: boolean;
  };
}

export interface CodexCalculatorInput {
  readonly attackerRole: RoleId;
  readonly attackerStrength: number;
  readonly bannerAura: boolean;
  readonly defenderRole: RoleId;
  readonly defenderStrength: number;
  readonly defenderTerrain: string;
  readonly wardStars: number;
  readonly conductorAuraStars: number;
  readonly defenderIsPaladinHost: boolean;
  readonly ignoredStars: number;
  readonly resonanceMode: boolean;
}

export interface CodexCalculatorResult {
  readonly forecast: CombatForecast;
  readonly matchupTwice: number;
  readonly matchupMultiplier: number;
  readonly terrainLabel: string;
  readonly terrainStars: number;
  readonly totalStars: number;
  readonly effectiveStars: number;
  readonly armorMitigationPct: number;
  readonly mitigationPct: number;
  readonly maxMitigationPct: number;
  readonly dieSides: number;
  readonly hitThreshold: number;
  readonly commanderAuraBonusHits: number;
  readonly usesResonanceContext: boolean;
}

export function buildRoleTable(scenario: Scenario): readonly CodexRoleRow[] {
  const perArmor = scenario.rules.combat.armorMitigationPct;
  return Object.freeze(
    roleIds.map((id) => {
      const role = scenario.roles[id];
      return Object.freeze({
        id,
        label: role.label,
        move: role.move,
        minRange: role.minRange,
        maxRange: role.maxRange,
        armor: role.armor,
        armorMitigationPct: role.armor * perArmor,
        canCapture: role.canCapture,
        canRetaliate: role.canRetaliate,
        isIndirect: role.isIndirect,
      });
    }),
  );
}

export function buildMatchupMatrix(scenario: Scenario): readonly (readonly CodexMatchupCell[])[] {
  const table = scenario.rules.combat.matchupTwice;
  const fallback = table.default ?? 2;
  return Object.freeze(
    roleIds.map((attacker) =>
      Object.freeze(
        roleIds.map((defender) => {
          const matchupTwice = table[`${attacker}_vs_${defender}`] ?? fallback;
          return Object.freeze({
            attacker,
            defender,
            matchupTwice,
            multiplier: matchupTwice / 2,
          });
        }),
      ),
    ),
  );
}

export function buildTerrainTable(scenario: Scenario): readonly CodexTerrainRow[] {
  const perStar = scenario.rules.combat.terrainStarMitigationPct;
  return Object.freeze(
    Object.entries(scenario.terrainTypes).map(([id, terrain]) =>
      Object.freeze({
        id,
        label: terrain.label,
        defenseStars: terrain.defenseStars,
        defenseMitigationPct: terrain.defenseStars * perStar,
        moveCost: terrain.moveCost,
      }),
    ),
  );
}

export function buildResonanceCodexSummary(): CodexResonanceSummary {
  const starter = resonanceStarter.rules;
  const v2 = resonanceCodexV2.rules;
  const infWorking = starter.roleWorkings.infantry;
  const batWorking = starter.roleWorkings.battery;
  if (infWorking.working !== "shelter_chord" || batWorking.working !== "fracture_note") {
    throw new Error("Resonance starter fixture missing shelter_chord or fracture_note working");
  }
  if (!v2.bridgeMemory || !v2.paladinConductor) {
    throw new Error("Resonance Codex v2 fixture missing bridgeMemory or paladinConductor rules");
  }
  return Object.freeze({
    starterName: resonanceStarter.name,
    starterStartingQuartz: starter.startingQuartz.attacker,
    scatterLossThreshold: starter.scatterLossThreshold,
    recoveryBlockedLossThreshold: starter.recoveryBlockedLossThreshold,
    shelterRange: Object.freeze([infWorking.minRange, infWorking.maxRange] as const),
    shelterAllowAfterMove: infWorking.allowAfterMove,
    shelterStars: infWorking.wardStars,
    fractureRange: Object.freeze([batWorking.minRange, batWorking.maxRange] as const),
    fractureAllowAfterMove: batWorking.allowAfterMove,
    fractureIgnoredStars: batWorking.ignoredStars,
    codexV2Name: resonanceCodexV2.name,
    bridgeMemory: Object.freeze({
      wardStars: v2.bridgeMemory.wardStars,
      expiresAfterCasterTurns: v2.bridgeMemory.expiresAfterCasterTurns,
      maxImprintsPerBridge: v2.bridgeMemory.maxImprintsPerBridge,
      requiresTuned: v2.bridgeMemory.requiresTuned,
    }),
    paladinConductor: Object.freeze({
      hostUnitIds: v2.paladinConductor.hostUnitIds,
      passiveDefenseStars: v2.paladinConductor.passiveDefenseStars,
      meterMax: v2.paladinConductor.meterMax,
      healAmount: v2.paladinConductor.healAmount,
      auraRadius: v2.paladinConductor.auraRadius,
      auraDefenseStars: v2.paladinConductor.auraDefenseStars,
      allowAfterMove: v2.paladinConductor.allowAfterMove,
    }),
  });
}

function clampStrength(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(10, Math.round(value)));
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Pure closed-form combat & mitigation preview computed directly via
 * src/engine/combat.ts (forecastStrike) and src/engine/resonance.ts (effectiveDefense).
 * Zero duplicated math and zero PRNG state consumption.
 */
export function computeCodexPreview(
  scenario: Scenario,
  input: CodexCalculatorInput,
): CodexCalculatorResult {
  const usesResonanceContext =
    input.resonanceMode ||
    input.wardStars > 0 ||
    input.conductorAuraStars > 0 ||
    input.defenderIsPaladinHost ||
    input.ignoredStars > 0;

  // Use twinFordsResonanceV2 when Resonance modifiers are requested so both
  // Shelter/Fracture and Paladin Conductor stacking use the authoritative engine rules.
  const baseScenario = usesResonanceContext ? twinFordsResonanceV2 : scenario;
  const fallbackTerrain = Object.hasOwn(baseScenario.terrainTypes, input.defenderTerrain)
    ? input.defenderTerrain
    : "plain";

  // Pick a real cell matching defenderTerrain so effectiveDefense reads the fixture terrain directly.
  const defenderCell =
    baseScenario.cells.find((cell) => cell.terrain === fallbackTerrain) ??
    baseScenario.cells[0]!;
  const adjacent = neighbors(baseScenario, defenderCell);
  const attackerCell = adjacent[0] ?? baseScenario.cells.find((cell) => cell.id !== defenderCell.id)!;
  const attackerNeighbors = neighbors(baseScenario, attackerCell);
  const commanderCell =
    attackerNeighbors.find((cell) => cell.id !== defenderCell.id) ??
    baseScenario.cells.find((cell) => cell.id !== attackerCell.id && cell.id !== defenderCell.id)!;

  const atkStr = clampStrength(input.attackerStrength);
  const defStr = clampStrength(input.defenderStrength);
  const wardStars = clampInt(input.wardStars, 0, 2);
  const conductorAuraStars = clampInt(input.conductorAuraStars, 0, 1);
  const ignoredStars = clampInt(input.ignoredStars, 0, 2);

  const variant = baseScenario.resonance;
  const canAttackerTune = Boolean(variant?.rules.roleWorkings[input.attackerRole].canTune);
  const canDefenderTune = Boolean(variant?.rules.roleWorkings[input.defenderRole].canTune);
  const conductorMax = variant?.rules.paladinConductor?.meterMax ?? 6;

  const attacker: Unit = Object.freeze({
    id: "CODEX_ATK",
    name: baseScenario.roles[input.attackerRole].label,
    side: "attacker",
    role: input.attackerRole,
    hex: attackerCell.id,
    strength: atkStr,
    maxStrength: 10,
    isCommander: false,
    acted: false,
    ...(variant ? { readiness: canAttackerTune ? ("neutral" as const) : null, ward: null } : {}),
  });

  const defender: Unit = Object.freeze({
    id: "CODEX_DEF",
    name: baseScenario.roles[input.defenderRole].label,
    side: "defender",
    role: input.defenderRole,
    hex: defenderCell.id,
    strength: defStr,
    maxStrength: 10,
    isCommander: false,
    acted: false,
    ...(variant
      ? {
          readiness: canDefenderTune ? ("neutral" as const) : null,
          ward: wardStars > 0 ? Object.freeze({ stars: wardStars, expiresOnSide: "defender" as const }) : null,
          ...(input.defenderIsPaladinHost
            ? { conductor: Object.freeze({ pips: 0, maxPips: conductorMax }) }
            : {}),
          conductorAura:
            conductorAuraStars > 0
              ? Object.freeze({ stars: conductorAuraStars, expiresOnSide: "defender" as const })
              : null,
        }
      : {}),
  });

  const units: Unit[] = [attacker, defender];
  if (input.bannerAura) {
    units.push(
      Object.freeze({
        id: "CODEX_CMD",
        name: "Field Commander",
        side: "attacker",
        role: "heavy",
        hex: commanderCell.id,
        strength: 10,
        maxStrength: 10,
        isCommander: true,
        acted: false,
      }),
    );
  }

  const frozenUnits = Object.freeze(units);
  const defense = effectiveDefense(baseScenario, defender, ignoredStars);
  const forecast = forecastStrike(baseScenario, frozenUnits, attacker, defender, {
    ignoredStars,
    isFracture: ignoredStars > 0,
    resourceSpent: ignoredStars === 2 ? "tuning" : ignoredStars === 1 ? "quartz" : null,
  });

  const combat = baseScenario.rules.combat;
  const matchupTwice =
    combat.matchupTwice[`${input.attackerRole}_vs_${input.defenderRole}`] ?? combat.matchupTwice.default!;
  const terrainObj = baseScenario.terrainTypes[defenderCell.terrain]!;

  return Object.freeze({
    forecast,
    matchupTwice,
    matchupMultiplier: matchupTwice / 2,
    terrainLabel: terrainObj.label,
    terrainStars: terrainObj.defenseStars,
    totalStars: defense.totalStars,
    effectiveStars: defense.effectiveStars,
    armorMitigationPct: baseScenario.roles[input.defenderRole].armor * combat.armorMitigationPct,
    mitigationPct: defense.mitigationPct,
    maxMitigationPct: combat.maxMitigationPct,
    dieSides: combat.dieSides,
    hitThreshold: combat.hitThreshold,
    commanderAuraBonusHits: baseScenario.rules.commanderAura.bonusHits,
    usesResonanceContext,
  });
}
