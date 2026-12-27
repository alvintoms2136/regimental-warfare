import fixture from "../../fixtures/red-gorge.v1.json" with { type: "json" };
import fords from "../../fixtures/twin-fords.v1.json" with { type: "json" };
import gate from "../../fixtures/stone-gate.v1.json" with { type: "json" };
import causeway from "../../fixtures/ashen-causeway.v1.json" with { type: "json" };
import { roleIds } from "./types";
import type { GameState, HexCell, Role, RoleId, Scenario, Side, Terrain, Unit } from "./types";

function invalid(field: string): never {
  throw new Error(`Invalid scenario fixture at ${field}`);
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

function list(value: unknown, field: string): readonly unknown[] {
  if (!Array.isArray(value)) invalid(field);
  return value;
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

function side(value: unknown, field: string): Side {
  if (value !== "attacker" && value !== "defender") invalid(field);
  return value;
}

function readRole(value: unknown, id: RoleId): Role {
  const field = `roles.${id}`;
  const role = record(value, field);
  const minRange = integer(role.minRange, `${field}.minRange`, 1);
  return Object.freeze({
    label: label(role.label, `${field}.label`),
    move: integer(role.move, `${field}.move`),
    minRange,
    maxRange: integer(role.maxRange, `${field}.maxRange`, minRange),
    armor: integer(role.armor, `${field}.armor`),
    canCapture: bool(role.canCapture, `${field}.canCapture`),
    canRetaliate: bool(role.canRetaliate, `${field}.canRetaliate`),
    isIndirect: bool(role.isIndirect, `${field}.isIndirect`),
  });
}

function readTerrain(value: unknown, id: string): Terrain {
  const field = `terrainTypes.${id}`;
  const terrain = record(value, field);
  const costs = record(terrain.moveCost, `${field}.moveCost`);
  const cost = (role: RoleId) =>
    costs[role] === null ? null : integer(costs[role], `${field}.moveCost.${role}`, 1);
  return Object.freeze({
    label: label(terrain.label, `${field}.label`),
    defenseStars: integer(terrain.defenseStars, `${field}.defenseStars`),
    moveCost: Object.freeze({ infantry: cost("infantry"), heavy: cost("heavy"), battery: cost("battery") }),
  });
}

function readUnit(value: unknown, index: number): Unit {
  const field = `units[${index}]`;
  const unit = record(value, field);
  const role = roleIds.find((id) => id === unit.role);
  if (!role) invalid(`${field}.role`);
  const strength = integer(unit.strength, `${field}.strength`, 1);
  return Object.freeze({
    id: label(unit.id, `${field}.id`),
    name: label(unit.name, `${field}.name`),
    side: side(unit.side, `${field}.side`),
    role,
    hex: label(unit.hex, `${field}.hex`),
    strength,
    maxStrength: integer(unit.maxStrength, `${field}.maxStrength`, strength),
    isCommander: bool(unit.isCommander, `${field}.isCommander`),
    acted: false,
  });
}

export function loadScenario(value: unknown): Scenario {
  const data = record(value, "root");
  const grid = record(data.grid, "grid");
  if (grid.topology !== "pointy-top-odd-r") invalid("grid.topology");
  const cols = integer(grid.cols, "grid.cols", 1);
  const rows = integer(grid.rows, "grid.rows", 1);
  const colLabels = list(grid.colLabels, "grid.colLabels").map((col) => label(col, "grid.colLabels"));
  const rowLabels = list(grid.rowLabels, "grid.rowLabels");
  if (colLabels.length !== cols || colLabels.some((col) => !/^[A-Z]+$/.test(col)) ||
      new Set(colLabels).size !== cols) invalid("grid.colLabels");
  if (rowLabels.length !== rows || rowLabels.some((row, index) => row !== index + 1)) invalid("grid.rowLabels");
  const shiftedRows = list(grid.shiftedRows, "grid.shiftedRows");
  if (shiftedRows.length !== Math.floor(rows / 2) ||
      shiftedRows.some((row, index) => row !== (index + 1) * 2)) invalid("grid.shiftedRows");

  const terrainTypes = Object.freeze(Object.fromEntries(
    Object.entries(record(data.terrainTypes, "terrainTypes")).map(([id, terrain]) => [id, readTerrain(terrain, id)]),
  ));
  const roleData = record(data.roles, "roles");
  const roles = Object.freeze({
    infantry: readRole(roleData.infantry, "infantry"),
    heavy: readRole(roleData.heavy, "heavy"),
    battery: readRole(roleData.battery, "battery"),
  });
  const terrainOverrides = record(data.terrainOverrides, "terrainOverrides");
  const defaultTerrain = label(data.defaultTerrain, "defaultTerrain");
  if (!Object.hasOwn(terrainTypes, defaultTerrain)) invalid("defaultTerrain");
  const cells: HexCell[] = [];
  const cellsById: Record<string, HexCell | undefined> = Object.create(null);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const id = `${colLabels[col]}${row + 1}`;
      const terrain = Object.hasOwn(terrainOverrides, id)
        ? label(terrainOverrides[id], `terrainOverrides.${id}`)
        : defaultTerrain;
      if (!Object.hasOwn(terrainTypes, terrain)) invalid(`terrainOverrides.${id}`);
      const cell = Object.freeze({ id, row, col, terrain });
      cells.push(cell);
      cellsById[id] = cell;
    }
  }
  for (const id of Object.keys(terrainOverrides)) {
    if (!Object.hasOwn(cellsById, id)) invalid(`terrainOverrides.${id}`);
  }

  const water = cells.filter(cell => cell.terrain === "river" || cell.terrain === "bridge");
  const axis = (["row", "col"] as const).find(key =>
    water.length > 0 && water.every(cell => cell[key] === water[0][key]));
  const units = list(data.units, "units").map(readUnit);
  const unitIds = new Set<string>();
  const occupied = new Set<string>();
  for (const unit of units) {
    if (unitIds.has(unit.id)) invalid(`units.${unit.id}.id`);
    unitIds.add(unit.id);
    const cell = Object.hasOwn(cellsById, unit.hex) ? cellsById[unit.hex] : undefined;
    if (!cell || occupied.has(unit.hex) || terrainTypes[cell.terrain].moveCost[unit.role] === null) {
      invalid(`units.${unit.id}.hex`);
    }
    occupied.add(unit.hex);
  }

  const rules = record(data.rules, "rules");
  const towerHex = label(rules.towerHex, "rules.towerHex");
  if (cellsById[towerHex]?.terrain !== "tower") invalid("rules.towerHex");
  const move = record(rules.movement, "rules.movement");
  if (move.occupiedBlocksStopping !== true) invalid("rules.movement.occupiedBlocksStopping");
  const aura = record(rules.commanderAura, "rules.commanderAura");
  if (aura.type !== "adjacent_friendly_bonus_hit" || aura.appliesToSelf !== false) {
    invalid("rules.commanderAura");
  }
  const combat = record(rules.combat, "rules.combat");
  const dieSides = integer(combat.dieSides, "rules.combat.dieSides", 2);
  const hitThreshold = integer(combat.hitThreshold, "rules.combat.hitThreshold", 2);
  const maxMitigationPct = integer(combat.maxMitigationPct, "rules.combat.maxMitigationPct");
  if (dieSides > 0x1_0000_0000) invalid("rules.combat.dieSides");
  if (hitThreshold > dieSides) invalid("rules.combat.hitThreshold");
  if (maxMitigationPct > 100) invalid("rules.combat.maxMitigationPct");
  const matchups = record(combat.matchupTwice, "rules.combat.matchupTwice");
  integer(matchups.default, "rules.combat.matchupTwice.default", 1);
  return Object.freeze({
    schemaVersion: label(data.schemaVersion, "schemaVersion"),
    scenarioId: label(data.scenarioId, "scenarioId"),
    scenarioVersion: label(data.scenarioVersion, "scenarioVersion"),
    rulesVersion: label(data.rulesVersion, "rulesVersion"),
    name: label(data.name, "name"),
    soloSide: side(data.soloSide, "soloSide"),
    riverLine: axis ? Object.freeze({ axis, index: water[0][axis] }) : null,
    rows,
    cols,
    cells: Object.freeze(cells),
    cellsById: Object.freeze(cellsById),
    terrainTypes,
    roles,
    startingUnits: Object.freeze(units),
    rules: Object.freeze({
      maxRounds: integer(rules.maxRounds, "rules.maxRounds", 1),
      firstSide: side(rules.firstSide, "rules.firstSide"),
      towerHex,
      towerMaxCapturePoints: integer(rules.towerMaxCapturePoints, "rules.towerMaxCapturePoints", 1),
      commanderAura: Object.freeze({
        enabled: bool(aura.enabled, "rules.commanderAura.enabled"),
        bonusHits: integer(aura.bonusHits, "rules.commanderAura.bonusHits"),
      }),
      combat: Object.freeze({
        dieSides,
        hitThreshold,
        terrainStarMitigationPct: integer(combat.terrainStarMitigationPct, "rules.combat.terrainStarMitigationPct"),
        armorMitigationPct: integer(combat.armorMitigationPct, "rules.combat.armorMitigationPct"),
        maxMitigationPct,
        matchupTwice: Object.freeze(Object.fromEntries(
          Object.entries(matchups).map(([pair, factor]) => [
            pair, integer(factor, `rules.combat.matchupTwice.${pair}`, 1),
          ]),
        )),
      }),
      movement: Object.freeze({
        friendlyPassThrough: bool(move.friendlyPassThrough, "rules.movement.friendlyPassThrough"),
        enemyBlocksPassage: bool(move.enemyBlocksPassage, "rules.movement.enemyBlocksPassage"),
        occupiedBlocksStopping: true,
        zoneOfControlStopsOnEnter: bool(move.zoneOfControlStopsOnEnter, "rules.movement.zoneOfControlStopsOnEnter"),
        batteryMovePreventsAttack: bool(move.batteryMovePreventsAttack, "rules.movement.batteryMovePreventsAttack"),
      }),
    }),
  });
}

