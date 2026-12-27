import { chooseNextCommand } from "../../src/ai/policy";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
  exportCampaignSave,
} from "../../src/engine/campaignLog";
import type { CampaignRun } from "../../src/engine/campaignLog";
import {
  applyExpeditionCommand,
  campaignRoutes,
  confirmChapter3Route,
  confirmChapter3Timing,
  exportExpeditionSave,
  startExpeditionChapter3,
} from "../../src/engine/campaignRoutes";
import { CAMPAIGN_STORAGE_KEY } from "../../src/ui/campaignStorage";
import { EXPEDITION_STORAGE_KEY } from "../../src/ui/expeditionStorage";
import { expect, test } from "./browser";

function buildCompletedRescueCampaign(): {
  readonly baseCampaignJson: string;
  readonly completedExpeditionJson: string;
  readonly seed: number;
} {
  for (let seed = 1; seed <= 80; seed++) {
    let run: CampaignRun = createCampaignRun(seed);
    const opened = confirmCampaignChoice(run, { step: "opening_cart", option: "rescue_families" });
    if (!opened.ok) throw new Error(opened.error);
    run = opened.run;
    while (run.stage === "red_gorge") {
      const b = run.redGorge;
      const cmd = chooseNextCommand(
        b.state,
        b.state.activeSide === "defender" ? "defender_standard" : "attacker_standard",
        b.scenario,
      )!;
      const next = applyCampaignCommand(run, cmd);
      if (!next.ok) throw new Error(next.error);
      run = next.run;
    }
    const esc = confirmCampaignChoice(run, { step: "muster_escort", option: "west-guard" });
    if (!esc.ok) throw new Error(esc.error);
    const dep = confirmCampaignChoice(esc.run, { step: "crossing_flank", option: "north" });
    if (!dep.ok) throw new Error(dep.error);
    run = dep.run;
    while (run.stage === "twin_fords") {
      const b = run.twinFords!;
      const cmd = chooseNextCommand(
        b.state,
        b.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
        b.scenario,
      )!;
      const next = applyCampaignCommand(run, cmd);
      if (!next.ok) throw new Error(next.error);
      run = next.run;
    }
    if (run.stage !== "complete" || run.ending?.endingId !== "fort_taken_convoy_saved") continue;

    // Also build a complete Chapter 3 victory save on the same seed (timber_hollow + march_early + Gorge Pioneers)
    const expStart = startExpeditionChapter3(run, campaignRoutes);
    if (!expStart.ok) continue;
    const routed = confirmChapter3Route(expStart.expedition, "timber_hollow", campaignRoutes);
    if (!routed.ok) continue;
    const timed = confirmChapter3Timing(routed.expedition, "march_early", campaignRoutes, "timber_causeway");
    if (!timed.ok) continue;
    let exp = timed.expedition;
    while (exp.stage === "stone_gate") {
      const b = exp.stoneGate!;
      const cmd = chooseNextCommand(
        b.state,
        b.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
        b.scenario,
      )!;
      const next = applyExpeditionCommand(exp, cmd);
      if (!next.ok) throw new Error(next.error);
      exp = next.expedition;
    }
    if (exp.stoneGateOutcome?.winner !== "attacker") continue;

    return {
      seed,
      baseCampaignJson: exportCampaignSave(run),
      completedExpeditionJson: exportExpeditionSave(exp),
    };
  }
  throw new Error("Could not locate a completed rescue campaign with a Stone Gate victory");
}

