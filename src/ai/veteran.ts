import tactics from "../../fixtures/veteran-tactics.v1.json" with { type: "json" };
import weightsFixture from "../../fixtures/veteran-ai-weights.v1.json" with { type: "json" };
import type { CombatForecast } from "../engine/combat";
import {
  applyCommand,
  forecastAttack,
  forecastBridgeImprint,
  forecastConduct,
  forecastShelter,
} from "../engine/game";
import { hexDistance } from "../engine/hex";
import { reachableHexes } from "../engine/movement";
import type {
  AttackCommand,
  CaptureCommand,
  Command,
  ConductCommand,
  FractureCommand,
  GameState,
  ImprintBridgeCommand,
  Scenario,
  ShelterCommand,
  Side,
  Unit,
} from "../engine/types";
import { evaluateAttackerWinProb } from "./veteranFeatures";
import type { VeteranWeightsModel } from "./veteranFeatures";

export const veteranWeights: VeteranWeightsModel = Object.freeze({
  ...weightsFixture,
  featureNames: Object.freeze([...weightsFixture.featureNames]),
  weights: Object.freeze([...weightsFixture.weights]),
});

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function commandKey(cmd: Command): string {
  if (cmd.type === "end_turn") return "end_turn";
  const target = "targetUnitId" in cmd ? cmd.targetUnitId : "";
  return `${cmd.unitId}:${cmd.action}:${cmd.path.join(">")}:${target}`;
}

function projectMoveState(
  state: GameState,
  unitId: string,
  destHex: string,
  extra?: {
    readonly targetId?: string;
    readonly targetLoss?: number;
    readonly selfLoss?: number;
    readonly captureDelta?: number;
    readonly wardTargetId?: string;
    readonly wardStars?: number;
    readonly tunedSelf?: boolean;
    readonly spendTunedSelf?: boolean;
    readonly healSelf?: number;
    readonly auraRecipientIds?: readonly string[];
    readonly auraStars?: number;
    readonly imprintHex?: string;
    readonly imprintStars?: number;
    readonly imprintTurns?: number;
    readonly spendQuartzSide?: Side;
  },
): GameState {
  const units: Unit[] = [];
  let towerPoints = state.tower.remainingPoints;
  let capturerId = state.tower.capturerUnitId;
  const auraTargets = extra?.auraRecipientIds?.length ? new Set(extra.auraRecipientIds) : null;

  for (const u of state.units) {
    if (u.id === unitId) {
      const nextStr = Math.min(
        u.maxStrength,
        Math.max(0, u.strength - (extra?.selfLoss ?? 0) + (extra?.healSelf ?? 0)),
      );
      if (nextStr === 0) {
        if (capturerId === u.id) {
          towerPoints = state.tower.maxPoints;
          capturerId = null;
        }
        continue;
      }
      if (capturerId === u.id && destHex !== state.tower.hex) {
        towerPoints = state.tower.maxPoints;
        capturerId = null;
      }
      const nextReadiness = extra?.spendTunedSelf && u.readiness === "tuned"
        ? "neutral"
        : extra?.tunedSelf && u.readiness !== null
          ? "tuned"
          : u.readiness;
      units.push({
        ...u,
        hex: destHex,
        strength: nextStr,
        acted: true,
        readiness: nextReadiness,
        ward: extra?.wardTargetId === u.id && extra.wardStars
          ? { stars: extra.wardStars, expiresOnSide: u.side }
          : u.ward,
        ...(extra?.healSelf !== undefined && u.conductor
          ? { conductor: { ...u.conductor, pips: 0 } }
          : {}),
      });
      continue;
    }

    if (extra?.targetId && u.id === extra.targetId) {
      const nextStr = Math.max(0, u.strength - (extra.targetLoss ?? 0));
      if (nextStr === 0) {
        if (capturerId === u.id) {
          towerPoints = state.tower.maxPoints;
          capturerId = null;
        }
        continue;
      }
      units.push({
        ...u,
        strength: nextStr,
        ward: null,
      });
      continue;
    }

    if (extra?.wardTargetId && u.id === extra.wardTargetId && extra.wardStars) {
      units.push({
        ...u,
        ward: { stars: extra.wardStars, expiresOnSide: state.activeSide },
      });
      continue;
    }

    if (auraTargets?.has(u.id) && extra?.auraStars) {
      units.push({
        ...u,
        conductorAura: { stars: extra.auraStars, expiresOnSide: state.activeSide },
      });
      continue;
    }

    units.push(u);
  }

  if (extra?.captureDelta && extra.captureDelta > 0) {
    towerPoints = Math.max(0, towerPoints - extra.captureDelta);
    capturerId = unitId;
  }

  const hasFc = units.some((u) => u.side === "attacker" && u.isCommander);
  const atkCount = units.filter((u) => u.side === "attacker").length;
  const defCount = units.filter((u) => u.side === "defender").length;

  let outcome = state.outcome;
  if (towerPoints === 0) outcome = { winner: "attacker", reason: "tower_captured" };
  else if (!hasFc) outcome = { winner: "defender", reason: "commander_broken" };
  else if (defCount === 0) outcome = { winner: "attacker", reason: "defenders_routed" };
  else if (atkCount === 0) outcome = { winner: "defender", reason: "attackers_routed" };

  const bridgeImprints = extra?.imprintHex && extra.imprintStars && extra.imprintTurns
    ? [
        ...(state.bridgeImprints ?? []),
        {
          hex: extra.imprintHex,
          stars: extra.imprintStars,
          casterSide: state.activeSide,
          turnsRemaining: extra.imprintTurns,
        },
      ]
    : state.bridgeImprints;

  const quartz = extra?.spendQuartzSide && state.quartz
    ? { ...state.quartz, [extra.spendQuartzSide]: Math.max(0, state.quartz[extra.spendQuartzSide] - 1) }
    : state.quartz;

  return {
    ...state,
    ...(quartz !== undefined ? { quartz } : {}),
    ...(bridgeImprints !== undefined ? { bridgeImprints } : {}),
    units,
    tower: { ...state.tower, remainingPoints: towerPoints, capturerUnitId: capturerId },
    outcome,
  };
}

