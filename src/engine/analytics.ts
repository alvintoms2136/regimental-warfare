import { forecastStrike } from "./combat";
import { buildReplayTimeline } from "./replay";
import type { ReplayStep } from "./replay";
import { effectiveDefense } from "./resonance";
import type { GameState, Outcome, RoleId, Scenario, Side, StrikeEvent, Unit } from "./types";

export interface RegimentAnalytics {
  readonly unitId: string;
  readonly name: string;
  readonly side: Side;
  readonly role: RoleId;
  readonly isCommander: boolean;
  readonly startingStrength: number;
  readonly endingStrength: number;
  readonly survived: boolean;
  readonly strikesMade: number;
  readonly retaliationsMade: number;
  readonly diceRolled: number;
  readonly rolledHits: number;
  readonly expectedHits: number;
  readonly hitsLuck: number;
  readonly bonusHits: number;
  readonly damageDealt: number;
  readonly expectedDamageDealt: number;
  readonly damageLuck: number;
  readonly damageTaken: number;
  readonly mitigationSaved: number;
  readonly coverStarsMitigated: number;
  readonly resonanceStarsMitigated: number;
  readonly kills: number;
  readonly capturePointsApplied: number;
  readonly sheltersCast: number;
  readonly fracturesCast: number;
  readonly bridgesImprinted: number;
  readonly conductsCast: number;
  readonly healingDone: number;
}

export interface SideAnalytics {
  readonly side: Side;
  readonly startingStrength: number;
  readonly endingStrength: number;
  readonly survivingUnits: number;
  readonly totalUnits: number;
  readonly strikesMade: number;
  readonly retaliationsMade: number;
  readonly diceRolled: number;
  readonly rolledHits: number;
  readonly expectedHits: number;
  readonly hitsLuck: number;
  readonly bonusHits: number;
  readonly damageDealt: number;
  readonly expectedDamageDealt: number;
  readonly damageLuck: number;
  readonly damageTaken: number;
  readonly mitigationSaved: number;
  readonly coverStarsMitigated: number;
  readonly resonanceStarsMitigated: number;
  readonly kills: number;
  readonly capturePointsApplied: number;
  readonly sheltersCast: number;
  readonly fracturesCast: number;
  readonly bridgesImprinted: number;
  readonly conductsCast: number;
  readonly healingDone: number;
}

export interface RoundSnapshot {
  readonly round: number;
  readonly attackerStrength: number;
  readonly defenderStrength: number;
  readonly attackerUnits: number;
  readonly defenderUnits: number;
  readonly towerRemainingPoints: number;
  readonly towerMaxPoints: number;
}

export interface MatchAnalytics {
  readonly scenarioId: string;
  readonly variantId: string | null;
  readonly seed: number;
  readonly ordersAnalyzed: number;
  readonly totalEvents: number;
  readonly roundsPlayed: number;
  readonly outcome: Outcome | null;
  readonly sides: Readonly<Record<Side, SideAnalytics>>;
  readonly regiments: readonly RegimentAnalytics[];
  readonly regimentsById: Readonly<Record<string, RegimentAnalytics>>;
  readonly rounds: readonly RoundSnapshot[];
  readonly reconciliation: {
    readonly totalStrikeLoss: number;
    readonly sumDamageDealt: number;
    readonly sumDamageTaken: number;
    readonly totalDiceRolled: number;
    readonly totalRolledHits: number;
  };
}

interface MutableRegimentAcc {
  readonly unitId: string;
  readonly name: string;
  readonly side: Side;
  readonly role: RoleId;
  readonly isCommander: boolean;
  readonly startingStrength: number;
  endingStrength: number;
  survived: boolean;
  strikesMade: number;
  retaliationsMade: number;
  diceRolled: number;
  rolledHits: number;
  expectedHits: number;
  bonusHits: number;
  damageDealt: number;
  expectedDamageDealt: number;
  damageTaken: number;
  mitigationSaved: number;
  coverStarsMitigated: number;
  resonanceStarsMitigated: number;
  kills: number;
  capturePointsApplied: number;
  sheltersCast: number;
  fracturesCast: number;
  bridgesImprinted: number;
  conductsCast: number;
  healingDone: number;
}

