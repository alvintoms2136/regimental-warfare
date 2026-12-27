import { expect, test } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { musterForTwinFords } from "../../src/engine/campaign";
import { previewFlankDeployment, resolveCampaignEnding } from "../../src/engine/campaignConvoy";
import type {
  CampaignEndingId,
  CrossingFlankOption,
  EscortSlotOption,
  OpeningCartOption,
} from "../../src/engine/campaignConvoy";
import { applyCommand } from "../../src/engine/game";
import { replayCommands } from "../../src/engine/replay";
import { createGameState, redGorge, twinFords } from "../../src/engine/scenario";
import type { Command, GameState } from "../../src/engine/types";

function terminalRedGorge(g1: number, g2: number, wb: number): GameState {
  const opening = createGameState(redGorge, 1337);
  const strengths: Record<string, number> = { G1: g1, G2: g2, WB: wb };
  const units = opening.units
    .map((unit) => ({ ...unit, acted: true, strength: strengths[unit.id] ?? unit.strength }))
    .filter((unit) => unit.strength > 0);
  return {
    ...opening,
    units,
    round: redGorge.rules.maxRounds,
    activeSide: "defender",
    outcome: g1 || g2 || wb
      ? { winner: "defender", reason: "hold_signal" }
      : { winner: "attacker", reason: "defenders_routed" },
  };
}

interface OpeningCase {
  readonly label: string;
  readonly rg: readonly [number, number, number];
  readonly cart: OpeningCartOption;
  readonly escort: EscortSlotOption;
  readonly flank: CrossingFlankOption;
}

const DISTINCT_OPENINGS: readonly OpeningCase[] = [
  { label: "worked_rescue_west_north (9/8/9)", rg: [9, 0, 4], cart: "rescue_families", escort: "west-guard", flank: "north" },
  { label: "worked_rescue_east_north (8/9/9)", rg: [9, 0, 4], cart: "rescue_families", escort: "east-guard", flank: "north" },
  { label: "worked_cart_west_north (10/8/9)", rg: [9, 0, 4], cart: "keep_cart", escort: "west-guard", flank: "north" },
  { label: "worked_cart_west_south (8/10/9)", rg: [9, 0, 4], cart: "keep_cart", escort: "west-guard", flank: "south" },
  { label: "worked_cart_east_north (10/9/9)", rg: [9, 0, 4], cart: "keep_cart", escort: "east-guard", flank: "north" },
  { label: "worked_cart_east_south (9/10/9)", rg: [9, 0, 4], cart: "keep_cart", escort: "east-guard", flank: "south" },
  { label: "worst_rescue (8/8/9)", rg: [0, 0, 0], cart: "rescue_families", escort: "west-guard", flank: "north" },
  { label: "worst_cart_south (8/10/9)", rg: [0, 0, 0], cart: "keep_cart", escort: "east-guard", flank: "south" },
];

test("CARD-24 paired 200-seed checks across every distinct convoy deployment opening", { timeout: 90_000 }, () => {
  // Fresh Twin Fords reference
  let freshWins = 0;
  for (let seed = 1; seed <= 200; seed++) {
    let state = createGameState(twinFords, seed);
    while (!state.outcome) {
      const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
      const order = chooseNextCommand(state, policy, twinFords)!;
      const next = applyCommand(twinFords, state, order);
      if (!next.ok) throw new Error(next.error);
      state = next.state;
    }
    if (state.outcome.winner === "attacker") freshWins++;
  }

  const results = DISTINCT_OPENINGS.map((openingCase) => {
    const [g1, g2, wb] = openingCase.rg;
    const rgState = terminalRedGorge(g1, g2, wb);
    const mustered = musterForTwinFords(rgState);
    if (!mustered.ok) throw new Error(mustered.error);
    const deployed = previewFlankDeployment(
      mustered.roster,
      openingCase.cart,
      openingCase.escort,
      openingCase.flank,
    );
    if (!deployed.ok) throw new Error(deployed.error);
    const scenario = deployed.deployment.scenario;

    let attackerWins = 0;
    let escortSurvivals = 0;
    let totalRounds = 0;
    let illegalCommands = 0;
    let replayDrift = 0;
    const endings: Record<CampaignEndingId, number> = {
      fort_taken_convoy_saved: 0,
      fort_taken_convoy_lost: 0,
      fort_lost_convoy_saved: 0,
      fort_lost_convoy_lost: 0,
    };

    for (let seed = 1; seed <= 200; seed++) {
      let state = createGameState(scenario, seed);
      const commands: Command[] = [];
      const limit = scenario.rules.maxRounds * (state.units.length + 3);
      while (!state.outcome) {
        const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
        const order = chooseNextCommand(state, policy, scenario);
        if (!order || commands.length >= limit) {
          illegalCommands++;
          throw new Error(`${openingCase.label} failed to finish on seed ${seed}`);
        }
        const applied = applyCommand(scenario, state, order);
        if (!applied.ok) {
          illegalCommands++;
          throw new Error(`${openingCase.label} illegal command on seed ${seed}: ${applied.error}`);
        }
        commands.push(order);
        state = applied.state;
      }

      if (state.outcome.winner === "attacker") attackerWins++;
      totalRounds += state.round;
      const resolved = resolveCampaignEnding(rgState.outcome!, state, deployed.deployment);
      if (!resolved.ok) throw new Error(resolved.error);
      if (resolved.ending.escortSurvived) escortSurvivals++;
      endings[resolved.ending.endingId]++;

      const replayed = replayCommands(scenario, seed, commands);
      if (!replayed.ok || JSON.stringify(replayed.state) !== JSON.stringify(state)) {
        replayDrift++;
      }
    }

    const diffPp = Number((((attackerWins - freshWins) / 200) * 100).toFixed(1));
    return {
      label: openingCase.label,
      escortUnitId: deployed.deployment.escortUnitId,
      escortStrength: deployed.deployment.escortStartStrength,
      otherStrength: deployed.deployment.otherGuardStartStrength,
      attackerWins,
      winRatePct: Number(((attackerWins / 200) * 100).toFixed(1)),
      diffVsFreshPp: diffPp,
      escortSurvivalPct: Number(((escortSurvivals / 200) * 100).toFixed(1)),
      avgRounds: Number((totalRounds / 200).toFixed(2)),
      endings,
      illegalCommands,
      replayDrift,
    };
  });

  console.log("CARD-24 DISTINCT CONVOY OPENINGS (seeds 1..200):\n" + JSON.stringify(results, null, 2));

  for (const row of results) {
    expect(row.illegalCommands).toBe(0);
    expect(row.replayDrift).toBe(0);
    expect(row.diffVsFreshPp).toBeGreaterThanOrEqual(-10);
    expect(row.attackerWins).toBeGreaterThan(0);
    expect(row.attackerWins).toBeLessThan(200);
  }
});
