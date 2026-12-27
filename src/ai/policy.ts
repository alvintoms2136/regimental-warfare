import type { CombatForecast } from "../engine/combat";
import { applyCommand, forecastAttack, forecastBridgeImprint, forecastConduct, forecastShelter } from "../engine/game";
import { hexDistance } from "../engine/hex";
import { reachableHexes } from "../engine/movement";
import type { ReachableHex } from "../engine/movement";
import { redGorge } from "../engine/scenario";
import type {
  AttackCommand,
  Command,
  ConductCommand,
  FractureCommand,
  GameState,
  ImprintBridgeCommand,
  Scenario,
  ShelterCommand,
  Unit,
} from "../engine/types";
import { chooseVeteranCommand } from "./veteran";

export type Policy =
  | "attacker_standard"
  | "attacker_hide_fc"
  | "defender_standard"
  | "attacker_veteran"
  | "defender_veteran";

const endTurn: Command = { type: "end_turn" };

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function distance(scenario: Scenario, a: string, b: string): number {
  return hexDistance(scenario.cellsById[a]!, scenario.cellsById[b]!);
}

function stars(scenario: Scenario, hex: string): number {
  return scenario.terrainTypes[scenario.cellsById[hex]!.terrain].defenseStars;
}

function bestMove(moves: readonly ReachableHex[], score: (move: ReachableHex) => number): ReachableHex {
  // Reachability is already ordered by hex ID, so an equal score keeps the first hex.
  return moves.reduce((best, move) => score(move) > score(best) ? move : best);
}

function attackOption(
  scenario: Scenario,
  state: GameState,
  unit: Unit,
  moves: readonly ReachableHex[],
  score: (move: ReachableHex, target: Unit, forecast: CombatForecast) => number,
): { command: AttackCommand; score: number; forecast: CombatForecast; target: Unit } | null {
  const enemies = state.units.filter((target) => target.side !== unit.side)
    .sort((a, b) => compareText(a.id, b.id));
  const role = scenario.roles[unit.role];
  let best: { command: AttackCommand; score: number; forecast: CombatForecast; target: Unit } | null = null;
  for (const move of moves) {
    if (unit.role === "battery" && move.cost > 0 && scenario.rules.movement.batteryMovePreventsAttack) continue;
    for (const target of enemies) {
      const separation = distance(scenario, move.hex, target.hex);
      if (separation < role.minRange || separation > role.maxRange) continue;
      const command: AttackCommand = {
        type: "unit_action", action: "attack", unitId: unit.id, path: move.path, targetUnitId: target.id,
      };
      const result = forecastAttack(scenario, state, command);
      if (!result.ok) continue;
      const value = score(move, target, result.forecast);
      if (!best || value > best.score) best = { command, score: value, forecast: result.forecast, target };
    }
  }
  return best;
}

function isInEnemyBatteryRange(scenario: Scenario, state: GameState, target: Unit): boolean {
  return state.units.some((enemy) => {
    if (enemy.side === target.side || enemy.role !== "battery") return false;
    const role = scenario.roles[enemy.role];
    const separation = distance(scenario, enemy.hex, target.hex);
    return separation >= role.minRange && separation <= role.maxRange;
  });
}

function isThreatenedNextTurn(scenario: Scenario, state: GameState, target: Unit): boolean {
  return state.units.some((enemy) => {
    if (enemy.side === target.side) return false;
    const role = scenario.roles[enemy.role];
    const separation = distance(scenario, enemy.hex, target.hex);
    if (role.isIndirect) return separation >= role.minRange && separation <= role.maxRange;
    return separation <= role.move + role.maxRange;
  });
}

function isFractureBreakpoint(scenario: Scenario, state: GameState, target: Unit): boolean {
  if (target.isCommander) return true;
  if (target.id === state.tower.capturerUnitId) return true;
  if (target.hex === state.tower.hex && target.role === "infantry") return true;
  return target.side === "defender" &&
    target.role === "battery" &&
    scenario.cellsById[target.hex]!.terrain === "ridge";
}