function roundSnapshot(state: GameState): RoundSnapshot {
  let attackerStrength = 0;
  let defenderStrength = 0;
  let attackerUnits = 0;
  let defenderUnits = 0;
  for (const unit of state.units) {
    if (unit.strength <= 0) continue;
    if (unit.side === "attacker") {
      attackerStrength += unit.strength;
      attackerUnits += 1;
    } else {
      defenderStrength += unit.strength;
      defenderUnits += 1;
    }
  }
  return Object.freeze({
    round: state.round,
    attackerStrength,
    defenderStrength,
    attackerUnits,
    defenderUnits,
    towerRemainingPoints: state.tower.remainingPoints,
    towerMaxPoints: state.tower.maxPoints,
  });
}

function unmitigatedDamage(scenario: Scenario, attackerRole: RoleId, targetRole: RoleId, targetStrength: number, totalHits: number): number {
  const combat = scenario.rules.combat;
  const matchupTwice = combat.matchupTwice[`${attackerRole}_vs_${targetRole}`] ?? combat.matchupTwice.default!;
  return Math.min(targetStrength, Math.floor((totalHits * matchupTwice) / 2));
}

function resonanceStarsActive(scenario: Scenario, target: Unit, ignoredStars: number): number {
  if (!scenario.resonance) return 0;
  const terrainStars = scenario.terrainTypes[scenario.cellsById[target.hex]!.terrain].defenseStars;
  const remainingTerrain = Math.max(0, terrainStars - ignoredStars);
  const { effectiveStars } = effectiveDefense(scenario, target, ignoredStars);
  return Math.max(0, effectiveStars - remainingTerrain);
}

