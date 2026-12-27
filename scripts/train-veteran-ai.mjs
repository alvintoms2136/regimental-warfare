import { writeFileSync } from "node:fs";
import { createServer } from "vite";

// Reproducible offline self-play trainer CLI for CARD-18 Veteran AI.
// Uses Vite's SSR loader to execute pure-TS src/ai/veteranTrainer.ts with zero runtime ML deps.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
try {
  const { trainVeteranModelOffline } = await server.ssrLoadModule("/src/ai/veteranTrainer.ts");
  const seeds = Number(process.argv.slice(2).find(arg => arg !== "--write") ?? 2500);
  if (!Number.isSafeInteger(seeds) || seeds < 1) throw new Error("Expected positive seeds per scenario");
  const { model, accuracy, brier } = trainVeteranModelOffline(seeds, 160, 0.45, 0.001);
  console.log(
    JSON.stringify({
      trainedMatches: model.trainedMatches,
      trainingSamples: model.trainingSamples,
      trainingAccuracy: accuracy,
      trainingBrier: brier,
      bias: model.bias,
      weights: model.weights,
    }, null, 2),
  );
  if (process.argv.includes("--write")) {
    writeFileSync("fixtures/veteran-ai-weights.v1.json", JSON.stringify(model, null, 2) + "\n");
    console.log("Wrote fixtures/veteran-ai-weights.v1.json");
  }
} finally {
  await server.close();
}