test("CARD-38 Chapter 3 illustrated transition, route/camp reload persistence, mid-battle resume, and final arc ending on desktop", async ({ page }) => {
  const fixture = buildCompletedRescueCampaign();

  await page.addInitScript(
    ({ key, expKey, json }) => {
      if (!localStorage.getItem(key) && !localStorage.getItem(expKey)) {
        localStorage.setItem(key, json);
      }
    },
    { key: CAMPAIGN_STORAGE_KEY, expKey: EXPEDITION_STORAGE_KEY, json: fixture.baseCampaignJson },
  );

  await page.goto("/?campaign=1");
  await expect(page.getByTestId("campaign-result")).toBeVisible();
  await expect(page.getByTestId("continue-chapter3-btn")).toBeVisible();

  // Transition cleanly into Chapter 3 Route dialog
  await page.getByTestId("continue-chapter3-btn").click();
  await expect(page.getByTestId("expedition-route-dialog")).toBeVisible();
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-landscape", "stone-gate");

  // Reload on route_select -> must restore Chapter 3 Route dialog intact!
  await page.reload();
  await expect(page.getByTestId("expedition-route-dialog")).toBeVisible();

  // Select Timber Hollow Road and confirm
  await page.getByTestId("route-timber_hollow").click();
  await expect(page.getByTestId("route-preview-box")).toContainText("Timber Hollow Road");
  await page.getByTestId("confirm-route-btn").click();

  // Camp dialog opens; reload on camp_timing -> must restore camp_timing intact!
  await expect(page.getByTestId("expedition-camp-dialog")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("expedition-camp-dialog")).toBeVisible();

  // Gorge Pioneers MUST be available because families escaped with the convoy!
  const pioneersBox = page.getByTestId("pioneers-checkbox");
  await expect(pioneersBox).toBeVisible();
  await expect(pioneersBox).toBeChecked();

  // Choose Force-March Before Dawn and launch The Stone Gate
  await page.getByTestId("timing-march-early").click();
  await expect(page.getByTestId("camp-preview-box")).toContainText("8-round window");
  await page.getByTestId("confirm-camp-btn").click();

  // Verify The Stone Gate tactical board (99 hexes, J5 Gate Keep, H6 breached by Pioneers)
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-scenario", "stone-gate");
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-landscape", "stone-gate");
  await expect(page.locator("[data-hex]")).toHaveCount(99);
  await expect(page.getByTestId("tower-cp")).toContainText("20 / 20 CP");
  await expect(page.getByTestId("expedition-controls")).toContainText("Active (H6/D4/E5)");

  // Give a real player order (Wait with N1) and verify mid-battle reload restores exact state & RNG
  await page.locator('[data-unit="N1"]').first().click();
  await page.getByRole("button", { name: /^Wait$/i }).click();
  const beforeReload = await page.evaluate(() => ({
    cmd: window.__RWE_INSPECT__?.commandCount,
    rng: window.__RWE_INSPECT__?.rngState,
    round: window.__RWE_INSPECT__?.round,
    routeId: window.__RWE_INSPECT__?.expedition?.routeId,
    aid: window.__RWE_INSPECT__?.expedition?.civilianAid,
  }));
  expect(beforeReload.cmd).toBe(1);
  expect(beforeReload.routeId).toBe("timber_hollow");
  expect(beforeReload.aid).toBe("timber_causeway");

  await page.reload();
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-scenario", "stone-gate");
  const afterReload = await page.evaluate(() => ({
    cmd: window.__RWE_INSPECT__?.commandCount,
    rng: window.__RWE_INSPECT__?.rngState,
    round: window.__RWE_INSPECT__?.round,
    routeId: window.__RWE_INSPECT__?.expedition?.routeId,
    aid: window.__RWE_INSPECT__?.expedition?.civilianAid,
  }));
  expect(afterReload).toEqual(beforeReload);

  // Import the completed 3-battle expedition JSON and verify the traced CARD-37 arc ending renders cleanly
  await page.evaluate(
    ({ expKey, json }) => localStorage.setItem(expKey, json),
    { expKey: EXPEDITION_STORAGE_KEY, json: fixture.completedExpeditionJson },
  );
  await page.reload();
  await expect(page.getByTestId("expedition-result-dialog")).toBeVisible();
  const result = page.getByTestId("expedition-result-dialog");
  expect(await result.getAttribute("data-arc-ending-id")).toBeNull();
  await expect(result).toHaveAttribute("data-wave-decision", "pending");
  await expect(page.getByTestId("arc-chronicle-clauses")).not.toContainText("Withdrew safely");
  await expect(page.getByTestId("arc-chronicle-clauses")).toContainText("Timber Hollow Road");
  await expect(page.getByTestId("arc-chronicle-clauses")).toContainText("Gorge Pioneers");

  // CARD-39A: Wave 2 Stand or Withdraw panel is visible with Reserve Relief selector
  await expect(page.getByTestId("wave2-decision-panel")).toBeVisible();
  await page.getByTestId("wave-reserve-select").selectOption("highland-reserve-guard");
  await expect(page.getByTestId("wave-reserve-preview")).toContainText("Highland Reserve Guard");
  await page.getByTestId("wave-stand-btn").click();

  // Wave 2 counter-attack launches cleanly on stone-gate-counterwave (Blue flips to Defender!)
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-scenario", "stone-gate-counterwave");
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-landscape", "stone-gate-wave2");

  // Reload mid-Wave-2 and verify exact scenario, reserve relief, and RNG persist
  const waveBefore = await page.evaluate(() => ({
    scenario: window.__RWE_INSPECT__?.scenarioId,
    rng: window.__RWE_INSPECT__?.rngState,
    waveDecision: window.__RWE_INSPECT__?.expedition?.waveDecision,
    reserveRelieved: window.__RWE_INSPECT__?.expedition?.reserveRelieved,
  }));
  expect(waveBefore.scenario).toBe("stone-gate-counterwave");
  expect(waveBefore.waveDecision).toBe("stand");
  expect(waveBefore.reserveRelieved).toBe(true);
  await page.reload();
  const waveAfter = await page.evaluate(() => ({
    scenario: window.__RWE_INSPECT__?.scenarioId,
    rng: window.__RWE_INSPECT__?.rngState,
    waveDecision: window.__RWE_INSPECT__?.expedition?.waveDecision,
    reserveRelieved: window.__RWE_INSPECT__?.expedition?.reserveRelieved,
  }));
  expect(waveAfter).toEqual(waveBefore);
  await expect(page.locator(".tower-card")).toContainText("Relief Warlord");
  await page.getByRole("button", { name: "Field guide", exact: true }).click();
  await expect(page.locator("dialog.guide")).toContainText("Relief Warlord");
});

