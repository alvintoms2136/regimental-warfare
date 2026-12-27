import { hexDistance } from "./hex";
import { rollDie } from "./random";
import { effectiveDefense } from "./resonance";
import type { GameState, ResonanceResource, Scenario, StrikeEvent, Unit } from "./types";

export interface CombatForecast {
  readonly expectedLoss: number;
  readonly minLoss: number;
  readonly maxLoss: number;
  readonly chanceToDamage: number;
  readonly killChance: number;
  readonly bonusHits: number;
  readonly effectiveStars: number;
  readonly mitigationPct: number;
  readonly scatterChance: number | null;
  readonly resourceSpent: ResonanceResource | null;
  readonly defenderWardConsumed: boolean;
  readonly attackerWardBurnedOnRetaliation: boolean;
  readonly retaliation: { readonly expectedLoss: number; readonly bonusHits: number } | null;
  readonly ordinaryComparison?: {
    readonly forecast: CombatForecast;
    readonly deltaExpectedLoss: number;
    readonly deltaKillChance: number;
    readonly deltaScatterChance: number | null;
  };
}

export function validateAttack(
  scenario: Scenario,
  units: readonly Unit[],
  attacker: Unit,
  targetUnitId: string,
  moved: boolean,
): { readonly ok: true; readonly target: Unit } | { readonly ok: false; readonly error: string } {
  const target = units.find((unit) => unit.id === targetUnitId);
  if (!target || target.side === attacker.side) return { ok: false, error: "Choose a living enemy target" };
  const role = scenario.roles[attacker.role];
  if (moved && attacker.role === "battery" && scenario.rules.movement.batteryMovePreventsAttack) {
    return { ok: false, error: "A battery cannot fire after moving" };
  }
  const origin = scenario.cellsById[attacker.hex];
  const destination = scenario.cellsById[target.hex];
  if (!origin || !destination) return { ok: false, error: "Both regiments must be on the board" };
  const distance = hexDistance(origin, destination);
  if (distance < role.minRange || distance > role.maxRange || (!role.isIndirect && distance !== 1)) {
    return { ok: false, error: "The target is out of range" };
  }
  return { ok: true, target };
}

function bannerHits(scenario: Scenario, units: readonly Unit[], source: Unit): number {
  const aura = scenario.rules.commanderAura;
  if (!aura.enabled || source.side !== "attacker" || source.isCommander) return 0;
  const commander = units.find((unit) => unit.isCommander && unit.side === source.side && unit.strength > 0);
  const from = scenario.cellsById[source.hex];
  const banner = commander && scenario.cellsById[commander.hex];
  return from && banner && hexDistance(from, banner) === 1 ? aura.bonusHits : 0;
}

function canRetaliate(scenario: Scenario, attacker: Unit, target: Unit): boolean {
  const role = scenario.roles[target.role];
  return !scenario.roles[attacker.role].isIndirect && role.canRetaliate && !role.isIndirect;
}

function damage(scenario: Scenario, source: Unit, target: Unit, bonusHits: number, ignoredStars = 0) {
  const combat = scenario.rules.combat;
  const { mitigationPct } = effectiveDefense(scenario, target, ignoredStars);
  const matchupTwice = combat.matchupTwice[`${source.role}_vs_${target.role}`] ?? combat.matchupTwice.default!;
  return (hits: number) => Math.min(
    target.strength,
    Math.floor(((hits + bonusHits) * matchupTwice * (100 - mitigationPct)) / 200),
  );
}

function rollStrike(
  scenario: Scenario,
  units: readonly Unit[],
  attacker: Unit,
  target: Unit,
  rngState: number,
  retaliation: boolean,
  ignoredStars = 0,
  isFracture = false,
): { readonly event: StrikeEvent; readonly rngState: number } {
  const { dieSides, hitThreshold } = scenario.rules.combat;
  const dice: number[] = [];
  for (let index = 0; index < attacker.strength; index++) {
    const roll = rollDie(rngState, dieSides);
    rngState = roll.state;
    dice.push(roll.value);
  }
  const rolledHits = dice.filter((die) => die >= hitThreshold).length;
  const bonusHits = isFracture && scenario.resonance && !scenario.resonance.rules.commanderAuraAppliesToFracture
    ? 0
    : bannerHits(scenario, units, attacker);
  const loss = damage(scenario, attacker, target, bonusHits, ignoredStars)(rolledHits);
  return {
    rngState,
    event: {
      type: "strike",
      attackerId: attacker.id,
      targetUnitId: target.id,
      retaliation,
      dice,
      rolledHits,
      bonusHits,
      loss,
      targetRemaining: target.strength - loss,
    },
  };
}

