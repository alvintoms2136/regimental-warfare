import type { GameState, Outcome, Scenario } from "./types";

export function evaluateVictory(scenario: Scenario, state: GameState, deadline: boolean): Outcome | null {
  if (state.tower.remainingPoints === 0) return { winner: "attacker", reason: "tower_captured" };
  const living = state.units.filter((unit) => unit.strength > 0);
  const commander = scenario.startingUnits.find((unit) => unit.side === "attacker" && unit.isCommander);
  if (commander && !living.some((unit) => unit.id === commander.id)) {
    return { winner: "defender", reason: "commander_broken" };
  }
  if (!living.some((unit) => unit.side === "defender")) return { winner: "attacker", reason: "defenders_routed" };
  if (!living.some((unit) => unit.side === "attacker")) return { winner: "defender", reason: "attackers_routed" };
  return deadline ? { winner: "defender", reason: "hold_signal" } : null;
}
