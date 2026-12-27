import { hexDistance } from "../engine/hex";
import type { GameState, Scenario, Unit } from "../engine/types";

export interface VeteranWeightsModel {
  readonly schemaVersion: string;
  readonly modelVersion: string;
  readonly trainedMatches: number;
  readonly trainingSamples: number;
  readonly featureNames: readonly string[];
  readonly bias: number;
  readonly weights: readonly number[];
}

export const VETERAN_FEATURE_NAMES = Object.freeze([
  "strengthDiff",
  "unitCountDiff",
  "fcHealth",
  "fcAuraTriangles",
  "fcSafety",
  "towerClockPressure",
  "infantryTowerProximity",
  "zocChokeControl",
  "coverAndRidgeControl",
  "resonanceValue",
] as const);

function dist(scenario: Scenario, a: string, b: string): number {
  return hexDistance(scenario.cellsById[a]!, scenario.cellsById[b]!);
}

function tileStars(scenario: Scenario, hex: string): number {
  return scenario.terrainTypes[scenario.cellsById[hex]!.terrain].defenseStars;
}

function unitInEnemyBatteryRange(scenario: Scenario, state: GameState, target: Unit): boolean {
  return state.units.some((u) => {
    if (u.side === target.side || u.role !== "battery" || u.strength <= 0) return false;
    const role = scenario.roles[u.role];
    const d = dist(scenario, u.hex, target.hex);
    return d >= role.minRange && d <= role.maxRange;
  });
}

