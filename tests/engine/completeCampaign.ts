import { chooseNextCommand } from "../../src/ai/policy";
import { applyCampaignCommand, confirmCampaignChoice, createCampaignRun } from "../../src/engine/campaignLog";
export function completeBaseCampaign(seed: number, southernRoute = false) {
  let run = createCampaignRun(seed);
  const open = confirmCampaignChoice(run, { step: "opening_cart", option: southernRoute ? "keep_cart" : "rescue_families" });
  if (!open.ok) throw new Error(open.error);
  run = open.run;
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
  const dep = confirmCampaignChoice(esc.run, { step: "crossing_flank", option: southernRoute ? "south" : "north" });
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
  return run;
}