function scoreForSide(scenario: Scenario, projected: GameState, side: Side, model: VeteranWeightsModel): number {
  const atkProb = evaluateAttackerWinProb(scenario, projected, model);
  return side === "attacker" ? atkProb : 1 - atkProb;
}

function strikeBonus(
  scenario: Scenario,
  state: GameState,
  unit: Unit,
  target: Unit,
  forecast: CombatForecast,
  side: Side,
): number {
  let bonus = 0;
  // Closed-form lethal/focus-fire tactical bonus (zero RNG)
  if (target.isCommander) {
    bonus += forecast.killChance * 0.65 + forecast.expectedLoss * (side === "defender" ? 0.12 : 0.05);
    if (scenario.resonance?.rules.paladinConductor?.enabled && side === "defender" && target.conductor) {
      // Paladin Conductor starts at 8 Str and heals +3 at 6 pips from combat damage dealt or taken:
      // Batteries (1.5x, zero retaliation) & lethal finishers always press FC; non-lethal melee that
      // takes heavy retaliation or tips FC to 6 pips feeds a +3 Conduct heal instead of holding ZoC.
      const pressure = target.strength <= 6 || target.conductor.pips >= 3 ? 0.12 : 0;
      const retLoss = forecast.retaliation?.expectedLoss ?? 0;
      const chargesConduct =
        target.conductor.pips < target.conductor.maxPips &&
        target.conductor.pips + forecast.expectedLoss + retLoss >= target.conductor.maxPips - 0.5;
      if (unit.role === "battery") {
        bonus += 0.65 + forecast.expectedLoss * 0.14 + forecast.killChance * 0.65 + pressure;
      } else if (forecast.killChance >= 0.25) {
        bonus += 0.6 + forecast.killChance * 0.8 + forecast.expectedLoss * 0.14;
      } else if (retLoss > forecast.expectedLoss || (chargesConduct && unit.role === "infantry")) {
        bonus -= 0.25 + retLoss * 0.14 + (chargesConduct ? 0.15 : 0);
      } else if (unit.role === "heavy") {
        bonus += (chargesConduct ? -0.1 : 0.35) + forecast.expectedLoss * 0.12 + forecast.killChance * 0.5;
      } else {
        bonus -= 0.12 + retLoss * 0.1;
      }
    }
  }
  if (target.id === state.tower.capturerUnitId || target.hex === state.tower.hex) {
    bonus += forecast.killChance * 0.3 + forecast.expectedLoss * 0.04;
  }
  // Reward utilizing FC Banner Aura on direct strikes & avoiding wasteful suicide charges with FC
  if (forecast.bonusHits > 0) bonus += 0.035;
  if (unit.isCommander && forecast.retaliation && forecast.retaliation.expectedLoss > 0) {
    const dangerRatio = forecast.retaliation.expectedLoss / Math.max(1, unit.strength);
    if (dangerRatio >= 0.35) bonus -= dangerRatio * 0.7;
  }
  // Defenders value preserving their thin 3-regiment garrison screen against heavy counterattack losses
  if (side === "defender" && forecast.retaliation && !target.isCommander) {
    const retPenalty = scenario.resonance?.rules.paladinConductor?.enabled ? 0.01 : 0.035;
    bonus -= forecast.retaliation.expectedLoss * retPenalty;
    if (
      scenario.resonance?.rules.paladinConductor?.enabled &&
      unit.role === "heavy" &&
      unit.strength <= 5 &&
      forecast.retaliation.expectedLoss >= unit.strength * 0.45
    ) {
      bonus -= 0.18;
    }
  }
  // Reward clean focus kills removing an enemy activation, and firing a healthy battery rather than wasting turns
  bonus += forecast.killChance * 0.16 + forecast.expectedLoss * (unit.role === "battery" ? 0.055 : 0.02);
  if (side === "defender" && target.role === "battery") bonus += forecast.expectedLoss * 0.02;
  if (side === "attacker" && target.role === "battery") bonus += forecast.expectedLoss * 0.025;
  if (unit.isCommander && forecast.expectedLoss < 1.5 && scenario.roles[unit.role].move > 0) {
    bonus -= 0.01;
  }
  return bonus;
}