function batteryOption(
  scenario: Scenario,
  state: GameState,
  unit: Unit,
  moves: readonly ReachableHex[],
  score: (move: ReachableHex, target: Unit, forecast: CombatForecast) => number,
): { command: AttackCommand | FractureCommand; score: number; forecast: CombatForecast; target: Unit } | null {
  if (!scenario.resonance) return attackOption(scenario, state, unit, moves, score);
  const enemies = state.units.filter((target) => target.side !== unit.side)
    .sort((a, b) => compareText(a.id, b.id));
  const role = scenario.roles[unit.role];
  let best: { command: AttackCommand | FractureCommand; score: number; forecast: CombatForecast; target: Unit } | null = null;
  for (const move of moves) {
    if (move.cost > 0 && scenario.rules.movement.batteryMovePreventsAttack) continue;
    for (const target of enemies) {
      const separation = distance(scenario, move.hex, target.hex);
      if (separation < role.minRange || separation > role.maxRange) continue;
      const ordinaryCommand: AttackCommand = {
        type: "unit_action", action: "attack", unitId: unit.id, path: move.path, targetUnitId: target.id,
      };
      const ordinaryResult = forecastAttack(scenario, state, ordinaryCommand);
      if (!ordinaryResult.ok) continue;

      let chosen: AttackCommand | FractureCommand = ordinaryCommand;
      let chosenForecast = ordinaryResult.forecast;
      const fractureCommand: FractureCommand = {
        type: "unit_action", action: "fracture", unitId: unit.id, path: move.path, targetUnitId: target.id,
      };
      const fractureResult = forecastAttack(scenario, state, fractureCommand);
      if (fractureResult.ok) {
        const cmp = fractureResult.forecast.ordinaryComparison;
        const deltaEv = cmp?.deltaExpectedLoss ?? 0;
        const deltaKill = cmp?.deltaKillChance ?? 0;
        const preferFracture = unit.readiness === "tuned"
          ? deltaEv > 0
          : deltaEv >= 0.7 || deltaKill >= 0.15 || isFractureBreakpoint(scenario, state, target);
        if (preferFracture) {
          chosen = fractureCommand;
          chosenForecast = fractureResult.forecast;
        }
      }

      const value = score(move, target, chosenForecast);
      if (!best || value > best.score) {
        best = { command: chosen, score: value, forecast: chosenForecast, target };
      }
    }
  }
  return best;
}

function defenderHome(scenario: Scenario, state: GameState, unit: Unit): string {
  const tower = state.tower.hex;
  const startingHex = scenario.startingUnits.find(({ id }) => id === unit.id)?.hex ?? unit.hex;
  const gorge = scenario.scenarioId === redGorge.scenarioId;
  // Gorge keeps its original tower guard. Elsewhere hold the assigned crossing,
  // falling back to the objective when an enemy reaches the fort.
  const threatened = state.units.some((enemy) => enemy.side === "attacker" && distance(scenario, enemy.hex, tower) <= 2);
  return (gorge ? unit.id === "G2" : threatened) ? tower : startingHex;
}

function defenderBankMoves(scenario: Scenario, state: GameState, moves: readonly ReachableHex[]): readonly ReachableHex[] {
  const river = scenario.riverLine;
  if (!river) return moves;
  const objective = scenario.cellsById[state.tower.hex]!;
  return moves.filter(({ hex }) => {
    const cell = scenario.cellsById[hex]!;
    return (cell[river.axis] - river.index) * (objective[river.axis] - river.index) >= 0;
  });
}

function defenderAttackScore(
  scenario: Scenario,
  state: GameState,
  home: string,
  move: ReachableHex,
  target: Unit,
  forecast: CombatForecast,
): number {
  return forecast.expectedLoss * 2 + forecast.killChance * 6 + (target.isCommander ? 9 : 0) +
    (target.hex === state.tower.hex ? 3 : 0) + stars(scenario, move.hex) * 0.7 -
    (forecast.retaliation?.expectedLoss ?? 0) * 0.35 - distance(scenario, move.hex, home) * 0.4;
}

