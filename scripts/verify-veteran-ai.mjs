import assert from "node:assert/strict";
import { createServer } from "vite";

// Standard vs Standard, then change one side at a time on identical starting seeds.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const load = name => server.ssrLoadModule("/src/" + name + ".ts");
  const { redGorge, twinFords, stoneGate, ashenCauseway, createGameState } = await load("engine/scenario");
  const { redGorgeResonance, twinFordsResonanceV2 } = await load("engine/resonance");
  const allModes = [redGorge, twinFords, stoneGate, redGorgeResonance, ashenCauseway, twinFordsResonanceV2];
  const { applyCommand } = await load("engine/game");
  const { replayCommands } = await load("engine/replay");
  const { chooseNextCommand } = await load("ai/policy");
  const { evaluateAttackerWinProb } = await load("ai/veteranFeatures");
  const { veteranWeights } = await load("ai/veteran");
  let samples = 0, correct = 0, squaredError = 0, matches = 0;
  function play(map, seed, veteranSide, validation) {
    let state = createGameState(map, seed);
    const orders = [], predictions = [];
    while (!state.outcome) {
      assert(orders.length < 240, "Match failed to finish");
      if (validation && !veteranSide && state.round >= 2 && state.commandCount % 2 === 0) {
        predictions.push(evaluateAttackerWinProb(map, state, veteranWeights));
      }
      const side = state.activeSide;
      const before = state.rngState;
      const order = chooseNextCommand(state, side + (side === veteranSide || veteranSide === "both" ? "_veteran" : "_standard"), map);
      assert.equal(state.rngState, before);
      assert(order);
      const result = applyCommand(map, state, order);
      assert(result.ok, result.error);
      orders.push(order);
      state = result.state;
    }
    const replay = replayCommands(map, seed, orders);
    assert(replay.ok, replay.error);
    assert.deepEqual(replay.state, state);
    matches++;
    const attackerWon = state.outcome.winner === "attacker";
    for (const p of predictions) {
      samples++;
      correct += (p >= 0.5) === attackerWon ? 1 : 0;
      squaredError += (p - Number(attackerWon)) ** 2;
    }
    return Number(attackerWon);
  }

  const results = [];
  for (const [first, count] of [[1001, 200], [5001, 400]]) {
    for (const map of allModes) {
      let base = 0, attack = 0, defend = 0;
      for (let seed = first; seed < first + count; seed++) {
        base += play(map, seed, null, first === 5001);
        attack += play(map, seed, "attacker");
        defend += 1 - play(map, seed, "defender");
      }
      const row = { map: map.resonance?.variantId ?? map.scenarioId, first, count,
        standardAttack: base, veteranAttack: attack, standardDefence: count - base, veteranDefence: defend };
      console.log(JSON.stringify(row));
      results.push(row);
    }
  }
  if (process.argv.includes("--spread")) {
    // Probe the unsigned seed range, including both endpoints and Veteran mirrors.
    const seeds = [0, 0xffff_ffff, ...Array.from({ length: 998 }, (_, i) => Math.imul(i + 1, 0x9e3779b9) >>> 0)];
    assert.equal(new Set(seeds).size, seeds.length);
    assert(seeds.every(seed => seed === 0 || seed > 22500));
    for (const map of allModes) {
      let base = 0, attack = 0, defend = 0, mirror = 0;
      for (const seed of seeds) {
        base += play(map, seed, null, false);
        attack += play(map, seed, "attacker", false);
        defend += 1 - play(map, seed, "defender", false);
        mirror += play(map, seed, "both", false);
      }
      const row = { map: map.resonance?.variantId ?? map.scenarioId, first: "spread", count: seeds.length,
        standardAttack: base, veteranAttack: attack, standardDefence: seeds.length - base,
        veteranDefence: defend, mirrorAttack: mirror };
      results.push(row);
      console.log(JSON.stringify(row));
    }
  }
  console.log(JSON.stringify({ matches, samples, validationAccuracy: correct / samples, validationBrier: squaredError / samples }));
  for (const row of results) {
    assert(row.veteranAttack > row.standardAttack && row.veteranDefence > row.standardDefence, JSON.stringify(row));
  }
} finally {
  await server.close();
}