// Pure deterministic 10-feature tactical position extractor from Attacker's perspective.
// Zero RNG consumption, zero DOM/React imports, works across Red Gorge, Twin Fords, Stone Gate, and Resonance.
export function extractPositionFeatures(scenario: Scenario, state: GameState): readonly number[] {
  const atk = state.units.filter((u) => u.side === "attacker" && u.strength > 0);
  const def = state.units.filter((u) => u.side === "defender" && u.strength > 0);
  const towerHex = state.tower.hex;

  const atkStr = atk.reduce((s, u) => s + u.strength, 0);
  const defStr = def.reduce((s, u) => s + u.strength, 0);
  const strengthDiff = (atkStr - defStr) / 40;
  const unitCountDiff = (atk.length - def.length) / 6;

  const fc = atk.find((u) => u.isCommander) ?? null;
  const fcHealth = fc ? fc.strength / fc.maxStrength : -1.5;

  const fcAuraTriangles = fc
    ? atk.filter((u) => u.id !== fc.id && dist(scenario, u.hex, fc.hex) === 1).length / 4
    : 0;

  let fcSafety = 0;
  if (fc) {
    const fcStars = tileStars(scenario, fc.hex);
    const batExposed = fcStars === 0 && unitInEnemyBatteryRange(scenario, state, fc);
    const meleeThreats = def.filter(
      (e) => e.role !== "battery" && dist(scenario, e.hex, fc.hex) <= scenario.roles[e.role].move + 1,
    ).length;
    fcSafety = fcStars * 0.25 - (batExposed ? 0.65 : 0) - (fc.strength <= 5 ? meleeThreats * 0.35 : meleeThreats * 0.1);
  } else {
    fcSafety = -1.5;
  }

  const towerClockPressure =
    state.tower.maxPoints > 0
      ? (state.tower.maxPoints - state.tower.remainingPoints) / state.tower.maxPoints
      : 0;

  const atkInfProx = atk
    .filter((u) => u.role === "infantry")
    .reduce((sum, u) => sum + 1 / (1 + dist(scenario, u.hex, towerHex)), 0);
  const defInfProx = def
    .filter((u) => u.role === "infantry")
    .reduce((sum, u) => sum + 1 / (1 + dist(scenario, u.hex, towerHex)), 0);
  const infantryTowerProximity = (atkInfProx - defInfProx) / 3;

  // ZoC choke control: units screening enemy infantry along approaches near the objective
  let atkZoc = 0;
  let defZoc = 0;
  for (const a of atk) {
    if (def.some((d) => dist(scenario, a.hex, d.hex) === 1 && dist(scenario, d.hex, towerHex) <= 4)) atkZoc++;
  }
  for (const d of def) {
    if (atk.some((a) => a.role === "infantry" && dist(scenario, d.hex, a.hex) === 1 && dist(scenario, a.hex, towerHex) <= 5)) defZoc++;
  }
  const zocChokeControl = (atkZoc - defZoc) / 4;

  const atkCover = atk.length ? atk.reduce((s, u) => s + tileStars(scenario, u.hex), 0) / (atk.length * 3) : 0;
  const defCover = def.length ? def.reduce((s, u) => s + tileStars(scenario, u.hex), 0) / (def.length * 3) : 0;
  const atkBatRidge = atk.some((u) => u.role === "battery" && scenario.cellsById[u.hex]?.terrain === "ridge") ? 0.06 : 0;
  const defBatRidge = def.some((u) => u.role === "battery" && scenario.cellsById[u.hex]?.terrain === "ridge") ? 0.06 : 0;
  const coverAndRidgeControl = atkCover - defCover + (atkBatRidge - defBatRidge);

  let resonanceValue = 0;
  if (scenario.resonance) {
    const hasConductor = Boolean(scenario.resonance.rules.paladinConductor?.enabled);
    const hasBridgeMemory = Boolean(scenario.resonance.rules.bridgeMemory?.enabled);
    const unitResScore = (u: Unit) => {
      const wardOrAura = hasConductor
        ? Math.max(u.ward?.stars ?? 0, u.conductorAura?.stars ?? 0)
        : (u.ward?.stars ?? 0);
      let val = wardOrAura * 0.25;
      if (u.readiness === "tuned") val += 0.2;
      else if (u.readiness === "scattered") val -= 0.25;
      if (hasConductor && u.conductor) {
        val += (u.conductor.pips / Math.max(1, u.conductor.maxPips)) * 0.2;
      }
      return val;
    };
    let atkRes = atk.reduce((s, u) => s + unitResScore(u), 0) + (state.quartz?.attacker ?? 0) * 0.15;
    let defRes = def.reduce((s, u) => s + unitResScore(u), 0) + (state.quartz?.defender ?? 0) * 0.15;
    if (hasBridgeMemory && state.bridgeImprints?.length) {
      for (const imprint of state.bridgeImprints) {
        const atkDist = atk
          .filter((u) => u.role !== "battery" && !u.ward)
          .reduce((best, u) => Math.min(best, dist(scenario, u.hex, imprint.hex)), 99);
        const defDist = def
          .filter((u) => u.role !== "battery" && !u.ward)
          .reduce((best, u) => Math.min(best, dist(scenario, u.hex, imprint.hex)), 99);
        if (atkDist < defDist && atkDist <= 3) atkRes += imprint.stars * 0.18;
        else if (defDist < atkDist && defDist <= 3) defRes += imprint.stars * 0.18;
      }
    }
    resonanceValue = (atkRes - defRes) / 3;
  }

  return [
    strengthDiff,
    unitCountDiff,
    fcHealth,
    fcAuraTriangles,
    fcSafety,
    towerClockPressure,
    infantryTowerProximity,
    zocChokeControl,
    coverAndRidgeControl,
    resonanceValue,
  ];
}

export function evaluateAttackerWinProb(
  scenario: Scenario,
  state: GameState,
  model: VeteranWeightsModel,
): number {
  if (state.outcome) {
    return state.outcome.winner === "attacker" ? 1 : 0;
  }
  const feats = extractPositionFeatures(scenario, state);
  let z = model.bias;
  for (let i = 0; i < feats.length && i < model.weights.length; i++) {
    z += feats[i]! * model.weights[i]!;
  }
  return 1 / (1 + Math.exp(-z));
}
