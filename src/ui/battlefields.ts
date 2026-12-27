import { campaignWaves } from "../engine/campaignWaves";
import { ashenCauseway, redGorge, stoneGate, twinFords } from "../engine/scenario";
import type { Scenario, Side, Unit } from "../engine/types";

export function commanderTitle(scenario: Scenario) {
  const commander = scenario.startingUnits.find(unit => unit.isCommander && unit.side === "attacker");
  return commander?.name.split("'s ")[0] ?? "Field Commander";
}

export function unitStatus(unit: Unit) {
  const readiness = unit.readiness ? unit.readiness[0].toUpperCase() + unit.readiness.slice(1) : "";
  return [
    readiness,
    unit.ward && `Ward +${unit.ward.stars}★`,
    unit.conductor && `Conductor ${unit.conductor.pips}/${unit.conductor.maxPips}`,
    unit.conductorAura && `Aura +${unit.conductorAura.stars}★`,
  ].filter(Boolean).join(" · ");
}

const briefings = {
  [redGorge.scenarioId]: {
    title: "Red Gorge", target: "Tower", slug: "red-gorge",
    orders: "Keep the beacon burning. Hold the Signal Tower or defeat the Field Commander.",
    opening: "Try the center goblins at D7 in a new local match. Preview the bridge at D5, then select the guard at C4.",
  },
  [twinFords.scenarioId]: {
    title: "Twin Fords", target: "Fort", slug: "twin-fords",
    orders: "The beacon held. Lead the blue relief column over either crossing and take the East Fort.",
    opening: "Send the northern Guard from C3 to F3, or take the southern bridge from C7 to F7. Only infantry can capture the fort.",
  },
  [stoneGate.scenarioId]: {
    title: "The Stone Gate", target: "Gate Keep", slug: "stone-gate",
    orders: "Push through the highland pass and take the Gate Keep at J5 before the bastion seals the road.",
    opening: "Use the central ridge spine to screen your battery or flank through Timber Hollow. Only infantry can capture the Gate Keep.",
  },
  [ashenCauseway.scenarioId]: {
    title: "Ashen Causeway", target: "Watch Citadel", slug: "ashen-causeway",
    orders: "Force the three arched spans across the ash gorge and seize the Watch Citadel at J5 before the siege stalls.",
    opening: "Contest the central span at E5 or turn the flanks via E3 and E7 while keeping your Field Commander clear of the Citadel Catapult.",
  },
  [campaignWaves.waveScenarioId]: {
    title: "Stone Gate · Counter-Wave", target: "Gate Keep", slug: "stone-gate-wave2",
    orders: "Hold the captured Gate Keep at J5 for 4 rounds or defeat the Relief Warlord to earn +1 reserve supply.",
    opening: "Blue companies now defend the Keep. Screen J5 and punish approaching Relief Boar Riders with Wand Battery fire.",
  },
};

export function briefing(scenario: Scenario) {
  return briefings[scenario.scenarioId];
}

// The campaign army stays blue when it switches from defending to attacking.
export function faction(scenario: Scenario, side: Side) {
  return scenario.soloSide === side ? "blue" : "rust";
}

export function soloLabel(scenario: Scenario) {
  return scenario.soloSide === "attacker" ? "Solo Attacker" : "Solo Defender";
}