function chargeConductor(unit: Unit, delta: number): Unit["conductor"] {
  if (!unit.conductor || delta <= 0) return unit.conductor;
  const nextPips = Math.min(unit.conductor.maxPips, unit.conductor.pips + delta);
  return nextPips === unit.conductor.pips
    ? unit.conductor
    : Object.freeze({ ...unit.conductor, pips: nextPips });
}

export function resolveAttack(
  scenario: Scenario,
  state: GameState,
  attacker: Unit,
  target: Unit,
  options?: {
    readonly ignoredStars?: number;
    readonly isFracture?: boolean;
    readonly resourceSpent?: ResonanceResource | null;
  },
) {
  const ignoredStars = options?.ignoredStars ?? 0;
  const isFracture = options?.isFracture ?? false;
  const primary = rollStrike(scenario, state.units, attacker, target, state.rngState, false, ignoredStars, isFracture);
  const variant = scenario.resonance;
  const survivorPreReply: Unit = variant
    ? Object.freeze({
        ...target,
        strength: primary.event.targetRemaining,
        ward: target.ward && (primary.event.loss > 0 || variant.rules.wardConsumedOnZeroLoss)
          ? null
          : (target.ward ?? null),
        readiness: target.readiness !== null && target.readiness !== undefined &&
            primary.event.targetRemaining > 0 && primary.event.loss >= variant.rules.scatterLossThreshold
          ? "scattered" as const
          : (target.readiness ?? null),
      })
    : Object.freeze({ ...target, strength: primary.event.targetRemaining });
  const reply = survivorPreReply.strength > 0 && canRetaliate(scenario, attacker, survivorPreReply)
    ? rollStrike(scenario, state.units, survivorPreReply, attacker, primary.rngState, true)
    : null;
  const retaliationLoss = reply?.event.loss ?? 0;
  const survivor: Unit = survivorPreReply.conductor
    ? Object.freeze({
        ...survivorPreReply,
        conductor: chargeConductor(survivorPreReply, primary.event.loss + retaliationLoss),
      })
    : survivorPreReply;
  const activeUnit: Unit = variant
    ? Object.freeze({
        ...attacker,
        strength: reply?.event.targetRemaining ?? attacker.strength,
        acted: true,
        ward: reply && attacker.ward && variant.rules.wardConsumedOnRetaliation &&
            (retaliationLoss > 0 || variant.rules.wardConsumedOnZeroLoss)
          ? null
          : (attacker.ward ?? null),
        readiness: attacker.readiness === null || attacker.readiness === undefined
          ? null
          : options?.resourceSpent
            ? "neutral" as const
            : retaliationLoss >= variant.rules.scatterLossThreshold
              ? "scattered" as const
              : attacker.readiness === "scattered" && retaliationLoss < variant.rules.recoveryBlockedLossThreshold
                ? "neutral" as const
                : attacker.readiness,
        ...(attacker.conductor
          ? { conductor: chargeConductor(attacker, primary.event.loss + retaliationLoss) }
          : {}),
      })
    : Object.freeze({ ...attacker, strength: reply?.event.targetRemaining ?? attacker.strength, acted: true });
  const units = state.units.map((unit) => {
    if (unit.id === activeUnit.id) return activeUnit;
    return unit.id === survivor.id ? survivor : unit;
  });
  return {
    units: Object.freeze(units.filter((unit) => unit.strength > 0)),
    rngState: reply?.rngState ?? primary.rngState,
    strikes: reply ? [primary.event, reply.event] : [primary.event],
  };
}

function hitDistribution(scenario: Scenario, diceCount: number) {
  const { dieSides, hitThreshold } = scenario.rules.combat;
  const hitFaces = BigInt(dieSides - hitThreshold + 1);
  const missFaces = BigInt(hitThreshold - 1);
  const outcomes = [];
  let combinations = 1n;
  for (let hits = 0; hits <= diceCount; hits++) {
    const weight = combinations * hitFaces ** BigInt(hits) * missFaces ** BigInt(diceCount - hits);
    outcomes.push({ hits, weight });
    combinations = (combinations * BigInt(diceCount - hits)) / BigInt(hits + 1);
  }
  return outcomes;
}

