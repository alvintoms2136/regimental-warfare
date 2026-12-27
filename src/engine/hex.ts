import type { HexCell, HexPoint, Scenario } from "./types";

const unshifted = [[-1, -1], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 0]] as const;
const shifted = [[-1, 0], [-1, 1], [0, -1], [0, 1], [1, 0], [1, 1]] as const;

export function hexDistance(a: HexPoint, b: HexPoint): number {
  const x = (point: HexPoint) => point.col - Math.floor(point.row / 2);
  const dx = x(a) - x(b);
  const dz = a.row - b.row;
  return Math.max(Math.abs(dx), Math.abs(dz), Math.abs(dx + dz));
}

export function neighbors(scenario: Scenario, point: HexPoint): readonly HexCell[] {
  const deltas = point.row % 2 === 0 ? unshifted : shifted;
  const cells: HexCell[] = [];
  for (const [dr, dc] of deltas) {
    const row = point.row + dr;
    const col = point.col + dc;
    if (row >= 0 && row < scenario.rows && col >= 0 && col < scenario.cols) {
      cells.push(scenario.cells[row * scenario.cols + col]);
    }
  }
  return cells;
}
