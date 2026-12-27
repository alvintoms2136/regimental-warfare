import { replayCommands } from "../engine/replay";
import { redGorgeResonance } from "../engine/resonance";
import { redGorge } from "../engine/scenario";
import type { Command, Scenario } from "../engine/types";
import type { Match } from "./match";

const pass: Command = { type: "end_turn" };
const wait = (unitId: string, ...path: string[]): Command => ({ type: "unit_action", unitId, path, action: "wait" });
const shelter = (unitId: string, targetUnitId: string, ...path: string[]): Command =>
  ({ type: "unit_action", unitId, path, action: "shelter", targetUnitId });

interface Scene {
  scenario: Scenario;
  seed: number;
  commands: readonly Command[];
  selected: string;
  destination?: string;
  target: string;
}

// Each prefix ends before the decision under review. The preview is never a saved order.
const scenes = new Map<string, Scene>([
  ["bridge-clash", {
    scenario: redGorge, seed: 1337, selected: "S1", destination: "D5", target: "G1",
    commands: [wait("S2", "E7")],
  }],
  ["res-wb-dilemma", {
    scenario: redGorgeResonance, seed: 1337, selected: "WB", target: "B1",
    commands: [
      wait("B1", "C7", "C6"), wait("S1", "D7", "C6", "D5"), wait("SC", "D9", "C8", "D7"),
      shelter("S2", "B1", "E7", "D6"), pass,
    ],
  }],
  ["res-ward-burn-zero", {
    scenario: redGorgeResonance, seed: 9, selected: "G1", target: "B1",
    commands: [wait("B1", "C7", "C6", "D5"), pass, shelter("G2", "G1", "E3", "D4")],
  }],
  ["res-tower-clock", {
    scenario: redGorgeResonance, seed: 26, selected: "WB", target: "S1",
    commands: [
      wait("S1", "D7", "C6", "D5"), wait("S2", "E7", "D6"), pass,
      wait("G1", "C4", "C3", "B3", "A4"), wait("G2", "E3", "F3", "G3"), wait("WB", "B3"), pass,
      { type: "unit_action", action: "capture", unitId: "S1", path: ["D5", "D4", "D3", "D2"] },
      shelter("S2", "S1", "D6", "D5", "D4", "D3"), pass,
    ],
  }],
]);

export function openScene(id: string | null) {
  const scene = id && scenes.get(id);
  if (!scene) return null;
  const { scenario, seed, commands } = scene;
  const result = replayCommands(scenario, seed, commands);
  if (!result.ok) throw new Error(`${id}: ${result.error}`);
  const match: Match = {
    scenario, mode: "local_two_player", commands, state: result.state, events: result.events,
  };
  return { match, selected: scene.selected, destination: scene.destination, target: scene.target };
}