function defenderUnitWillAttack(scenario: Scenario, state: GameState, ally: Unit): boolean {
  if (ally.acted || ally.role !== "infantry") return false;
  const allyMoves = reachableHexes(scenario, state, ally.id);
  const bank = defenderBankMoves(scenario, state, allyMoves);
  const home = defenderHome(scenario, state, ally);
  const attack = attackOption(scenario, state, ally, bank, (move, target, forecast) =>
    defenderAttackScore(scenario, state, home, move, target, forecast));
  return Boolean(attack && attack.score >= 4);
}

function shelterOption(
  scenario: Scenario,
  state: GameState,
  unit: Unit,
  moves: readonly ReachableHex[],
  anchorHex: string,
): ShelterCommand | null {
  if (!scenario.resonance || unit.role !== "infantry" || unit.readiness === "scattered") return null;
  if (unit.readiness !== "tuned" && (state.quartz?.[unit.side] ?? 0) < 1) return null;
  const tower = state.tower.hex;
  const allies = state.units.filter((ally) => ally.side === unit.side && !ally.ward)
    .sort((a, b) => compareText(a.id, b.id));
  let best: { command: ShelterCommand; tier: number; dist: number; cover: number; hex: string; targetId: string } | null = null;
  for (const move of moves) {
    for (const ally of allies) {
      const allyHex = ally.id === unit.id ? move.hex : ally.hex;
      const allyAtMove = ally.id === unit.id ? { ...ally, hex: move.hex } : ally;
      let tier = 0;
      if (unit.side === "attacker") {
        if (allyHex === tower && ally.role === "infantry") {
          tier = unit.readiness === "tuned" || isThreatenedNextTurn(scenario, state, allyAtMove) ? 3 : 0;
        } else if (ally.isCommander && isInEnemyBatteryRange(scenario, state, allyAtMove)) {
          tier = 2;
        }
      } else {
        if (!ally.acted && ally.id !== unit.id && defenderUnitWillAttack(scenario, state, ally)) continue;
        if (!isThreatenedNextTurn(scenario, state, allyAtMove)) continue;
        if (allyHex === tower && ally.role === "infantry") tier = 3;
        else if (ally.role === "battery" && isInEnemyBatteryRange(scenario, state, allyAtMove)) tier = 2;
        else if (ally.id === "G1" && scenario.cellsById[allyHex]!.terrain === "woods") tier = 1;
        else if (ally.role === "battery") tier = 1;
      }
      if (tier === 0) continue;
      const command: ShelterCommand = {
        type: "unit_action", action: "shelter", unitId: unit.id, path: move.path, targetUnitId: ally.id,
      };
      const result = forecastShelter(scenario, state, command);
      if (!result.ok) continue;
      const dist = distance(scenario, move.hex, anchorHex);
      const cover = stars(scenario, move.hex);
      if (
        !best ||
        tier > best.tier ||
        (tier === best.tier && dist < best.dist) ||
        (tier === best.tier && dist === best.dist && cover > best.cover) ||
        (tier === best.tier && dist === best.dist && cover === best.cover && compareText(move.hex, best.hex) < 0) ||
        (tier === best.tier && dist === best.dist && cover === best.cover && move.hex === best.hex && compareText(ally.id, best.targetId) < 0)
      ) {
        best = { command, tier, dist, cover, hex: move.hex, targetId: ally.id };
      }
    }
  }
  return best?.command ?? null;
}

function conductOption(
  scenario: Scenario,
  state: GameState,
  unit: Unit,
  moves: readonly ReachableHex[],
  anchorHex: string,
): ConductCommand | null {
  const rules = scenario.resonance?.rules.paladinConductor;
  if (!rules?.enabled || !unit.conductor || unit.conductor.pips < rules.meterMax) return null;
  let best: { command: ConductCommand; score: number } | null = null;
  for (const move of moves) {
    const command: ConductCommand = { type: "unit_action", action: "conduct", unitId: unit.id, path: move.path };
    const preview = forecastConduct(scenario, state, command);
    if (!preview.ok) continue;
    const threatenedRecipients = preview.recipientIds.filter((id) => {
      const ally = state.units.find((entry) => entry.id === id);
      return Boolean(ally && isThreatenedNextTurn(scenario, state, ally));
    }).length;
    if (preview.healed === 0 && threatenedRecipients === 0) continue;
    const score = preview.healed * 3.5 + threatenedRecipients * 2.5 + preview.recipientIds.length * 0.5 +
      stars(scenario, move.hex) * 0.6 - distance(scenario, move.hex, anchorHex) * 0.35;
    if (!best || score > best.score) best = { command, score };
  }
  return best?.command ?? null;
}

