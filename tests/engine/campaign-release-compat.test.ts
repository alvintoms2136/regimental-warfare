import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import { campaignArc, validateCampaignArc } from "../../src/engine/campaignArc";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
  exportCampaignSave,
  importCampaignSave,
} from "../../src/engine/campaignLog";
import {
  campaignRoutes,
  confirmChapter3Route,
  confirmChapter3Timing,
  exportExpeditionSave,
  importExpeditionSave,
  startExpeditionChapter3,
} from "../../src/engine/campaignRoutes";
import {
  exportWaveEncounterSave,
  importWaveEncounterSave,
  startWaveEncounter,
} from "../../src/engine/campaignWaves";
import { applyCommand } from "../../src/engine/game";
import { exportSave, importSave } from "../../src/engine/replay";
import { redGorgeResonance } from "../../src/engine/resonance";
import { stoneGateResonance } from "../../src/engine/campaignResonanceChapter";
import { createGameState, redGorge, scenarios, stoneGate, twinFords } from "../../src/engine/scenario";
import type { Command } from "../../src/engine/types";
import {
  CAMPAIGN_STORAGE_KEY,
  importCampaignIntoStorage,
  saveCampaignCheckpoint,
} from "../../src/ui/campaignStorage";
import type { StorageLike } from "../../src/ui/campaignStorage";
import {
  EXPEDITION_STORAGE_KEY,
  importExpeditionIntoStorage,
  saveExpeditionCheckpoint,
} from "../../src/ui/expeditionStorage";

function makeMemoryStorage(): StorageLike & { readonly store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };
}

function buildCompleteBaseCampaign(seed: number) {
  let run = createCampaignRun(seed);
  const o = confirmCampaignChoice(run, { step: "opening_cart", option: "rescue_families" });
  if (!o.ok) throw new Error(o.error);
  run = o.run;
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
  const e = confirmCampaignChoice(run, { step: "muster_escort", option: "west-guard" });
  if (!e.ok) throw new Error(e.error);
  const d = confirmCampaignChoice(e.run, { step: "crossing_flank", option: "north" });
  if (!d.ok) throw new Error(d.error);
  run = d.run;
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
  return run;
}

