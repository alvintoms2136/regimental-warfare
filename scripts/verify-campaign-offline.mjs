// Run after npm run build:offline.
// Generates two deterministic contrasting walkthrough saves from the pure engine,
// opens dist/Red-Gorge.html offline over file:// in Chromium with all network blocked,
// verifies save, export, import, reload-once decisions, resume, and both contrasting endings,
// and saves desktop and phone screenshots under test-results unless --update-evidence is explicit.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const htmlPath = path.resolve("dist/Red-Gorge.html");
const fileUrl = pathToFileURL(htmlPath).href;
const output = process.argv.includes("--update-evidence") ? "docs/campaign-review-assets" : "test-results/campaign-review-assets";
const outDir = path.resolve(output);

await mkdir(outDir, { recursive: true });

async function generateVerifiedWalkthroughs() {
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { createCampaignRun, confirmCampaignChoice, applyCampaignCommand, exportCampaignSave } =
      await server.ssrLoadModule("/src/engine/campaignLog.ts");
    const { chooseNextCommand } = await server.ssrLoadModule("/src/ai/policy.ts");

    let walkthroughA = null;
    for (let seed = 1; seed <= 200; seed++) {
      let run = createCampaignRun(seed);
      run = confirmCampaignChoice(run, { step: "opening_cart", option: "keep_cart" }).run;
      while (run.stage === "red_gorge") {
        const b = run.redGorge;
        const p = b.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
        run = applyCampaignCommand(run, chooseNextCommand(b.state, p, b.scenario)).run;
      }
      run = confirmCampaignChoice(run, { step: "muster_escort", option: "west-guard" }).run;
      run = confirmCampaignChoice(run, { step: "crossing_flank", option: "south" }).run;
      while (run.stage === "twin_fords") {
        const b = run.twinFords;
        const p = b.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
        run = applyCampaignCommand(run, chooseNextCommand(b.state, p, b.scenario)).run;
      }
      if (run.ending?.endingId === "fort_taken_convoy_lost") {
        const json = exportCampaignSave(run);
        const file = path.join(outDir, "walkthrough-a-fort-taken-convoy-lost.json");
        await writeFile(file, json);
        walkthroughA = {
          file: output + "/walkthrough-a-fort-taken-convoy-lost.json",
          json,
          seed,
          choices: run.choices,
          redGorgeOutcome: run.redGorge.state.outcome,
          redGorgeRound: run.redGorge.state.round,
          muster: run.muster.roster,
          twinFordsOutcome: run.twinFords.state.outcome,
          twinFordsRound: run.twinFords.state.round,
          ending: run.ending,
        };
        break;
      }
    }
    if (!walkthroughA) throw new Error("Could not find fort_taken_convoy_lost walkthrough");

    let runB = createCampaignRun(1337);
    runB = confirmCampaignChoice(runB, { step: "opening_cart", option: "rescue_families" }).run;
    while (runB.stage === "red_gorge") {
      const b = runB.redGorge;
      const cmd = b.state.activeSide === "attacker"
        ? chooseNextCommand(b.state, "attacker_standard", b.scenario)
        : { type: "end_turn" };
      runB = applyCampaignCommand(runB, cmd).run;
    }
    runB = confirmCampaignChoice(runB, { step: "muster_escort", option: "east-guard" }).run;
    runB = confirmCampaignChoice(runB, { step: "crossing_flank", option: "north" }).run;
    while (runB.stage === "twin_fords") {
      const b = runB.twinFords;
      const cmd = b.state.activeSide === "defender"
        ? chooseNextCommand(b.state, "defender_standard", b.scenario)
        : { type: "end_turn" };
      runB = applyCampaignCommand(runB, cmd).run;
    }
    const jsonB = exportCampaignSave(runB);
    await writeFile(path.join(outDir, "walkthrough-b-fort-lost-convoy-saved.json"), jsonB);
    const walkthroughB = {
      file: output + "/walkthrough-b-fort-lost-convoy-saved.json",
      json: jsonB,
      seed: 1337,
      choices: runB.choices,
      redGorgeOutcome: runB.redGorge.state.outcome,
      redGorgeRound: runB.redGorge.state.round,
      muster: runB.muster.roster,
      twinFordsOutcome: runB.twinFords.state.outcome,
      twinFordsRound: runB.twinFords.state.round,
      ending: runB.ending,
    };

    return { walkthroughA, walkthroughB };
  } finally {
    await server.close();
  }
}

const { walkthroughA, walkthroughB } = await generateVerifiedWalkthroughs();