function bridgeImprintOption(
  scenario: Scenario,
  state: GameState,
  unit: Unit,
  moves: readonly ReachableHex[],
  anchorHex: string,
): ImprintBridgeCommand | null {
  if (!scenario.resonance?.rules.bridgeMemory?.enabled || unit.role !== "infantry" || unit.readiness !== "tuned") {
    return null;
  }
  let best: { command: ImprintBridgeCommand; dist: number } | null = null;
  for (const move of moves) {
    if (scenario.cellsById[move.hex]?.terrain !== "bridge") continue;
    const command: ImprintBridgeCommand = {
      type: "unit_action", action: "imprint_bridge", unitId: unit.id, path: move.path,
    };
    const preview = forecastBridgeImprint(scenario, state, command);
    if (!preview.ok) continue;
    const dist = distance(scenario, move.hex, anchorHex);
    if (!best || dist < best.dist) best = { command, dist };
  }
  return best?.command ?? null;
}

function wait(unit: Unit, path: readonly string[] = [unit.hex]): Command {
  return { type: "unit_action", action: "wait", unitId: unit.id, path };
}

function commanderExposure(scenario: Scenario, state: GameState, commander: Unit, hex: string): number {
  const battery = state.units.find((unit) => unit.side === "defender" && unit.role === "battery");
  if (!battery || scenario.cellsById[hex]!.terrain !== "plain") return 0;
  const separation = distance(scenario, hex, battery.hex);
  const range = scenario.roles[battery.role];
  return separation >= range.minRange && separation <= range.maxRange
    ? (commander.strength <= 5 ? 8 : 3.5) : 0;
}

function attackerCommand(scenario: Scenario, state: GameState, unit: Unit, moves: readonly ReachableHex[]): Command {
  const tower = state.tower.hex;
  if (unit.role === "infantry") {
    const entry = moves.find((move) => move.hex === tower);
    if (entry) {
      const command: Command = { type: "unit_action", action: "capture", unitId: unit.id, path: entry.path };
      if (applyCommand(scenario, state, command).ok) return command;
    }
  }

  if (unit.role === "battery") {
    const shot = batteryOption(scenario, state, unit, moves, (_move, target, forecast) =>
      forecast.expectedLoss + (target.role === "battery" ? 2.5 : 0) + (target.hex === tower ? 2 : 0));
    if (shot) return shot.command;
    const aim = state.round === 1 ? "D7" : "D6";
    const destination = scenario.scenarioId === redGorge.scenarioId ? aim : tower;
    return wait(unit, bestMove(moves, (move) => -distance(scenario, move.hex, destination)).path);
  }

  const attack = attackOption(scenario, state, unit, moves, (move, target, forecast) =>
    forecast.expectedLoss * 2 + (target.hex === tower ? 4.5 : 0) + (target.role === "battery" ? 4 : 0) +
      forecast.killChance * 6 + stars(scenario, move.hex) * 0.7 -
      (unit.isCommander ? commanderExposure(scenario, state, unit, move.hex) : 0));

  if (unit.conductor && (!attack || attack.forecast.killChance < 0.75)) {
    const conduct = conductOption(scenario, state, unit, moves, tower);
    if (conduct) return conduct;
  }

  if (attack && attack.score >= (unit.role === "infantry" ? 5.5 : 3.5)) return attack.command;

  if (unit.role === "infantry") {
    const imprint = bridgeImprintOption(scenario, state, unit, moves, tower);
    if (imprint) return imprint;
    const shelter = shelterOption(scenario, state, unit, moves, tower);
    if (shelter) return shelter;
  }

  const advance = bestMove(moves, (move) => {
    const proximity = -distance(scenario, move.hex, tower);
    if (!unit.isCommander) return proximity * 10 + stars(scenario, move.hex);
    const adjacentAllies = state.units.filter((ally) =>
      ally.side === unit.side && ally.id !== unit.id && distance(scenario, move.hex, ally.hex) === 1).length;
    return proximity * 2 + adjacentAllies + stars(scenario, move.hex) -
      commanderExposure(scenario, state, unit, move.hex);
  });
  return wait(unit, advance.path);
}