function defenderAllowedMoves(
  scenario: Scenario,
  state: GameState,
  moves: ReturnType<typeof reachableHexes>,
) {
  const river = scenario.riverLine;
  if (!river) return moves;
  const objective = scenario.cellsById[state.tower.hex]!;
  const onBank = moves.filter(({ hex }) => {
    const cell = scenario.cellsById[hex]!;
    return (cell[river.axis] - river.index) * (objective[river.axis] - river.index) >= 0;
  });
  return onBank.length ? onBank : moves;
}

// Pure deterministic Veteran AI selector: evaluates legal candidates across all ready regiments
// using closed-form EV projection + frozen linear logistic value model (zero RNG consumption).
export function chooseVeteranCommand(
  scenario: Scenario,
  state: GameState,
  side: Side,
  model: VeteranWeightsModel = veteranWeights,
): Command {
  const ready = state.units
    .filter((u) => u.side === side && !u.acted && u.strength > 0)
    .sort((a, b) => compareText(a.id, b.id));
  if (!ready.length) return { type: "end_turn" };

  const enemies = state.units
    .filter((u) => u.side !== side && u.strength > 0)
    .sort((a, b) => compareText(a.id, b.id));
  const towerHex = state.tower.hex;

  let best: { command: Command; score: number; key: string } | null = null;
  const variantId = scenario.resonance?.variantId;
  const profile =
    (variantId && Object.hasOwn(tactics, variantId)
      ? tactics[variantId as keyof typeof tactics]
      : undefined) ??
    (Object.hasOwn(tactics, scenario.scenarioId)
      ? tactics[scenario.scenarioId as keyof typeof tactics]
      : undefined);
  const distance = (a: string, b: string) => hexDistance(scenario.cellsById[a]!, scenario.cellsById[b]!);
  // Compare every action at its destination, including attacks. Reward progress relative
  // to the starting hex so distant batteries and commanders still join the advance.
  const consider = (command: Exclude<Command, { type: "end_turn" }>, score: number) => {
    const unit = ready.find(u => u.id === command.unitId)!;
    const dest = command.path.at(-1)!;
    if (profile && side === "attacker") {
      const progress = distance(unit.hex, towerHex) - distance(dest, towerHex);
      score += progress * (unit.isCommander ? profile.commanderAdvance : profile.advance) +
        scenario.terrainTypes[scenario.cellsById[dest]!.terrain].defenseStars * profile.cover;
    } else if (profile) {
      const home = scenario.startingUnits.find(u => u.id === unit.id)?.hex ?? towerHex;
      const skipHeavyHold = Boolean(
        scenario.resonance?.rules.paladinConductor?.enabled &&
        unit.role === "heavy" &&
        (command.action === "attack" ||
          enemies.some((e) => e.isCommander && e.conductor && distance(dest, e.hex) === 1)),
      );
      if (!skipHeavyHold) score -= profile.holdPost * distance(dest, home);
      if (unit.role === "infantry") {
        if (dest === towerHex) score += profile.guardObjective;
        if (profile.avoidBattery && enemies.some(enemy => {
          if (enemy.role !== "battery") return false;
          const range = distance(enemy.hex, dest);
          return range >= scenario.roles.battery.minRange && range <= scenario.roles.battery.maxRange;
        })) score -= profile.avoidBattery;
      }
    }
    const key = commandKey(command);
    if (!best || score > best.score + 1e-12 || (Math.abs(score - best.score) <= 1e-12 && compareText(key, best.key) < 0)) {
      best = { command, score, key };
    }
  };

  for (const unit of ready) {
    const rawMoves = reachableHexes(scenario, state, unit.id);
    if (!rawMoves.length) continue;
    const moves = side === "defender" && unit.role !== "battery"
      ? defenderAllowedMoves(scenario, state, rawMoves)
      : rawMoves;
    const role = scenario.roles[unit.role];

    // 1. Capture candidate (highest priority when infantry can enter Tower/Fort/Keep)
    if (side === "attacker" && unit.role === "infantry") {
      const towerMove = moves.find((m) => m.hex === towerHex);
      if (towerMove) {
        const cmd: CaptureCommand = {
          type: "unit_action",
          action: "capture",
          unitId: unit.id,
          path: towerMove.path,
        };
        if (applyCommand(scenario, state, cmd).ok) {
          const projected = projectMoveState(state, unit.id, towerMove.hex, {
            captureDelta: Math.min(unit.strength, state.tower.remainingPoints),
          });
          const winNow = unit.strength >= state.tower.remainingPoints ? 2.0 : 0.25;
          consider(cmd, scoreForSide(scenario, projected, side, model) + winNow);
        }
      }
    }

    // 2. Attack & Resonance Fracture candidates (closed-form EV projection, zero RNG)
    for (const move of moves) {
      if (unit.role === "battery" && move.cost > 0 && scenario.rules.movement.batteryMovePreventsAttack) continue;
      for (const target of enemies) {
        const d = hexDistance(scenario.cellsById[move.hex]!, scenario.cellsById[target.hex]!);
        if (d < role.minRange || d > role.maxRange) continue;

        const atkCmd: AttackCommand = {
          type: "unit_action",
          action: "attack",
          unitId: unit.id,
          path: move.path,
          targetUnitId: target.id,
        };
        const atkForecast = forecastAttack(scenario, state, atkCmd);
        if (atkForecast.ok) {
          const f = atkForecast.forecast;
          const projected = projectMoveState(state, unit.id, move.hex, {
            targetId: target.id,
            targetLoss: f.expectedLoss,
            selfLoss: f.retaliation?.expectedLoss ?? 0,
          });
          const value =
            scoreForSide(scenario, projected, side, model) +
            strikeBonus(scenario, state, unit, target, f, side);
          consider(atkCmd, value);
        }

        if (scenario.resonance && unit.role === "battery") {
          const fracCmd: FractureCommand = {
            type: "unit_action",
            action: "fracture",
            unitId: unit.id,
            path: move.path,
            targetUnitId: target.id,
          };
          const fracForecast = forecastAttack(scenario, state, fracCmd);
          if (fracForecast.ok) {
            const f = fracForecast.forecast;
            const projected = projectMoveState(state, unit.id, move.hex, {
              targetId: target.id,
              targetLoss: f.expectedLoss,
              selfLoss: 0,
            });
            const fracBonus =
              scenario.resonance.rules.paladinConductor?.enabled && side === "defender" && target.isCommander
                ? ((f.ordinaryComparison?.deltaExpectedLoss ?? 0) > 0 ? 0.04 : -0.02)
                : ((f.ordinaryComparison?.deltaExpectedLoss ?? 0) >= 0.4 ? 0.02 : -0.01);
            const value =
              scoreForSide(scenario, projected, side, model) +
              strikeBonus(scenario, state, unit, target, f, side) +
              fracBonus;
            consider(fracCmd, value);
          }
        }
      }
    }

    // 3. Resonance Shelter candidates (infantry warding self or adjacent ally)
    if (scenario.resonance && unit.role === "infantry" && unit.readiness !== "scattered") {
      const allies = state.units
        .filter((a) => a.side === side && a.strength > 0 && !a.ward)
        .sort((a, b) => compareText(a.id, b.id));
      for (const move of moves) {
        for (const ally of allies) {
          const allyHex = ally.id === unit.id ? move.hex : ally.hex;
          if (hexDistance(scenario.cellsById[move.hex]!, scenario.cellsById[allyHex]!) > 1) continue;
          const shCmd: ShelterCommand = {
            type: "unit_action",
            action: "shelter",
            unitId: unit.id,
            path: move.path,
            targetUnitId: ally.id,
          };
          const res = forecastShelter(scenario, state, shCmd);
          if (!res.ok) continue;
          const spendQuartz = Boolean(
            scenario.resonance.rules.paladinConductor?.enabled && res.resourceSpent === "quartz",
          );
          const projected = projectMoveState(state, unit.id, move.hex, {
            wardTargetId: ally.id,
            wardStars: res.wardStars,
            ...(spendQuartz ? { spendQuartzSide: side } : {}),
          });
          let shelterAdj = 0;
          if (spendQuartz && side === "defender") {
            const batteryAlive = state.units.some((u) => u.side === side && u.role === "battery" && u.strength > 0);
            const paladinAlive = enemies.some((e) => e.isCommander && e.conductor);
            if (batteryAlive && paladinAlive) shelterAdj = -0.12;
          } else if (
            scenario.resonance.rules.paladinConductor?.enabled &&
            res.resourceSpent === "tuning"
          ) {
            const allyThreatened = enemies.some((enemy) => {
              const er = scenario.roles[enemy.role];
              const d = distance(enemy.hex, allyHex);
              return er.isIndirect ? d >= er.minRange && d <= er.maxRange : d <= er.move + er.maxRange;
            });
            if (allyThreatened && (ally.isCommander || ally.role === "battery" || allyHex === towerHex)) {
              shelterAdj = 0.08;
            }
          }
          consider(shCmd, scoreForSide(scenario, projected, side, model) + shelterAdj);
        }
      }
    }

    // 3b. Resonance Codex v2 Paladin Conductor (6-pip heal + radius-2 defensive aura)
    const conductorRules = scenario.resonance?.rules.paladinConductor;
    if (conductorRules?.enabled && unit.conductor && unit.conductor.pips >= conductorRules.meterMax) {
      for (const move of moves) {
        const conductCmd: ConductCommand = {
          type: "unit_action",
          action: "conduct",
          unitId: unit.id,
          path: move.path,
        };
        const preview = forecastConduct(scenario, state, conductCmd);
        if (!preview.ok) continue;
        const threatenedRecipients = preview.recipientIds.filter((id) => {
          const ally = state.units.find((entry) => entry.id === id);
          if (!ally) return false;
          return enemies.some((enemy) => {
            const er = scenario.roles[enemy.role];
            const d = distance(enemy.hex, ally.hex);
            return er.isIndirect ? d >= er.minRange && d <= er.maxRange : d <= er.move + er.maxRange;
          });
        }).length;
        if (preview.healed === 0 && threatenedRecipients === 0) continue;
        const projected = projectMoveState(state, unit.id, move.hex, {
          healSelf: preview.healed,
          auraRecipientIds: preview.recipientIds,
          auraStars: preview.auraStars,
        });
        const conductBonus =
          preview.healed * 0.065 +
          threatenedRecipients * 0.055 +
          preview.recipientIds.length * 0.015;
        consider(conductCmd, scoreForSide(scenario, projected, side, model) + conductBonus);
      }
    }

    // 3c. Resonance Codex v2 Bridge Memory (imprint crossing when friendly reinforcement beats enemy steal)
    if (scenario.resonance?.rules.bridgeMemory?.enabled && unit.role === "infantry" && unit.readiness === "tuned") {
      for (const move of moves) {
        if (scenario.cellsById[move.hex]?.terrain !== "bridge") continue;
        const imprintCmd: ImprintBridgeCommand = {
          type: "unit_action",
          action: "imprint_bridge",
          unitId: unit.id,
          path: move.path,
        };
        const preview = forecastBridgeImprint(scenario, state, imprintCmd);
        if (!preview.ok) continue;
        const projected = projectMoveState(state, unit.id, move.hex, {
          spendTunedSelf: true,
          imprintHex: preview.hex,
          imprintStars: preview.wardStars,
          imprintTurns: preview.expiresAfterCasterTurns,
        });
        const friendClosest = state.units
          .filter((u) => u.side === side && u.id !== unit.id && u.strength > 0 && u.role !== "battery" && !u.ward)
          .reduce((bestD, u) => Math.min(bestD, distance(u.hex, move.hex)), 99);
        const enemyClosest = enemies
          .filter((e) => e.role !== "battery" && !e.ward)
          .reduce((bestD, e) => Math.min(bestD, distance(e.hex, move.hex)), 99);
        const bridgeBonus =
          friendClosest <= 3 && friendClosest <= enemyClosest
            ? 0.085
            : enemyClosest <= 2
              ? -0.05
              : 0.01;
        consider(imprintCmd, scoreForSide(scenario, projected, side, model) + bridgeBonus);
      }
    }

    // 4. Tactical positioning / Move+Wait / Stationary Tune candidates
    // Keep candidate count crisp by evaluating all reachable moves (<=25 hexes per unit)
    for (const move of moves) {
      const waitCmd: Command = {
        type: "unit_action",
        action: "wait",
        unitId: unit.id,
        path: move.path,
      };
      const tunedSelf = Boolean(scenario.resonance && move.path.length === 1 && unit.readiness !== null);
      const projected = projectMoveState(state, unit.id, move.hex, { tunedSelf });

      // Positional sequencing tie-break: let FC position into Banner Aura before unacted melee allies strike!
      let seqBonus = 0;
      if (unit.isCommander && side === "attacker") {
        const unactedAdjacentAllies = ready.filter(
          (ally) => ally.id !== unit.id && hexDistance(scenario.cellsById[move.hex]!, scenario.cellsById[ally.hex]!) === 1,
        ).length;
        seqBonus += unactedAdjacentAllies * 0.04;
      }
      // Encourage attackers to close distance when far from objective so matches stay decisive
      const distToTower = hexDistance(scenario.cellsById[move.hex]!, scenario.cellsById[towerHex]!);
      if (side === "attacker" && !unit.isCommander) {
        seqBonus -= distToTower * 0.004;
      }
      // Encourage defender infantry to hold strong defensive cover near the objective/home crossing
      if (side === "defender" && unit.role === "infantry") {
        const homeHex = scenario.startingUnits.find((u) => u.id === unit.id)?.hex ?? towerHex;
        const distHome = hexDistance(scenario.cellsById[move.hex]!, scenario.cellsById[homeHex]!);
        const stars = scenario.terrainTypes[scenario.cellsById[move.hex]!.terrain].defenseStars;
        seqBonus += stars * 0.02 - distHome * 0.015 - distToTower * 0.008;
      }
      // Pin an enemy Paladin Conductor with Heavy ZoC so artillery finishes FC without melee retaliation pip-feeding
      if (scenario.resonance?.rules.paladinConductor?.enabled && side === "defender" && unit.role === "heavy") {
        const pinsPaladin = enemies.some(
          (e) => e.isCommander && e.conductor && distance(move.hex, e.hex) === 1,
        );
        if (pinsPaladin) seqBonus += 0.14;
      }
      // Keep defender battery firing when targets exist rather than repositioning aimlessly
      if (side === "defender" && unit.role === "battery" && move.cost > 0) {
        seqBonus -= 0.04;
      }

      consider(waitCmd, scoreForSide(scenario, projected, side, model) + seqBonus);
    }
  }

  return best ? (best as { command: Command }).command : { type: "end_turn" };
}