const browser = await chromium.launch();
const errors = [];
const summary = {
  htmlPath,
  fileUrl,
  htmlBytes: (await readFile(htmlPath)).byteLength,
  offlineBlockedRequests: 0,
  checks: {},
  walkthroughs: [],
  screenshots: [],
};

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    acceptDownloads: true,
  });
  const page = await context.newPage();
  await page.route(/^https?:/, (route) => {
    summary.offlineBlockedRequests++;
    return route.abort();
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });

  // 1. Open offline HTML -> Main Menu -> Campaign tab screenshot
  await page.goto(fileUrl);
  await page.getByRole("dialog", { name: "The Red Gorge Redoubt" }).waitFor();
  await page.getByRole("button", { name: /Campaign/ }).click();
  await page.getByRole("dialog", { name: "Gorge to Gate" }).waitFor();
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(outDir, "01-campaign-menu.png") });
  summary.screenshots.push(output + "/01-campaign-menu.png");

  // 2. Start Campaign -> Decision 1 screenshot -> confirm -> Save/Export/Reload/Resume/Import
  await page.getByRole("button", { name: "Start campaign" }).click();
  await page.getByTestId("opening-decision-dialog").waitFor();
  await page.getByTestId("choice-rescue-families").click();
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(outDir, "02-decision-opening.png") });
  summary.screenshots.push(output + "/02-decision-opening.png");

  const menuSeed = await page.getByTestId("game-shell").getAttribute("data-seed");
  await page.getByTestId("confirm-opening-btn").click();
  await page.locator('[data-testid="game-shell"][data-campaign-stage="red_gorge"]').waitFor();
  const skipBtn = page.getByRole("button", { name: "Skip animation" });
  if (await skipBtn.isVisible()) await skipBtn.click();

  await page.getByTestId("campaign-controls").getByRole("button", { name: "Save", exact: true }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export campaign JSON" }).click(),
  ]);
  const exportedJson = await readFile(await download.path(), "utf8");
  summary.checks.offlineExportFilename = download.suggestedFilename();

  await page.reload();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: /Campaign/ }).click();
  await page.getByTestId("saved-campaign-summary").waitFor();
  await page.getByRole("button", { name: "Resume campaign" }).click();
  await page.locator('[data-testid="game-shell"][data-campaign-stage="red_gorge"]').waitFor();
  const afterReloadInspect = await page.evaluate(() => window.__RWE_INSPECT__);
  if (afterReloadInspect.campaign.choices.length !== 1 || afterReloadInspect.seed !== Number(menuSeed)) {
    throw new Error("Decision 1 did not survive reload exactly once");
  }
  summary.checks.decision1SurvivesReloadOnce = true;

  await page.getByLabel("Import campaign file", { exact: true }).setInputFiles({
    name: download.suggestedFilename(),
    mimeType: "application/json",
    buffer: Buffer.from(exportedJson),
  });
  if ((await page.getByRole("status").textContent()) !== "Campaign restored.") {
    throw new Error("Offline import did not report Campaign restored.");
  }
  summary.checks.offlineImportRoundTrip = true;

  // 3. Play Walkthrough B live over file:// on seed 1337
  await page.goto(`${fileUrl}?campaign=1&seed=1337`);
  // The seeded link must preserve the previous run until New campaign is explicit.
  await page.getByRole("button", { name: "Main menu" }).click();
  await page.getByRole("button", { name: "New campaign · Seed 1337" }).click();
  await page.getByTestId("choice-rescue-families").click();
  await page.getByTestId("confirm-opening-btn").click();
  await page.reload();
  await page.locator('[data-campaign-stage="red_gorge"]').waitFor();
  const first = await page.evaluate(() => window.__RWE_INSPECT__);
  if (first.seed !== 1337 || first.campaign.choices.length !== 1 || !first.commandCount) {
    throw new Error("Seeded reload lost the opening decision or AI orders");
  }
  if (await skipBtn.isVisible()) await skipBtn.click();
  while ((await page.getByTestId("game-shell").getAttribute("data-campaign-stage")) === "red_gorge") {
    if (await skipBtn.isVisible()) await skipBtn.click();
    await page.getByTestId("end-turn-btn").click();
  }
  if (await skipBtn.isVisible()) await skipBtn.click();

  await page.getByTestId("muster-report").waitFor();
  await page.getByTestId("escort-east-guard").click();
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(outDir, "03-decision-muster.png") });
  summary.screenshots.push(output + "/03-decision-muster.png");

  await page.getByTestId("confirm-escort-btn").click();
  await page.getByTestId("deployment-dialog").waitFor();
  await page.getByTestId("flank-north").click();
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(outDir, "04-decision-deployment.png") });
  summary.screenshots.push(output + "/04-decision-deployment.png");

  await page.reload();
  await page.getByTestId("deployment-dialog").waitFor();
  if ((await page.evaluate(() => window.__RWE_INSPECT__.campaign.choices.length)) !== 2) {
    throw new Error("Decision 2 did not survive reload exactly once");
  }
  summary.checks.decision2SurvivesReloadOnce = true;

  await page.getByTestId("flank-north").click();
  await page.getByTestId("confirm-deployment-btn").click();
  await page.locator('[data-testid="game-shell"][data-campaign-stage="twin_fords"]').waitFor();
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(outDir, "05-twin-fords-board.png") });
  summary.screenshots.push(output + "/05-twin-fords-board.png");

  await page.reload();
  await page.locator('[data-testid="game-shell"][data-campaign-stage="twin_fords"]').waitFor();
  if ((await page.evaluate(() => window.__RWE_INSPECT__.campaign.choices.length)) !== 3) {
    throw new Error("Decision 3 did not survive reload exactly once");
  }
  summary.checks.decision3SurvivesReloadOnce = true;

  while ((await page.getByTestId("game-shell").getAttribute("data-campaign-stage")) === "twin_fords") {
    if (await skipBtn.isVisible()) await skipBtn.click();
    await page.getByTestId("end-turn-btn").click();
  }
  if (await skipBtn.isVisible()) await skipBtn.click();
  await page.getByTestId("campaign-result").waitFor();
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(outDir, "07-ending-fort-lost-convoy-saved.png") });
  summary.screenshots.push(output + "/07-ending-fort-lost-convoy-saved.png");

  const wbLive = await page.evaluate(() => window.__RWE_INSPECT__);
  if (wbLive.campaign.ending.endingId !== "fort_lost_convoy_saved") {
    throw new Error(`Expected fort_lost_convoy_saved, got ${wbLive.campaign.ending.endingId}`);
  }
  summary.walkthroughs.push({ ...walkthroughB, json: undefined });

  // 4. Import and verify Walkthrough A (Fort Taken, Convoy Lost) over file://
  await page.getByTestId("campaign-result").getByRole("button", { name: "View board" }).click();
  await page.getByLabel("Import campaign file", { exact: true }).setInputFiles({
    name: "walkthrough-a-fort-taken-convoy-lost.json",
    mimeType: "application/json",
    buffer: Buffer.from(walkthroughA.json),
  });
  await page.getByTestId("campaign-result").waitFor();
  await page.waitForTimeout(100);
  await page.screenshot({ path: path.join(outDir, "06-ending-fort-taken-convoy-lost.png") });
  summary.screenshots.push(output + "/06-ending-fort-taken-convoy-lost.png");

  const waLive = await page.evaluate(() => window.__RWE_INSPECT__);
  if (waLive.campaign.ending.endingId !== "fort_taken_convoy_lost") {
    throw new Error(`Expected fort_taken_convoy_lost, got ${waLive.campaign.ending.endingId}`);
  }
  summary.walkthroughs.push({ ...walkthroughA, json: undefined });

  // 5. Mobile 390x844 offline screenshots & overflow check
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const mPage = await mobileContext.newPage();
  await mPage.route(/^https?:/, (route) => route.abort());
  mPage.on("pageerror", (error) => errors.push(`mobile pageerror: ${error.message}`));
  mPage.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`mobile console.error: ${msg.text()}`);
  });
  await mPage.goto(`${fileUrl}?campaign=1&seed=1337`);
  await mPage.getByTestId("opening-decision-dialog").waitFor();
  await mPage.getByTestId("choice-keep-cart").click();
  await mPage.getByTestId("confirm-opening-btn").click();
  const mSkip = mPage.getByRole("button", { name: "Skip animation" });
  while ((await mPage.getByTestId("game-shell").getAttribute("data-campaign-stage")) === "red_gorge") {
    if (await mSkip.isVisible()) await mSkip.click();
    await mPage.getByTestId("end-turn-btn").click();
  }
  if (await mSkip.isVisible()) await mSkip.click();
  await mPage.getByTestId("muster-report").waitFor();
  await mPage.getByTestId("confirm-escort-btn").click();
  await mPage.getByTestId("deployment-dialog").waitFor();
  await mPage.getByTestId("flank-south").click();
  await mPage.waitForTimeout(100);
  await mPage.screenshot({ path: path.join(outDir, "08-mobile-deployment.png") });
  summary.screenshots.push(output + "/08-mobile-deployment.png");

  await mPage.getByTestId("confirm-deployment-btn").click();
  await mPage.locator('[data-testid="game-shell"][data-campaign-stage="twin_fords"]').waitFor();
  await mPage.waitForTimeout(100);
  const mobileWidth = await mPage.evaluate(() => document.documentElement.scrollWidth);
  if (mobileWidth !== 390) {
    throw new Error(`Expected 390px mobile width, got ${mobileWidth}px`);
  }
  await mPage.screenshot({ path: path.join(outDir, "09-mobile-twin-fords.png") });
  summary.screenshots.push(output + "/09-mobile-twin-fords.png");
  summary.checks.mobileOverflowWidth = mobileWidth;

  await mobileContext.close();
  await context.close();
} finally {
  await browser.close();
}

if (errors.length) {
  throw new Error("Browser errors during offline check:\n" + errors.join("\n"));
}
await writeFile(path.join(outDir, "offline-verification.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