function defenderCommand(scenario: Scenario, state: GameState, unit: Unit, moves: readonly ReachableHex[]): Command {
  const tower = state.tower.hex;
  const capturer = state.tower.capturerUnitId;
  if (unit.role === "battery") {
    const shot = batteryOption(scenario, state, unit, moves, (_move, target, forecast) =>
      forecast.expectedLoss * 1.6 + forecast.killChance * 6 +
      (target.isCommander ? 8 : 0) + (target.id === capturer ? 2.5 : 0));
    const commander = state.units.find((enemy) => enemy.isCommander && enemy.side === "attacker");
    const commanderIsInRear = commander && distance(scenario, commander.hex, tower) > 4;
    const threats = state.units.filter((enemy) => enemy.side === "attacker");
    // Against an isolated vanguard, move out of the battery's minimum-range blind spot.
    if (commanderIsInRear && threats.some((enemy) => distance(scenario, enemy.hex, unit.hex) === 1)) {
      const safe = moves.filter((move) => threats.every((enemy) => distance(scenario, enemy.hex, move.hex) >= 2));
      if (safe.length) {
        return wait(unit, bestMove(safe, (move) => stars(scenario, move.hex) * 2 -
          Math.min(...threats.map((enemy) => distance(scenario, enemy.hex, move.hex)))).path);
      }
    }
    if (shot && scenario.resonance && unit.readiness === "neutral" &&
        scenario.cellsById[unit.hex]!.terrain === "ridge" &&
        !shot.target.isCommander && shot.target.id !== capturer && shot.target.hex !== tower &&
        shot.forecast.killChance < 0.25 && shot.forecast.expectedLoss < 2) {
      return wait(unit);
    }
    return shot?.command ?? wait(unit);
  }

  const home = defenderHome(scenario, state, unit);
  const bank = defenderBankMoves(scenario, state, moves);
  const attack = attackOption(scenario, state, unit, bank, (move, target, forecast) =>
    defenderAttackScore(scenario, state, home, move, target, forecast));
  if (attack && attack.score >= 4) return attack.command;
  const imprint = bridgeImprintOption(scenario, state, unit, bank, home);
  if (imprint) return imprint;
  const shelter = shelterOption(scenario, state, unit, bank, home);
  if (shelter) return shelter;
  const holding = bank.length ? bank : moves;
  return wait(unit, bestMove(holding, (move) => -distance(scenario, move.hex, home)).path);
}

function priority(unit: Unit, state: GameState): number {
  if (unit.side === "defender") return unit.role === "battery" ? 0 : 1;
  if (unit.role === "infantry" && unit.hex === state.tower.hex) return 0;
  if (unit.role === "battery") return 1;
  if (unit.role === "heavy" && !unit.isCommander) return 2;
  return unit.isCommander ? 3 : 4;
}

export function chooseNextCommand(state: GameState, policy: Policy, scenario: Scenario = redGorge): Command | null {
  if (state.outcome) return null;
  const policySide =
    policy === "defender_standard" || policy === "defender_veteran" ? "defender" : "attacker";
  if (state.activeSide !== policySide) return endTurn;
  if (policy === "attacker_veteran" || policy === "defender_veteran") {
    return chooseVeteranCommand(scenario, state, policySide);
  }
  const ready = state.units.filter((unit) => unit.side === state.activeSide && !unit.acted &&
    !(policy === "attacker_hide_fc" && unit.isCommander));
  ready.sort((a, b) => priority(a, state) - priority(b, state) || compareText(a.id, b.id));
  const unit = ready[0];
  if (!unit) return endTurn;
  const moves = reachableHexes(scenario, state, unit.id);
  if (!moves.length) return endTurn;
  return policySide === "attacker"
    ? attackerCommand(scenario, state, unit, moves)
    : defenderCommand(scenario, state, unit, moves);
}
