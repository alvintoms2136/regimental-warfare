import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
  exportCampaignSave,
  importCampaignSave,
} from "../../src/engine/campaignLog";
import type { CampaignRun } from "../../src/engine/campaignLog";
import { exportSave, importSave } from "../../src/engine/replay";
import { redGorgeResonance } from "../../src/engine/resonance";
import { redGorge, scenarios, twinFords } from "../../src/engine/scenario";
import {
  activeCampaignBattle,
  advanceCampaignAiTurn,
  confirmCampaignDecision,
  isCampaignComputerTurn,
  playCampaignOrder,
  startCampaignSession,
} from "../../src/ui/campaignSession";
import {
  CAMPAIGN_STORAGE_KEY,
  importCampaignIntoStorage,
  loadCampaignCheckpoint,
  saveCampaignCheckpoint,
} from "../../src/ui/campaignStorage";
import type { StorageLike } from "../../src/ui/campaignStorage";

class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();
  failWrites = false;
  failReads = false;

  getItem(key: string): string | null {
    if (this.failReads) throw new Error("Storage read blocked");
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error("QuotaExceededError");
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }
}

function beginBattleOne(seed: number, cart: "rescue_families" | "keep_cart" = "rescue_families"): CampaignRun {
  const created = createCampaignRun(seed);
  const confirmed = confirmCampaignChoice(created, { step: "opening_cart", option: cart });
  if (!confirmed.ok) throw new Error(confirmed.error);
  return confirmed.run;
}

function advanceThroughMusterAndDeploy(
  afterRg: CampaignRun,
  escort: "west-guard" | "east-guard" = "west-guard",
  flank: "north" | "south" = "north",
): CampaignRun {
  const afterEscort = confirmCampaignChoice(afterRg, { step: "muster_escort", option: escort });
  if (!afterEscort.ok) throw new Error(afterEscort.error);
  const afterFlank = confirmCampaignChoice(afterEscort.run, { step: "crossing_flank", option: flank });
  if (!afterFlank.ok) throw new Error(afterFlank.error);
  return afterFlank.run;
}

function playBattleWithAi(run: CampaignRun, maxCommands = 160): CampaignRun {
  let current = run;
  const startStage = run.stage;
  for (let count = 0; count < maxCommands && current.stage === startStage; count++) {
    const battle = activeCampaignBattle(current);
    if (!battle) break;
    const policy = battle.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
    const command = chooseNextCommand(battle.state, policy, battle.scenario);
    if (!command) throw new Error("Missing AI command");
    const next = applyCampaignCommand(current, command);
    if (!next.ok) throw new Error(next.error);
    current = next.run;
  }
  if (current.stage === startStage) throw new Error(`Battle did not conclude at seed ${run.seed}`);
  return current;
}

function findSeedMatching(
  predicate: (run: CampaignRun) => boolean,
  maxSeed = 300,
): CampaignRun {
  for (let seed = 1; seed <= maxSeed; seed++) {
    const afterRg = playBattleWithAi(beginBattleOne(seed));
    if (predicate(afterRg)) return afterRg;
  }
  throw new Error("Could not find matching campaign seed");
}

function assertRoundTrip(run: CampaignRun) {
  const json = exportCampaignSave(run);
  const restored = importCampaignSave(json);
  if (!restored.ok) throw new Error(`Expected valid round-trip: ${restored.error}`);
  expect(restored.run).toEqual(run);
  return { json, restored: restored.run };
}

