import { roleIds } from "./types";
import { hexDistance, neighbors } from "./hex";
import type { GameState, HexCell, Scenario, Side, Unit } from "./types";

export interface EnemyThreatMap {
  readonly melee: ReadonlySet<string>;
  readonly ranged: ReadonlySet<string>;
  readonly all: ReadonlySet<string>;
  readonly sourcesByHex: ReadonlyMap<string, readonly string[]>;
}

export interface ReachableHex {
  readonly hex: string;
  readonly cost: number;
  readonly path: readonly string[];
}

type MovementContext = {
  readonly scenario: Scenario;
  readonly unit: Unit;
  readonly occupied: ReadonlyMap<string, Unit>;
  readonly enemyCells: readonly HexCell[];
};

function context(scenario: Scenario, state: GameState, unit: Unit): MovementContext {
  return {
    scenario,
    unit,
    occupied: new Map(state.units.map((other) => [other.hex, other])),
    enemyCells: state.units.flatMap((other) => {
      const cell = scenario.cellsById[other.hex];
      return other.side !== unit.side && cell ? [cell] : [];
    }),
  };
}

function enteredCost({ scenario, unit, occupied }: MovementContext, cell: HexCell): number | null {
  const occupant = occupied.get(cell.id);
  const flags = scenario.rules.movement;
  if (occupant && occupant.id !== unit.id) {
    const blocks = occupant.side === unit.side ? !flags.friendlyPassThrough : flags.enemyBlocksPassage;
    if (blocks) return null;
  }
  return scenario.terrainTypes[cell.terrain].moveCost[unit.role];
}

function stopsMovement({ scenario, enemyCells }: MovementContext, cell: HexCell): boolean {
  return scenario.rules.movement.zoneOfControlStopsOnEnter &&
    enemyCells.some((enemy) => hexDistance(cell, enemy) === 1);
}

export function validatePath(
  scenario: Scenario,
  state: GameState,
  unit: Unit,
  path: readonly string[],
): { readonly ok: true; readonly destination: string; readonly cost: number } |
   { readonly ok: false; readonly error: string } {
  const origin = scenario.cellsById[unit.hex];
  if (!origin || path[0] !== unit.hex) {
    return { ok: false, error: "Path must start on the regiment's hex" };
  }

  const move = context(scenario, state, unit);
  const budget = scenario.roles[unit.role].move;
  let previous = origin;
  let cost = 0;
  for (let index = 1; index < path.length; index++) {
    const next = scenario.cellsById[path[index]];
    if (!next || hexDistance(previous, next) !== 1) {
      return { ok: false, error: "Every move step must enter an adjacent board hex" };
    }
    const entry = enteredCost(move, next);
    if (entry === null) return { ok: false, error: `Cannot enter ${next.id}` };
    cost += entry;
    if (cost > budget) return { ok: false, error: "Path exceeds the regiment's move allowance" };
    if (index < path.length - 1 && stopsMovement(move, next)) {
      return { ok: false, error: `Enemy zone of control ends movement at ${next.id}` };
    }
    previous = next;
  }

  const occupant = move.occupied.get(previous.id);
  if (occupant && occupant.id !== unit.id) {
    return { ok: false, error: `Cannot stop on occupied hex ${previous.id}` };
  }
  return { ok: true, destination: previous.id, cost };
}

function byHex(left: ReachableHex, right: ReachableHex): number {
  return left.hex < right.hex ? -1 : left.hex > right.hex ? 1 : 0;
}

export function reachableHexes(scenario: Scenario, state: GameState, unitId: string): readonly ReachableHex[] {
  if (state.outcome) return [];
  const unit = state.units.find((entry) => entry.id === unitId);
  if (!unit || unit.acted || unit.side !== state.activeSide) return [];
  const origin = scenario.cellsById[unit.hex];
  if (!origin) return [];

  const move = context(scenario, state, unit);
  const budget = scenario.roles[unit.role].move;
  const initial = { hex: origin.id, path: [origin.id], cost: 0 };
  const best = new Map<string, ReachableHex>([[origin.id, initial]]);
  const frontier: { cell: HexCell; move: ReachableHex }[] = [{ cell: origin, move: initial }];

  while (frontier.length > 0) {
    frontier.sort((left, right) => left.move.cost - right.move.cost || byHex(left.move, right.move));
    const current = frontier.shift();
    if (!current || best.get(current.cell.id) !== current.move) continue;
    // Zone of control applies on entry. The original position can always be explored.
    if (current.cell !== origin && stopsMovement(move, current.cell)) continue;

    for (const cell of neighbors(scenario, current.cell)) {
      const entry = enteredCost(move, cell);
      if (entry === null) continue;
      const cost = current.move.cost + entry;
      if (cost > budget || cost >= (best.get(cell.id)?.cost ?? Infinity)) continue;
      const destination = { hex: cell.id, cost, path: [...current.move.path, cell.id] };
      best.set(cell.id, destination);
      frontier.push({ cell, move: destination });
    }
  }

  return [...best.values()]
    .filter(({ hex }) => hex === unit.hex || !move.occupied.has(hex))
    .sort(byHex);
}

// Preview one fresh activation with all other regiments in their current positions.
export function inspectRange(scenario: Scenario, state: GameState, unit: Unit) {
  const routes = reachableHexes(scenario, {
    ...state, activeSide: unit.side,
    units: state.units.map(other => other.id === unit.id ? { ...other, acted: false } : other),
  }, unit.id);
  const movement = new Set(routes.map(route => route.hex));
  movement.delete(unit.hex);
  const threat = new Set<string>();
  const role = scenario.roles[unit.role];
  const occupiable = scenario.cells.filter(cell =>
    roleIds.some(id => scenario.terrainTypes[cell.terrain]!.moveCost[id] !== null));
  for (const { hex, cost } of routes) {
    if (cost && unit.role === "battery" && scenario.rules.movement.batteryMovePreventsAttack) continue;
    for (const cell of occupiable) {
      const distance = hexDistance(scenario.cellsById[hex]!, cell);
      if (distance >= role.minRange && distance <= role.maxRange && (role.isIndirect || distance === 1)) {
        threat.add(cell.id);
      }
    }
  }
  threat.delete(unit.hex);
  return { movement, threat };
}

// Pure union of opposing regiments' melee and indirect-fire danger hexes.
// Leaves GameState and rngState untouched.
export function enemyThreatHexes(
  scenario: Scenario,
  state: GameState,
  side: Side,
): EnemyThreatMap {
  const melee = new Set<string>();
  const ranged = new Set<string>();
  const all = new Set<string>();
  const sources = new Map<string, Set<string>>();

  if (state.outcome) {
    return { melee, ranged, all, sourcesByHex: new Map() };
  }

  for (const unit of state.units) {
    if (unit.side === side) continue;
    const { threat } = inspectRange(scenario, state, unit);
    const isRanged = scenario.roles[unit.role].isIndirect;
    for (const hex of threat) {
      all.add(hex);
      if (isRanged) ranged.add(hex);
      else melee.add(hex);
      let list = sources.get(hex);
      if (!list) {
        list = new Set<string>();
        sources.set(hex, list);
      }
      list.add(unit.id);
    }
  }

  const sourcesByHex = new Map<string, readonly string[]>();
  for (const [hex, ids] of sources) {
    sourcesByHex.set(hex, Object.freeze([...ids].sort()));
  }

  return { melee, ranged, all, sourcesByHex };
}