export const redGorge = loadScenario(fixture);
// Both battles share the v1 role, terrain and combat tables. Replace the map and roster in full.
export const twinFords = loadScenario({
  ...fixture, ...fords,
  grid: { ...fixture.grid, ...fords.grid },
  rules: { ...fixture.rules, ...fords.rules },
  terrainTypes: {
    ...fixture.terrainTypes,
    tower: { ...fixture.terrainTypes.tower, label: fords.objective },
  },
});
export const stoneGate = loadScenario({
  ...fixture, ...gate,
  grid: { ...fixture.grid, ...gate.grid },
  rules: { ...fixture.rules, ...gate.rules },
  terrainTypes: {
    ...fixture.terrainTypes,
    tower: { ...fixture.terrainTypes.tower, label: gate.objective },
  },
});
export const ashenCauseway = loadScenario({
  ...fixture, ...causeway,
  grid: { ...fixture.grid, ...causeway.grid },
  rules: { ...fixture.rules, ...causeway.rules },
  terrainTypes: {
    ...fixture.terrainTypes,
    tower: { ...fixture.terrainTypes.tower, label: causeway.objective },
  },
});
export const scenarios = [redGorge, twinFords, stoneGate, ashenCauseway] as const;

export function createGameState(scenario: Scenario, seed: number): GameState {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
    throw new Error("A game seed must be an unsigned 32-bit integer");
  }
  const points = scenario.rules.towerMaxCapturePoints;
  const variant = scenario.resonance;
  return Object.freeze({
    schemaVersion: scenario.schemaVersion,
    scenarioId: scenario.scenarioId,
    scenarioVersion: scenario.scenarioVersion,
    rulesVersion: scenario.rulesVersion,
    ...(variant ? { variantId: variant.variantId, variantVersion: variant.variantVersion } : {}),
    seed,
    rngState: seed,
    round: 1,
    activeSide: scenario.rules.firstSide,
    ...(variant ? { quartz: Object.freeze({ ...variant.rules.startingQuartz }) } : {}),
    ...(variant?.rules.bridgeMemory?.enabled ? { bridgeImprints: Object.freeze([]) } : {}),
    tower: Object.freeze({
      hex: scenario.rules.towerHex,
      remainingPoints: points,
      maxPoints: points,
      capturerUnitId: null,
    }),
    units: scenario.startingUnits,
    outcome: null,
    commandCount: 0,
  });
}