describe("CARD-21/24 campaign replay, checkpoints and save isolation", () => {
  test("campaign log stays pure under src/engine/ with no browser, React or AI imports", () => {
    const source = readFileSync("src/engine/campaignLog.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
  });

  test("round-trips fresh, wounded and routed Red Gorge runs across opening, muster, deployment and Twin Fords boundaries", () => {
    // 1. Fresh run: all 3 defenders survive at full 10/10/10
    let freshSeed = beginBattleOne(1337, "keep_cart");
    assertRoundTrip(createCampaignRun(1337));
    assertRoundTrip(freshSeed);
    while (freshSeed.stage === "red_gorge") {
      const next = applyCampaignCommand(freshSeed, { type: "end_turn" });
      if (!next.ok) throw new Error(next.error);
      freshSeed = next.run;
    }

    expect(freshSeed.stage).toBe("muster");
    expect(freshSeed.muster!.roster.every((r) => r.strength === 10 && r.recovered === 0)).toBe(true);
    assertRoundTrip(freshSeed);

    const freshTfOpen = advanceThroughMusterAndDeploy(freshSeed, "west-guard", "north");
    expect(freshTfOpen.stage).toBe("twin_fords");
    expect(freshTfOpen.twinFords!.state.rngState).toBe(freshSeed.seed);
    expect(freshTfOpen.twinFords!.state.commandCount).toBe(0);
    expect(freshTfOpen.deployment!.cartFate).toBe("provisions_preserved");
    assertRoundTrip(freshTfOpen);

    const freshComplete = playBattleWithAi(freshTfOpen);
    expect(freshComplete.stage).toBe("complete");
    assertRoundTrip(freshComplete);

    // 2. Wounded run: at least one survivor and at least one replacement
    const woundedAfterRg = findSeedMatching((run) => {
      const roster = run.muster?.roster ?? [];
      const hasReplacement = roster.some((r) => r.status === "replacement");
      const hasSurvivor = roster.some((r) => r.status === "survivor");
      const differsFromFresh = roster.some((r) => r.strength < 10);
      return hasReplacement && hasSurvivor && differsFromFresh;
    });
    expect(woundedAfterRg.stage).toBe("muster");
    assertRoundTrip(woundedAfterRg);

    const woundedTfStart = advanceThroughMusterAndDeploy(woundedAfterRg, "east-guard", "south");
    expect(woundedTfStart.twinFords!.scenario.startingUnits).not.toEqual(twinFords.startingUnits);
    assertRoundTrip(woundedTfStart);

    // Play several Twin Fords orders, round-trip mid-battle, then play to completion and round-trip
    let woundedMid = woundedTfStart;
    for (let i = 0; i < 6 && woundedMid.stage === "twin_fords"; i++) {
      const battle = woundedMid.twinFords!;
      const policy = battle.state.activeSide === "defender" ? "defender_standard" : "attacker_standard";
      const order = chooseNextCommand(battle.state, policy, battle.scenario)!;
      const next = applyCampaignCommand(woundedMid, order);
      if (!next.ok) throw new Error(next.error);
      woundedMid = next.run;
    }
    expect(woundedMid.stage).toBe("twin_fords");
    const midRoundTrip = assertRoundTrip(woundedMid);
    expect(midRoundTrip.restored.muster).toEqual(woundedMid.muster);
    expect(midRoundTrip.restored.twinFords!.state.rngState).toBe(woundedMid.twinFords!.state.rngState);

    const woundedDone = playBattleWithAi(woundedMid);
    expect(woundedDone.stage).toBe("complete");
    assertRoundTrip(woundedDone);
    expect(applyCampaignCommand(woundedDone, { type: "end_turn" }).ok).toBe(false);
    expect(confirmCampaignChoice(woundedDone, { step: "crossing_flank", option: "north" }).ok).toBe(false);

    // 3. Routed run: Red Gorge ends in defenders_routed (all 3 blue defenders destroyed)
    const routedAfterRg = findSeedMatching((run) => run.redGorge.state.outcome?.reason === "defenders_routed");
    expect(routedAfterRg.redGorge.state.outcome).toEqual({ winner: "attacker", reason: "defenders_routed" });
    expect(routedAfterRg.muster!.roster.filter((r) => r.status === "replacement")).toHaveLength(3);
    assertRoundTrip(routedAfterRg);

    const routedTf = advanceThroughMusterAndDeploy(routedAfterRg, "west-guard", "north");
    expect(routedTf.twinFords!.state.units.filter((u) => u.side === "attacker").map((u) => [u.id, u.strength]))
      .toEqual([["N1", 8], ["C1", 10], ["S1", 8], ["FC", 10], ["WB", 9]]);
    assertRoundTrip(routedTf);

    const routedDone = playBattleWithAi(routedTf);
    expect(routedDone.stage).toBe("complete");
    assertRoundTrip(routedDone);
  });

  test("reproduces both Twin Fords victory and defeat endings on reload", () => {
    let sawWin = false;
    let sawLoss = false;
    for (let seed = 1; seed <= 40 && (!sawWin || !sawLoss); seed++) {
      const afterRg = playBattleWithAi(beginBattleOne(seed));
      const tfOpen = advanceThroughMusterAndDeploy(afterRg, "west-guard", "north");
      const finished = playBattleWithAi(tfOpen);
      const winner = finished.twinFords!.state.outcome!.winner;
      if (winner === "attacker" && !sawWin) {
        assertRoundTrip(finished);
        sawWin = true;
      }
      if (winner === "defender" && !sawLoss) {
        assertRoundTrip(finished);
        sawLoss = true;
      }
    }
    expect(sawWin).toBe(true);
    expect(sawLoss).toBe(true);
  });

  test("checkpoints every accepted order and decision and recovers from mid-AI-turn and playback interruption", () => {
    const storage = new MemoryStorage();
    const checkpoints: Array<{ stage: string; rgCount: number; tfCount: number; choices: number }> = [];
    const recordCheckpoint = (run: CampaignRun) => {
      checkpoints.push({
        stage: run.stage,
        rgCount: run.redGorge.commands.length,
        tfCount: run.twinFords?.commands.length ?? 0,
        choices: run.choices.length,
      });
    };

    // Baseline uninterrupted Red Gorge Turn 1 AI after opening choice
    const openBaseline = startCampaignSession(1337);
    if (!openBaseline.ok) throw new Error(openBaseline.error);
    expect(openBaseline.run.stage).toBe("opening");
    const uninterrupted = confirmCampaignDecision(openBaseline.run, { step: "opening_cart", option: "keep_cart" });
    if (!uninterrupted.ok) throw new Error(uninterrupted.error);
    expect(isCampaignComputerTurn(uninterrupted.run)).toBe(false);
    expect(uninterrupted.run.redGorge.state.activeSide).toBe("defender");
    const fullTurnOrders = uninterrupted.run.redGorge.commands.length;
    expect(fullTurnOrders).toBeGreaterThan(2);

    // Interrupted after 2 AI orders on Red Gorge Turn 1
    const started = startCampaignSession(1337, { storage, onCheckpoint: recordCheckpoint });
    if (!started.ok) throw new Error(started.error);
    const partial = confirmCampaignDecision(
      started.run,
      { step: "opening_cart", option: "keep_cart" },
      { storage, maxAiOrders: 2, onCheckpoint: recordCheckpoint },
    );
    if (!partial.ok) throw new Error(partial.error);
    expect(partial.run.redGorge.commands).toHaveLength(2);
    expect(isCampaignComputerTurn(partial.run)).toBe(true);
    // Initial + opening_cart + 2 AI orders
    expect(checkpoints).toHaveLength(4);
    expect(playCampaignOrder(partial.run, { type: "end_turn" }).ok).toBe(false);

    // Reload from browser checkpoint and resume AI turn
    const loadedPartial = loadCampaignCheckpoint(storage);
    if (!loadedPartial.ok) throw new Error(loadedPartial.error);
    expect(loadedPartial.run).toEqual(partial.run);

    const resumed = advanceCampaignAiTurn(loadedPartial.run, { storage, onCheckpoint: recordCheckpoint });
    if (!resumed.ok) throw new Error(resumed.error);
    expect(resumed.run).toEqual(uninterrupted.run);
    expect(checkpoints.at(-1)?.rgCount).toBe(fullTurnOrders);

    // Reload during visual playback after a committed human + AI turn
    const afterPlayerTurn = playCampaignOrder(resumed.run, { type: "end_turn" }, { storage, onCheckpoint: recordCheckpoint });
    if (!afterPlayerTurn.ok) throw new Error(afterPlayerTurn.error);
    const reloadedMidPlayback = loadCampaignCheckpoint(storage);
    if (!reloadedMidPlayback.ok) throw new Error(reloadedMidPlayback.error);
    expect(reloadedMidPlayback.run).toEqual(afterPlayerTurn.run);

    // Advance to muster, reload, confirm escort, reload at deployment, confirm flank
    let current = afterPlayerTurn.run;
    while (current.stage === "red_gorge") {
      const next = playCampaignOrder(current, { type: "end_turn" }, { storage, onCheckpoint: recordCheckpoint });
      if (!next.ok) throw new Error(next.error);
      current = next.run;
    }
    expect(current.stage).toBe("muster");
    const loadedMuster = loadCampaignCheckpoint(storage);
    if (!loadedMuster.ok) throw new Error(loadedMuster.error);
    expect(loadedMuster.run.stage).toBe("muster");

    const afterEscort = confirmCampaignDecision(
      loadedMuster.run,
      { step: "muster_escort", option: "east-guard" },
      { storage, onCheckpoint: recordCheckpoint },
    );
    if (!afterEscort.ok) throw new Error(afterEscort.error);
    expect(afterEscort.run.stage).toBe("deployment");

    const loadedDeployment = loadCampaignCheckpoint(storage);
    if (!loadedDeployment.ok) throw new Error(loadedDeployment.error);
    expect(loadedDeployment.run).toEqual(afterEscort.run);

    const startedTf = confirmCampaignDecision(
      loadedDeployment.run,
      { step: "crossing_flank", option: "south" },
      { storage, onCheckpoint: recordCheckpoint },
    );
    if (!startedTf.ok) throw new Error(startedTf.error);
    expect(startedTf.run.stage).toBe("twin_fords");
    expect(startedTf.run.choices).toHaveLength(3);

    // Interrupt Twin Fords Defender AI turn after 1 order and resume identically
    const fullTfTurn = playCampaignOrder(startedTf.run, { type: "end_turn" });
    if (!fullTfTurn.ok) throw new Error(fullTfTurn.error);

    const partialTf = playCampaignOrder(startedTf.run, { type: "end_turn" }, {
      storage,
      maxAiOrders: 1,
      onCheckpoint: recordCheckpoint,
    });
    if (!partialTf.ok) throw new Error(partialTf.error);
    expect(isCampaignComputerTurn(partialTf.run)).toBe(true);

    const loadedPartialTf = loadCampaignCheckpoint(storage);
    if (!loadedPartialTf.ok) throw new Error(loadedPartialTf.error);
    const resumedTf = advanceCampaignAiTurn(loadedPartialTf.run, { storage, onCheckpoint: recordCheckpoint });
    if (!resumedTf.ok) throw new Error(resumedTf.error);
    expect(resumedTf.run).toEqual(fullTfTurn.run);
  });

  test("rejects corrupt, incompatible and cross-mode imports while preserving good campaign and skirmish saves", () => {
    const storage = new MemoryStorage();
    const standaloneRgKey = "regimental-warfare/red-gorge.v1/save";
    const standaloneTfKey = "regimental-warfare/twin-fords.v1/save";
    const standaloneRgSave = exportSave(redGorge, 1337, "solo_defender", []);
    const standaloneTfSave = exportSave(twinFords, 1337, "solo_attacker", []);
    const standaloneResonanceSave = exportSave(redGorgeResonance, 1337, "solo_defender", []);
    storage.setItem(standaloneRgKey, standaloneRgSave);
    storage.setItem(standaloneTfKey, standaloneTfSave);

    const started = startCampaignSession(42, { storage });
    if (!started.ok) throw new Error(started.error);
    const goodSession = confirmCampaignDecision(started.run, { step: "opening_cart", option: "keep_cart" }, { storage });
    if (!goodSession.ok) throw new Error(goodSession.error);
    const goodRaw = storage.getItem(CAMPAIGN_STORAGE_KEY);
    expect(goodRaw).not.toBeNull();
    expect(CAMPAIGN_STORAGE_KEY).not.toBe(standaloneRgKey);
    expect(CAMPAIGN_STORAGE_KEY).not.toBe(standaloneTfKey);

    const crossIntoSkirmish = importSave([...scenarios, redGorgeResonance], goodRaw!);
    expect(crossIntoSkirmish.ok).toBe(false);
    if (!crossIntoSkirmish.ok) {
      expect(crossIntoSkirmish.error).toContain("Campaign saves cannot be imported");
    }

    const baseSave = JSON.parse(goodRaw!);
    const afterRg = playBattleWithAi(beginBattleOne(42, "keep_cart"));
    const musterSave = JSON.parse(exportCampaignSave(afterRg));

    const invalidPayloads: string[] = [
      "{not-json",
      "[]",
      "null",
      standaloneRgSave,
      standaloneTfSave,
      standaloneResonanceSave,
      JSON.stringify({ ...baseSave, fileType: "other-format" }),
      JSON.stringify({ ...baseSave, formatVersion: "2.0.0" }),
      JSON.stringify({ ...baseSave, schemaVersion: "2.0.0" }),
      JSON.stringify({ ...baseSave, campaignId: "unknown-campaign" }),
      JSON.stringify({ ...baseSave, campaignVersion: "9.0.0" }),
      JSON.stringify({ ...baseSave, contentVersion: "1.0.0" }),
      JSON.stringify({ ...baseSave, encounterId: "unknown" }),
      JSON.stringify({ ...baseSave, encounterVersion: "9.0.0" }),
      JSON.stringify({ ...baseSave, rulesVersion: "9.0.0" }),
      JSON.stringify({ ...baseSave, variantId: "resonance-starter", variantVersion: "1.0.0" }),
      JSON.stringify({ ...baseSave, seed: -1 }),
      JSON.stringify({ ...baseSave, choices: [] }), // Red Gorge commands without opening_cart
      JSON.stringify({
        ...baseSave,
        battles: { ...baseSave.battles, twinFords: { ...baseSave.battles.twinFords, seed: 999 } },
      }),
      JSON.stringify({
        ...baseSave,
        choices: [...baseSave.choices, { step: "muster_escort", option: "west-guard" }],
      }),
      JSON.stringify({
        ...baseSave,
        choices: [{ step: "unknown", option: "x" }],
      }),
      JSON.stringify({
        ...musterSave,
        choices: [
          ...musterSave.choices,
          { step: "crossing_flank", option: "north" }, // out of order without muster_escort
        ],
      }),
      JSON.stringify({
        ...musterSave,
        choices: [
          ...musterSave.choices,
          { step: "muster_escort", option: "west-guard" },
          { step: "muster_escort", option: "east-guard" },
        ],
      }),
      JSON.stringify({
        ...musterSave,
        battles: { ...musterSave.battles, twinFords: { ...musterSave.battles.twinFords, commands: [{ type: "end_turn" }] } },
      }),
      JSON.stringify({
        ...musterSave,
        battles: {
          ...musterSave.battles,
          redGorge: {
            ...musterSave.battles.redGorge,
            commands: [...musterSave.battles.redGorge.commands, { type: "end_turn" }],
          },
        },
      }),
    ];

    for (const payload of invalidPayloads) {
      const result = importCampaignIntoStorage(payload, storage);
      expect(result.ok).toBe(false);
    }

    expect(storage.getItem(CAMPAIGN_STORAGE_KEY)).toBe(goodRaw);
    expect(storage.getItem(standaloneRgKey)).toBe(standaloneRgSave);
    expect(storage.getItem(standaloneTfKey)).toBe(standaloneTfSave);
    const reloaded = loadCampaignCheckpoint(storage);
    expect(reloaded.ok).toBe(true);
    if (reloaded.ok) expect(reloaded.run).toEqual(goodSession.run);
  });

  test("offers validated JSON file export when browser storage fails", () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;

    const started = startCampaignSession(77, { storage });
    if (!started.ok) throw new Error(started.error);
    const confirmed = confirmCampaignDecision(
      started.run,
      { step: "opening_cart", option: "rescue_families" },
      { storage },
    );
    if (!confirmed.ok) throw new Error(confirmed.error);
    expect(confirmed.checkpoint).not.toBeNull();
    expect(confirmed.checkpoint?.ok).toBe(false);
    if (confirmed.checkpoint && !confirmed.checkpoint.ok) {
      expect(confirmed.checkpoint.error).toContain("Export");
      expect(confirmed.checkpoint.fallbackExport).toBeDefined();
      const reimported = importCampaignSave(confirmed.checkpoint.fallbackExport!.json);
      expect(reimported.ok).toBe(true);
      if (reimported.ok) expect(reimported.run).toEqual(confirmed.run);
    }

    const raw = exportCampaignSave(confirmed.run);
    const imported = importCampaignIntoStorage(raw, storage);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.persisted).toBe(false);
      expect(imported.storageError).toContain("Export");
      expect(imported.fallbackExport?.json).toBe(raw);
      expect(imported.run).toEqual(confirmed.run);
    }

    const direct = saveCampaignCheckpoint(confirmed.run, null);
    expect(direct.ok).toBe(false);
    if (!direct.ok) {
      expect(direct.fallbackExport?.json).toBe(raw);
    }
  });
});