export function forecastStrike(
  scenario: Scenario,
  units: readonly Unit[],
  attacker: Unit,
  target: Unit,
  options?: {
    readonly ignoredStars?: number;
    readonly isFracture?: boolean;
    readonly resourceSpent?: ResonanceResource | null;
    readonly includeOrdinaryComparison?: boolean;
  },
): CombatForecast {
  const ignoredStars = options?.ignoredStars ?? 0;
  const isFracture = options?.isFracture ?? false;
  const resourceSpent = options?.resourceSpent ?? null;
  const variant = scenario.resonance;
  const { effectiveStars, mitigationPct } = effectiveDefense(scenario, target, ignoredStars);
  const faces = BigInt(scenario.rules.combat.dieSides);
  const total = faces ** BigInt(attacker.strength);
  const bonusHits = isFracture && variant && !variant.rules.commanderAuraAppliesToFracture
    ? 0
    : bannerHits(scenario, units, attacker);
  const lossFor = damage(scenario, attacker, target, bonusHits, ignoredStars);
  const replyBonus = bannerHits(scenario, units, target);
  const canReply = canRetaliate(scenario, attacker, target);
  const replyLossFor = damage(scenario, target, attacker, replyBonus);
  const canScatter = Boolean(variant && target.readiness !== null && target.readiness !== undefined);
  const scatterThreshold = variant?.rules.scatterLossThreshold ?? 0;
  let lossSum = 0n;
  let wound = 0n;
  let kills = 0n;
  let scatters = 0n;
  let retaliationSum = 0n;
  const replyWeights = new Map<number, bigint>();

  for (const { hits, weight } of hitDistribution(scenario, attacker.strength)) {
    const loss = lossFor(hits);
    lossSum += BigInt(loss) * weight;
    if (loss > 0) wound += weight;
    const remaining = target.strength - loss;
    if (remaining === 0) kills += weight;
    else if (canScatter && loss >= scatterThreshold) scatters += weight;
    if (!canReply || remaining === 0) continue;

    let retaliation = replyWeights.get(remaining);
    if (retaliation === undefined) {
      retaliation = hitDistribution(scenario, remaining).reduce(
        (sum, outcome) => sum + BigInt(replyLossFor(outcome.hits)) * outcome.weight, 0n,
      );
      // Scale every surviving state to the same denominator before combining weights.
      retaliation *= faces ** BigInt(target.strength - remaining);
      replyWeights.set(remaining, retaliation);
    }
    retaliationSum += retaliation * weight;
  }

  const remainingWeight = total - kills;
  const expectedLoss = Number(lossSum) / Number(total);
  const killChance = Number(kills) / Number(total);
  const scatterChance = canScatter ? Number(scatters) / Number(total) : null;
  const ordinary = options?.includeOrdinaryComparison
    ? forecastStrike(scenario, units, attacker, target)
    : undefined;
  return {
    expectedLoss,
    minLoss: lossFor(0),
    maxLoss: lossFor(attacker.strength),
    chanceToDamage: Number(wound) / Number(total),
    killChance,
    bonusHits,
    effectiveStars,
    mitigationPct,
    scatterChance,
    resourceSpent,
    defenderWardConsumed: Boolean(variant && target.ward),
    attackerWardBurnedOnRetaliation: Boolean(
      variant && attacker.ward && variant.rules.wardConsumedOnRetaliation && canReply && remainingWeight > 0n,
    ),
    retaliation: canReply && remainingWeight > 0n ? {
      expectedLoss: Number(retaliationSum) / Number(remainingWeight * faces ** BigInt(target.strength)),
      bonusHits: replyBonus,
    } : null,
    ...(ordinary ? {
      ordinaryComparison: {
        forecast: ordinary,
        deltaExpectedLoss: expectedLoss - ordinary.expectedLoss,
        deltaKillChance: killChance - ordinary.killChance,
        deltaScatterChance: scatterChance !== null && ordinary.scatterChance !== null
          ? scatterChance - ordinary.scatterChance
          : null,
      },
    } : {}),
  };
}