test("CARD-39A opt-in Stone Gate Resonance Magic starts with 2 Quartz per side and persists across reload", async ({ page }) => {
  const fixture = buildCompletedRescueCampaign();
  await page.addInitScript(
    ({ key, expKey, json }) => {
      if (!localStorage.getItem(key) && !localStorage.getItem(expKey)) {
        localStorage.setItem(key, json);
      }
    },
    { key: CAMPAIGN_STORAGE_KEY, expKey: EXPEDITION_STORAGE_KEY, json: fixture.baseCampaignJson },
  );

  await page.goto("/?campaign=1");
  await page.getByTestId("continue-chapter3-btn").click();
  await page.getByTestId("confirm-route-btn").click();
  await page.getByTestId("ch3-resonance-checkbox").check();
  await page.getByTestId("timing-march-early").click();
  await page.getByTestId("confirm-camp-btn").click();

  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-scenario", "stone-gate");
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-variant", "stone-gate-resonance-starter");
  await expect(page.getByTestId("quartz-attacker")).toContainText("2");
  await expect(page.getByTestId("quartz-defender")).toContainText("2");

  await page.reload();
  await expect(page.getByTestId("game-shell")).toHaveAttribute("data-variant", "stone-gate-resonance-starter");
  await expect(page.getByTestId("quartz-attacker")).toContainText("2");
});

test.describe("CARD-38 Chapter 3 mobile layout (390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("renders Route dialog, Camp dialog, Stone Gate battlefield, and Chapter 3 ending with zero horizontal overflow", async ({ page }) => {
    const fixture = buildCompletedRescueCampaign();
    await page.addInitScript(
      ({ key, expKey, json }) => {
        if (!localStorage.getItem(key) && !localStorage.getItem(expKey)) {
          localStorage.setItem(key, json);
        }
      },
      { key: CAMPAIGN_STORAGE_KEY, expKey: EXPEDITION_STORAGE_KEY, json: fixture.baseCampaignJson },
    );

    await page.goto("/?campaign=1");
    await page.getByTestId("continue-chapter3-btn").click();
    await expect(page.getByTestId("expedition-route-dialog")).toBeVisible();
    let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.getByTestId("confirm-route-btn").click();
    await expect(page.getByTestId("expedition-camp-dialog")).toBeVisible();
    overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.getByTestId("confirm-camp-btn").click();
    await expect(page.getByTestId("game-shell")).toHaveAttribute("data-scenario", "stone-gate");
    overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // Also verify final Chapter 3 ending dialog on 390x844
    await page.evaluate(
      ({ expKey, json }) => localStorage.setItem(expKey, json),
      { expKey: EXPEDITION_STORAGE_KEY, json: fixture.completedExpeditionJson },
    );
    await page.reload();
    await expect(page.getByTestId("expedition-result-dialog")).toBeVisible();
    await page.getByTestId("wave-withdraw-btn").click();
    await page.reload();
    await expect(page.getByTestId("expedition-result-dialog")).toHaveAttribute("data-arc-ending-id", "gate_secured_withdrawn_convoy_saved");
    overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
