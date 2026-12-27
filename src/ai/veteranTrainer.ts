import { redGorgeResonance } from "../engine/resonance";
import { applyCommand } from "../engine/game";
import { createGameState, redGorge, stoneGate, twinFords } from "../engine/scenario";
import type { Scenario } from "../engine/types";
import { chooseNextCommand } from "./policy";
import { extractPositionFeatures, VETERAN_FEATURE_NAMES } from "./veteranFeatures";
import type { VeteranWeightsModel } from "./veteranFeatures";

interface Sample {
  readonly features: readonly number[];
  readonly label: number;
}

// Offline pure-TS self-play logistic regression trainer (zero ML dependencies).
// Plays deterministic seeded matches across both Red Gorge variants, Twin Fords and Stone Gate,
// records mid-match tactical feature vectors labeled by match winner, and fits frozen linear weights.
export function trainVeteranModelOffline(
  seedsPerScenario = 2500,
  epochs = 160,
  learningRate = 0.45,
  l2 = 0.001,
): { readonly model: VeteranWeightsModel; readonly accuracy: number; readonly brier: number } {
  const pool: readonly Scenario[] = [redGorge, twinFords, stoneGate, redGorgeResonance];
  const samples: Sample[] = [];
  let trainedMatches = 0;

  for (const scenario of pool) {
    for (let seed = 1; seed <= seedsPerScenario; seed++) {
      let state = createGameState(scenario, 20000 + seed);
      const matchStates: (readonly number[])[] = [];
      let guard = 0;
      while (!state.outcome && guard < 240) {
        // Sample mid-to-late tactical positions where state features separate winners from losers
        if (state.round >= 2 && state.commandCount % 2 === 0) {
          matchStates.push(extractPositionFeatures(scenario, state));
        }
        const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
        const cmd = chooseNextCommand(state, policy, scenario)!;
        const next = applyCommand(scenario, state, cmd);
        if (!next.ok) throw new Error(next.error);
        state = next.state;
        guard++;
      }
      if (!state.outcome) throw new Error("Unfinished training match");
      trainedMatches++;
      const label = state.outcome.winner === "attacker" ? 1 : 0;
      for (const features of matchStates) {
        samples.push({ features, label });
      }
    }
  }

  const dim = VETERAN_FEATURE_NAMES.length;
  const weights = new Array<number>(dim).fill(0);
  let bias = 0;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const gradW = new Array<number>(dim).fill(0);
    let gradB = 0;
    for (const sample of samples) {
      let z = bias;
      for (let i = 0; i < dim; i++) z += weights[i]! * sample.features[i]!;
      const pred = 1 / (1 + Math.exp(-z));
      const err = pred - sample.label;
      gradB += err;
      for (let i = 0; i < dim; i++) gradW[i] = gradW[i]! + err * sample.features[i]!;
    }
    const n = Math.max(1, samples.length);
    bias -= (learningRate * gradB) / n;
    for (let i = 0; i < dim; i++) {
      weights[i] = weights[i]! - learningRate * (gradW[i]! / n + l2 * weights[i]!);
    }
  }

  const rounded = weights.map((w) => Number(w.toFixed(4)));
  const roundedBias = Number(bias.toFixed(4));

  let correct = 0;
  let brierSum = 0;
  for (const sample of samples) {
    let z = roundedBias;
    for (let i = 0; i < dim; i++) z += rounded[i]! * sample.features[i]!;
    const p = 1 / (1 + Math.exp(-z));
    if ((p >= 0.5 ? 1 : 0) === sample.label) correct++;
    brierSum += (p - sample.label) ** 2;
  }

  const model: VeteranWeightsModel = Object.freeze({
    schemaVersion: "1.0.0",
    modelVersion: "1.1.0",
    trainedMatches,
    trainingSamples: samples.length,
    featureNames: VETERAN_FEATURE_NAMES,
    bias: roundedBias,
    weights: Object.freeze(rounded),
  });

  return {
    model,
    accuracy: Number((correct / Math.max(1, samples.length)).toFixed(4)),
    brier: Number((brierSum / Math.max(1, samples.length)).toFixed(4)),
  };
}
