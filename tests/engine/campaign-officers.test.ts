import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import {
  applyCampaignCommand,
  confirmCampaignChoice,
  createCampaignRun,
  exportCampaignSave,
  importCampaignSave,
} from "../../src/engine/campaignLog";
import type { CampaignRun } from "../../src/engine/campaignLog";
import {
  campaignOfficers,
  getCampaignOfficerRoster,
  resolveCompanyOfficer,
  resolveUnitOfficer,
  validateOfficerManifest,
} from "../../src/engine/campaignOfficers";
import { applyCommand } from "../../src/engine/game";
import { createGameState, redGorge } from "../../src/engine/scenario";

function playRedGorgeToMuster(seed: number, openingCart: "rescue_families" | "keep_cart"): CampaignRun {
  const opened = confirmCampaignChoice(createCampaignRun(seed), { step: "opening_cart", option: openingCart });
  if (!opened.ok) throw new Error(opened.error);
  let run = opened.run;
  let guard = 0;
  while (run.stage === "red_gorge" && guard < 200) {
    const policy = run.redGorge.state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
    const cmd = chooseNextCommand(run.redGorge.state, policy, run.redGorge.scenario)!;
    const next = applyCampaignCommand(run, cmd);
    if (!next.ok) throw new Error(next.error);
    run = next.run;
    guard++;
  }
  expect(run.stage).toBe("muster");
  return run;
}

describe("CARD-27 campaign officer identities and non-inheritance", () => {
  it("keeps campaignOfficers pure under src/engine/ with zero React, DOM, UI or AI imports", () => {
    const source = readFileSync("src/engine/campaignOfficers.ts", "utf8");
    expect(source).not.toMatch(/react|localStorage|window|document|\.\.\/ai\/|\.\.\/ui\//);
  });

  it("validates the shipped officer manifest and rejects duplicates or inherited portraits", () => {
    expect(validateOfficerManifest()).toEqual({ ok: true });

    const inheritedPortrait = {
      ...campaignOfficers,
      replacementOfficers: campaignOfficers.replacementOfficers.map((item) =>
        item.regimentId === "west-guard-replacement" ? { ...item, portraitId: "officer-west-guard" } : item,
      ),
    };
    const portraitCheck = validateOfficerManifest(inheritedPortrait);
    expect(portraitCheck.ok).toBe(false);
    if (!portraitCheck.ok) expect(portraitCheck.error).toContain("cannot inherit fallen portrait");

    const inheritedName = {
      ...campaignOfficers,
      replacementOfficers: campaignOfficers.replacementOfficers.map((item) =>
        item.regimentId === "west-guard-replacement" ? { ...item, name: "Aldric Vance" } : item,
      ),
    };
    expect(validateOfficerManifest(inheritedName).ok).toBe(false);

    const missingOfficer = {
      ...campaignOfficers,
      startingOfficers: campaignOfficers.startingOfficers.filter((item) => item.regimentId !== "field-commander"),
    };
    expect(validateOfficerManifest(missingOfficer).ok).toBe(false);
  });

  it("assigns every starting company a unique stable officer and original portrait", () => {
    const startingIds = ["west-guard", "east-guard", "wand-battery", "relief-guard", "field-commander"];
    const officers = startingIds.map((id) => resolveCompanyOfficer(id));
    expect(officers.every((o) => o !== null && !o.isReplacement)).toBe(true);
    expect(new Set(officers.map((o) => o!.officerId)).size).toBe(5);
    expect(new Set(officers.map((o) => o!.portraitId)).size).toBe(5);
    expect(resolveCompanyOfficer("west-guard")?.displayName).toBe("Capt. Aldric Vance");
    expect(resolveCompanyOfficer("east-guard")?.displayName).toBe("Lt. Maren Holt");
    expect(resolveCompanyOfficer("wand-battery")?.displayName).toBe("Sgt. Corin Bell");
    expect(resolveCompanyOfficer("relief-guard")?.displayName).toBe("Capt. Tomas Reeve");
    expect(resolveCompanyOfficer("field-commander")?.displayName).toBe("Marshal Elara Thorne");
  });

  it("carries surviving officers across flank swaps and never lets replacements inherit a fallen officer", () => {
    // Seed 19 routes G1 (west-guard) while G2 (east-guard) and WB survive.
    const atMuster = playRedGorgeToMuster(19, "keep_cart");
    const musterRoster = getCampaignOfficerRoster(atMuster);
    expect(musterRoster.fallen.map((o) => o.officerId)).toContain("aldric-vance");

    const westEntry = atMuster.muster!.roster.find((r) => r.sourceUnitId === "G1")!;
    const eastEntry = atMuster.muster!.roster.find((r) => r.sourceUnitId === "G2")!;
    expect(westEntry.status).toBe("replacement");
    expect(eastEntry.status).toBe("survivor");

    // Assign surviving East Guard as escort on the NORTH flank (swapping G2 -> N1 at C3)
    // and West Guard replacement on the SOUTH flank (S1 at C7).
    const escorted = confirmCampaignChoice(atMuster, { step: "muster_escort", option: "east-guard" });
    expect(escorted.ok).toBe(true);
    if (!escorted.ok) return;
    const deployed = confirmCampaignChoice(escorted.run, { step: "crossing_flank", option: "north" });
    expect(deployed.ok).toBe(true);
    if (!deployed.ok) return;

    const run = deployed.run;
    const northOfficer = resolveUnitOfficer(run, "N1");
    const southOfficer = resolveUnitOfficer(run, "S1");
    const fallenWest = resolveCompanyOfficer("west-guard")!;

    // Surviving East Guard carries Lt. Maren Holt onto N1 when deployed north.
    expect(northOfficer?.officerId).toBe("maren-holt");
    expect(northOfficer?.portraitId).toBe("officer-east-guard");
    expect(northOfficer?.isReplacement).toBe(false);

    // Replacement West Guard gets Acting Cpl. Bram Mercer — never Capt. Aldric Vance or his portrait.
    expect(southOfficer?.officerId).toBe("bram-mercer");
    expect(southOfficer?.isReplacement).toBe(true);
    expect(southOfficer?.officerId).not.toBe(fallenWest.officerId);
    expect(southOfficer?.name).not.toBe(fallenWest.name);
    expect(southOfficer?.portraitId).not.toBe(fallenWest.portraitId);

    // Reload / replay round-trip restores byte-identical officer bindings.
    const exported = exportCampaignSave(run);
    const reimported = importCampaignSave(exported);
    expect(reimported.ok).toBe(true);
    if (!reimported.ok) return;
    expect(getCampaignOfficerRoster(reimported.run)).toEqual(getCampaignOfficerRoster(run));
  });

  it("leaves combat RNG and battle state identical to standalone rules", () => {
    const standalone = createGameState(redGorge, 1337);
    const opened = confirmCampaignChoice(createCampaignRun(1337), { step: "opening_cart", option: "keep_cart" });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const cmd = chooseNextCommand(standalone, "attacker_standard", redGorge)!;
    const sRes = applyCommand(redGorge, standalone, cmd);
    const cRes = applyCampaignCommand(opened.run, cmd);
    expect(sRes.ok && cRes.ok).toBe(true);
    if (!sRes.ok || !cRes.ok) return;
    expect(cRes.run.redGorge.state).toEqual(sRes.state);
    expect(resolveUnitOfficer(cRes.run, "G1")?.officerId).toBe("aldric-vance");
  });
});