describe("CARD-40 release compatibility, pure engine isolation, migration & safe rejection matrix", () => {
  it("enforces 100% pure TypeScript isolation across EVERY file under src/engine/", () => {
    const engineDir = path.resolve("src/engine");
    const files = readdirSync(engineDir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(14);
    for (const file of files) {
      const src = readFileSync(path.join(engineDir, file), "utf8");
      expect(src, `src/engine/${file} must not import React, DOM, browser storage, UI, or AI`).not.toMatch(
        /\bfrom\s+["']react["']|\blocalStorage\b|\bwindow\b|\bdocument\b|\.\.\/ui\/|\.\.\/ai\//,
      );
    }
    expect(validateCampaignArc()).toEqual({ ok: true });
    expect(campaignArc.endings).toHaveLength(8);
  });

  it("enforces full 4x4 cross-mode rejection and safe rejection of corrupt/incompatible versions without mutating storage", () => {
    // 1. Standalone skirmish saves (Red Gorge, Twin Fords, Stone Gate, Red Gorge & Stone Gate Resonance)
    const rgSave = exportSave(redGorge, 1337, "solo_defender", [{ type: "end_turn" }]);
    const tfSave = exportSave(twinFords, 1337, "solo_attacker", [{ type: "end_turn" }]);
    const sgSave = exportSave(stoneGate, 1337, "solo_attacker", [{ type: "end_turn" }], true);
    const resSave = exportSave(redGorgeResonance, 1337, "solo_defender", [{ type: "end_turn" }]);
    const sgResSave = exportSave(stoneGateResonance, 1337, "solo_attacker", [{ type: "end_turn" }], true);
    const allSkirmish = [...scenarios, redGorgeResonance, stoneGateResonance];
    expect(importSave(allSkirmish, rgSave).ok).toBe(true);
    expect(importSave(allSkirmish, tfSave).ok).toBe(true);
    expect(importSave(allSkirmish, sgSave)).toMatchObject({ ok: true, scenario: stoneGate, save: { veteran: true } });
    expect(importSave(allSkirmish, resSave).ok).toBe(true);
    expect(importSave(allSkirmish, sgResSave)).toMatchObject({ ok: true, scenario: stoneGateResonance, save: { veteran: true } });

    // 2. Phase 1-3 Campaign save (contentVersion 2.0.0)
    const baseRun = buildCompleteBaseCampaign(1);
    const campaignSave = exportCampaignSave(baseRun);
    expect(importCampaignSave(campaignSave).ok).toBe(true);

    // 3. Phase 4-6 Expedition save (3-battle Stone Gate)
    const expStarted = startExpeditionChapter3(baseRun, campaignRoutes);
    expect(expStarted.ok).toBe(true);
    if (!expStarted.ok) return;
    const expRouted = confirmChapter3Route(expStarted.expedition, "highland_ridge", campaignRoutes);
    expect(expRouted.ok).toBe(true);
    if (!expRouted.ok) return;
    const expTimed = confirmChapter3Timing(expRouted.expedition, "march_early", campaignRoutes, "none", false);
    expect(expTimed.ok).toBe(true);
    if (!expTimed.ok) return;
    const expeditionSave = exportExpeditionSave(expTimed.expedition);
    expect(importExpeditionSave(expeditionSave).ok).toBe(true);

    // 4. Phase 5 Wave Encounter save
    let sgState = createGameState(stoneGate, 1);
    const sgCmds: Command[] = [];
    while (!sgState.outcome) {
      const cmd = chooseNextCommand(
        sgState,
        sgState.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
        stoneGate,
      )!;
      const res = applyCommand(stoneGate, sgState, cmd);
      if (!res.ok) throw new Error(res.error);
      sgCmds.push(cmd);
      sgState = res.state;
    }
    const waveStarted = startWaveEncounter(stoneGate, 1, sgCmds);
    expect(waveStarted.ok).toBe(true);
    if (!waveStarted.ok) return;
    const waveSave = exportWaveEncounterSave(waveStarted.encounter);
    expect(importWaveEncounterSave(waveSave).ok).toBe(true);

    // Full 4x4 cross-mode rejection matrix (every non-matching pair MUST fail cleanly)
    expect(importSave(allSkirmish, campaignSave).ok).toBe(false);
    expect(importSave(allSkirmish, expeditionSave).ok).toBe(false);
    expect(importSave(allSkirmish, waveSave).ok).toBe(false);

    expect(importCampaignSave(rgSave).ok).toBe(false);
    expect(importCampaignSave(sgSave).ok).toBe(false);
    expect(importCampaignSave(sgResSave).ok).toBe(false);
    expect(importCampaignSave(expeditionSave).ok).toBe(false);
    expect(importCampaignSave(waveSave).ok).toBe(false);

    expect(importExpeditionSave(rgSave).ok).toBe(false);
    expect(importExpeditionSave(sgSave).ok).toBe(false);
    expect(importExpeditionSave(sgResSave).ok).toBe(false);
    expect(importExpeditionSave(campaignSave).ok).toBe(false);
    expect(importExpeditionSave(waveSave).ok).toBe(false);

    expect(importWaveEncounterSave(rgSave).ok).toBe(false);
    expect(importWaveEncounterSave(sgSave).ok).toBe(false);
    expect(importWaveEncounterSave(sgResSave).ok).toBe(false);
    expect(importWaveEncounterSave(campaignSave).ok).toBe(false);
    expect(importWaveEncounterSave(expeditionSave).ok).toBe(false);

    // Safe rejection of unsupported legacy (contentVersion 1.0.0) & future versions (9.0.0) & corrupt JSON
    const oldPhase1Save = JSON.stringify({ ...JSON.parse(campaignSave), contentVersion: "1.0.0" });
    const futureCampaignSave = JSON.stringify({ ...JSON.parse(campaignSave), formatVersion: "9.0.0" });
    const futureExpeditionSave = JSON.stringify({ ...JSON.parse(expeditionSave), formatVersion: "9.0.0" });
    const corruptPayloads = ["", "{broken", "[]", "null", oldPhase1Save, futureCampaignSave, futureExpeditionSave];

    // Seed valid saves in storage and verify EVERY bad import preserves them byte-identically!
    const mem = makeMemoryStorage();
    expect(saveCampaignCheckpoint(baseRun, mem).ok).toBe(true);
    expect(saveExpeditionCheckpoint(expTimed.expedition, mem).ok).toBe(true);
    const goodCampaignRaw = mem.store.get(CAMPAIGN_STORAGE_KEY);
    const goodExpeditionRaw = mem.store.get(EXPEDITION_STORAGE_KEY);

    for (const bad of corruptPayloads) {
      expect(importCampaignIntoStorage(bad, mem).ok).toBe(false);
      expect(importExpeditionIntoStorage(bad, mem).ok).toBe(false);
    }
    expect(mem.store.get(CAMPAIGN_STORAGE_KEY)).toBe(goodCampaignRaw);
    expect(mem.store.get(EXPEDITION_STORAGE_KEY)).toBe(goodExpeditionRaw);
  });
});