// Pure event-sourced battle telemetry computed from deterministic replay steps.
// Zero RNG mutation, zero DOM/React/AI dependencies; reconciles 100% with StrikeEvent totals.
export function computeMatchAnalyticsFromSteps(
  scenario: Scenario,
  steps: readonly ReplayStep[],
  uptoIndex?: number,
): MatchAnalytics {
  if (steps.length === 0) {
    throw new Error("Replay timeline must include at least the opening step");
  }
  const endIndex = Math.max(0, Math.min(steps.length - 1, uptoIndex ?? steps.length - 1));
  const initialState = steps[0]!.state;
  const finalStep = steps[endIndex]!;
  const finalState = finalStep.state;

  const hitProb =
    (scenario.rules.combat.dieSides - scenario.rules.combat.hitThreshold + 1) /
    scenario.rules.combat.dieSides;

  const accById = new Map<string, MutableRegimentAcc>();
  for (const unit of scenario.startingUnits) {
    const startUnit = initialState.units.find((u) => u.id === unit.id);
    const endUnit = finalState.units.find((u) => u.id === unit.id);
    const startingStrength = startUnit?.strength ?? unit.strength;
    const endingStrength = endUnit?.strength ?? 0;
    accById.set(unit.id, {
      unitId: unit.id,
      name: unit.name,
      side: unit.side,
      role: unit.role,
      isCommander: unit.isCommander,
      startingStrength,
      endingStrength,
      survived: endingStrength > 0,
      strikesMade: 0,
      retaliationsMade: 0,
      diceRolled: 0,
      rolledHits: 0,
      expectedHits: 0,
      bonusHits: 0,
      damageDealt: 0,
      expectedDamageDealt: 0,
      damageTaken: 0,
      mitigationSaved: 0,
      coverStarsMitigated: 0,
      resonanceStarsMitigated: 0,
      kills: 0,
      capturePointsApplied: 0,
      sheltersCast: 0,
      fracturesCast: 0,
      bridgesImprinted: 0,
      conductsCast: 0,
      healingDone: 0,
    });
  }

  let totalStrikeLoss = 0;
  let totalDiceRolled = 0;
  let totalRolledHits = 0;

  const roundMap = new Map<number, RoundSnapshot>();
  roundMap.set(initialState.round, roundSnapshot(initialState));

  for (let i = 1; i <= endIndex; i++) {
    const prevState = steps[i - 1]!.state;
    const step = steps[i]!;
    const cmd = step.command;

    // Reconstruct exact pre-strike board positions after movement and bridge imprint trigger
    let preUnits: readonly Unit[] = prevState.units;
    let ignoredStars = 0;
    let isFracture = false;

    if (cmd && cmd.type === "unit_action") {
      const destHex = cmd.path.at(-1)!;
      const bridgeTrigger = step.events.find(
        (ev): ev is Extract<typeof ev, { type: "bridge_imprint_triggered" }> =>
          ev.type === "bridge_imprint_triggered" && ev.unitId === cmd.unitId && ev.wardGranted,
      );
      preUnits = prevState.units.map((u) => {
        if (u.id !== cmd.unitId) return u;
        return {
          ...u,
          hex: destHex,
          ...(bridgeTrigger
            ? { ward: { stars: bridgeTrigger.wardStars, expiresOnSide: u.side } }
            : {}),
        };
      });
    }

    for (const ev of step.events) {
      if (ev.type === "unit_fractured") {
        isFracture = true;
        ignoredStars = ev.ignoredStars;
        const caster = accById.get(ev.unitId);
        if (caster) caster.fracturesCast += 1;
      } else if (ev.type === "unit_sheltered") {
        const caster = accById.get(ev.unitId);
        if (caster) caster.sheltersCast += 1;
      } else if (ev.type === "bridge_imprinted") {
        const caster = accById.get(ev.unitId);
        if (caster) caster.bridgesImprinted += 1;
      } else if (ev.type === "unit_conducted") {
        const caster = accById.get(ev.unitId);
        if (caster) {
          caster.conductsCast += 1;
          caster.healingDone += ev.healed;
        }
      } else if (ev.type === "tower_captured_progress") {
        const capturer = accById.get(ev.unitId);
        if (capturer) capturer.capturePointsApplied += ev.strength;
      }
    }

    let primaryStrike: StrikeEvent | null = null;
    for (const ev of step.events) {
      if (ev.type !== "strike") continue;

      const atkAcc = accById.get(ev.attackerId);
      const defAcc = accById.get(ev.targetUnitId);
      totalStrikeLoss += ev.loss;
      totalDiceRolled += ev.dice.length;
      totalRolledHits += ev.rolledHits;

      const preAttacker = preUnits.find((u) => u.id === ev.attackerId);
      const preTarget = preUnits.find((u) => u.id === ev.targetUnitId);

      let expectedLoss = 0;
      let saved = 0;
      let effStars = 0;
      let resStars = 0;

      if (!ev.retaliation && preAttacker && preTarget) {
        primaryStrike = ev;
        const forecast = forecastStrike(scenario, preUnits, preAttacker, preTarget, {
          ignoredStars,
          isFracture,
        });
        expectedLoss = forecast.expectedLoss;
        effStars = forecast.effectiveStars;
        resStars = resonanceStarsActive(scenario, preTarget, ignoredStars);
        const raw = unmitigatedDamage(
          scenario,
          preAttacker.role,
          preTarget.role,
          preTarget.strength,
          ev.rolledHits + ev.bonusHits,
        );
        saved = Math.max(0, raw - ev.loss);
      } else if (ev.retaliation && preAttacker && preTarget) {
        // Retaliation uses surviving strength from primary strike and pre-strike unit coordinates (combat.ts)
        const retaliatorStrength = primaryStrike ? primaryStrike.targetRemaining : ev.dice.length;
        const retaliator: Unit = { ...preAttacker, strength: retaliatorStrength };
        const forecast = forecastStrike(scenario, preUnits, retaliator, preTarget);
        expectedLoss = forecast.expectedLoss;
        effStars = forecast.effectiveStars;
        resStars = resonanceStarsActive(scenario, preTarget, 0);
        const raw = unmitigatedDamage(
          scenario,
          retaliator.role,
          preTarget.role,
          preTarget.strength,
          ev.rolledHits + ev.bonusHits,
        );
        saved = Math.max(0, raw - ev.loss);
      }

      if (atkAcc) {
        if (ev.retaliation) atkAcc.retaliationsMade += 1;
        else atkAcc.strikesMade += 1;
        atkAcc.diceRolled += ev.dice.length;
        atkAcc.rolledHits += ev.rolledHits;
        atkAcc.expectedHits += ev.dice.length * hitProb;
        atkAcc.bonusHits += ev.bonusHits;
        atkAcc.damageDealt += ev.loss;
        atkAcc.expectedDamageDealt += expectedLoss;
        if (ev.targetRemaining === 0) atkAcc.kills += 1;
      }

      if (defAcc) {
        defAcc.damageTaken += ev.loss;
        defAcc.mitigationSaved += saved;
        defAcc.coverStarsMitigated += effStars;
        defAcc.resonanceStarsMitigated += resStars;
      }
    }

    roundMap.set(step.state.round, roundSnapshot(step.state));
  }

  const regiments: RegimentAnalytics[] = [];
  const regimentsById: Record<string, RegimentAnalytics> = {};
  for (const unit of scenario.startingUnits) {
    const acc = accById.get(unit.id)!;
    const frozen: RegimentAnalytics = Object.freeze({
      ...acc,
      hitsLuck: acc.rolledHits - acc.expectedHits,
      damageLuck: acc.damageDealt - acc.expectedDamageDealt,
    });
    regiments.push(frozen);
    regimentsById[unit.id] = frozen;
  }

  const summarizeSide = (side: Side): SideAnalytics => {
    const list = regiments.filter((r) => r.side === side);
    let startingStrength = 0;
    let endingStrength = 0;
    let survivingUnits = 0;
    let strikesMade = 0;
    let retaliationsMade = 0;
    let diceRolled = 0;
    let rolledHits = 0;
    let expectedHits = 0;
    let bonusHits = 0;
    let damageDealt = 0;
    let expectedDamageDealt = 0;
    let damageTaken = 0;
    let mitigationSaved = 0;
    let coverStarsMitigated = 0;
    let resonanceStarsMitigated = 0;
    let kills = 0;
    let capturePointsApplied = 0;
    let sheltersCast = 0;
    let fracturesCast = 0;
    let bridgesImprinted = 0;
    let conductsCast = 0;
    let healingDone = 0;

    for (const r of list) {
      startingStrength += r.startingStrength;
      endingStrength += r.endingStrength;
      if (r.survived) survivingUnits += 1;
      strikesMade += r.strikesMade;
      retaliationsMade += r.retaliationsMade;
      diceRolled += r.diceRolled;
      rolledHits += r.rolledHits;
      expectedHits += r.expectedHits;
      bonusHits += r.bonusHits;
      damageDealt += r.damageDealt;
      expectedDamageDealt += r.expectedDamageDealt;
      damageTaken += r.damageTaken;
      mitigationSaved += r.mitigationSaved;
      coverStarsMitigated += r.coverStarsMitigated;
      resonanceStarsMitigated += r.resonanceStarsMitigated;
      kills += r.kills;
      capturePointsApplied += r.capturePointsApplied;
      sheltersCast += r.sheltersCast;
      fracturesCast += r.fracturesCast;
      bridgesImprinted += r.bridgesImprinted;
      conductsCast += r.conductsCast;
      healingDone += r.healingDone;
    }

    return Object.freeze({
      side,
      startingStrength,
      endingStrength,
      survivingUnits,
      totalUnits: list.length,
      strikesMade,
      retaliationsMade,
      diceRolled,
      rolledHits,
      expectedHits,
      hitsLuck: rolledHits - expectedHits,
      bonusHits,
      damageDealt,
      expectedDamageDealt,
      damageLuck: damageDealt - expectedDamageDealt,
      damageTaken,
      mitigationSaved,
      coverStarsMitigated,
      resonanceStarsMitigated,
      kills,
      capturePointsApplied,
      sheltersCast,
      fracturesCast,
      bridgesImprinted,
      conductsCast,
      healingDone,
    });
  };

  const attackerSide = summarizeSide("attacker");
  const defenderSide = summarizeSide("defender");
  const rounds = Object.freeze([...roundMap.values()].sort((a, b) => a.round - b.round));

  return Object.freeze({
    scenarioId: scenario.scenarioId,
    variantId: scenario.resonance?.variantId ?? null,
    seed: initialState.seed,
    ordersAnalyzed: endIndex,
    totalEvents: finalStep.totalEvents,
    roundsPlayed: finalState.round,
    outcome: finalState.outcome,
    sides: Object.freeze({ attacker: attackerSide, defender: defenderSide }),
    regiments: Object.freeze(regiments),
    regimentsById: Object.freeze(regimentsById),
    rounds,
    reconciliation: Object.freeze({
      totalStrikeLoss,
      sumDamageDealt: attackerSide.damageDealt + defenderSide.damageDealt,
      sumDamageTaken: attackerSide.damageTaken + defenderSide.damageTaken,
      totalDiceRolled,
      totalRolledHits,
    }),
  });
}

export function computeMatchAnalytics(
  scenario: Scenario,
  seed: number,
  commands: readonly unknown[],
): { readonly ok: true; readonly analytics: MatchAnalytics } | { readonly ok: false; readonly error: string } {
  const timeline = buildReplayTimeline(scenario, seed, commands);
  if (!timeline.ok) return timeline;
  return { ok: true, analytics: computeMatchAnalyticsFromSteps(scenario, timeline.steps) };
}
