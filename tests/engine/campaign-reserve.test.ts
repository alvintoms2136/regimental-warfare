import { describe, expect, it } from "vitest";
import { chooseNextCommand } from "../../src/ai/policy";
import {
  applyWaveCommand,
  campaignWaves,
  confirmWaveDecision,
  createDefaultReservePool,
  exportWaveEncounterSave,
  importWaveEncounterSave,
  previewReserveSubstitution,
  previewWaveDeadline,
  startWaveEncounter,
  type ReserveUnitState,
} from "../../src/engine/campaignWaves";
import { applyCommand } from "../../src/engine/game";
import { createGameState, stoneGate } from "../../src/engine/scenario";
import type { Command } from "../../src/engine/types";

function playWave1ToVictory(seed: number): { readonly commands: readonly Command[] } | null {
  let state = createGameState(stoneGate, seed);
  const commands: Command[] = [];
  let guard = 0;
  while (!state.outcome && guard < 240) {
    const policy = state.activeSide === "attacker" ? "attacker_standard" : "defender_standard";
    const cmd = chooseNextCommand(state, policy, stoneGate)!;
    const next = applyCommand(stoneGate, state, cmd);
    if (!next.ok) throw new Error(next.error);
    commands.push(cmd);
    state = next.state;
    guard++;
  }
  if (state.outcome?.winner !== "attacker") return null;
  return { commands };
}

describe("CARD-35 reserve relief between waves with persistent identities", () => {
  it("verifies wounded, absent, exhausted and already-deployed reserves and enforces no unit can deploy twice", () => {
    const win = playWave1ToVictory(1);
    expect(win).not.toBeNull();
    if (!win) return;

    const customReserves: ReserveUnitState[] = [
      {
        regimentId: "wounded-reserve-guard",
        officerName: "Sgt. Callum Vane",
        name: "Highland Reserve Guard (Wounded)",
        role: "infantry",
        strength: 6,
        maxStrength: 10,
        status: "wounded",
      },
      {
        regimentId: "absent-reserve-guard",
        officerName: "Cpl. Maren Ives",
        name: "Detached Vanguard Guard",
        role: "infantry",
        strength: 0,
        maxStrength: 10,
        status: "absent",
      },
      {
        regimentId: "exhausted-reserve-battery",
        officerName: "Gnr. Petra Shaw",
        name: "Spent Bastion Battery",
        role: "battery",
        strength: 5,
        maxStrength: 10,
        status: "exhausted",
      },
      {
        regimentId: "already-deployed-reserve",
        officerName: "Sgt. Ryn Cole",
        name: "Already Committed Guard",
        role: "infantry",
        strength: 8,
        maxStrength: 10,
        status: "deployed",
      },
    ];

    const started = startWaveEncounter(stoneGate, 1, win.commands, {
      initialReserves: customReserves,
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const deadlinePreview = previewWaveDeadline(started.encounter);
    expect(deadlinePreview.availableReserves).toBe(1);
    expect(deadlinePreview.maxSubstitutions).toBe(1);

    // Absent, exhausted, and already-deployed reserves MUST be rejected without mutating state
    const absentCheck = previewReserveSubstitution(started.encounter, {
      reserveRegimentId: "absent-reserve-guard",
      targetSlotId: "N1",
    });
    expect(absentCheck.ok).toBe(false);
    if (!absentCheck.ok) expect(absentCheck.error).toContain("absent");

    const exhaustedCheck = previewReserveSubstitution(started.encounter, {
      reserveRegimentId: "exhausted-reserve-battery",
      targetSlotId: "WB",
    });
    expect(exhaustedCheck.ok).toBe(false);
    if (!exhaustedCheck.ok) expect(exhaustedCheck.error).toContain("exhausted");

    const deployedCheck = previewReserveSubstitution(started.encounter, {
      reserveRegimentId: "already-deployed-reserve",
      targetSlotId: "N1",
    });
    expect(deployedCheck.ok).toBe(false);
    if (!deployedCheck.ok) expect(deployedCheck.error).toContain("cannot deploy twice");

    // Wrong role (infantry reserve into heavy FC slot or battery WB slot) MUST fail
    expect(
      previewReserveSubstitution(started.encounter, {
        reserveRegimentId: "wounded-reserve-guard",
        targetSlotId: "WB",
      }).ok,
    ).toBe(false);
    expect(
      previewReserveSubstitution(started.encounter, {
        reserveRegimentId: "wounded-reserve-guard",
        targetSlotId: "FC",
      }).ok,
    ).toBe(false);

    // Reserve colliding with an active Wave 1 regiment identity MUST fail at encounter start (no double deployment!)
    const collidingPool: ReserveUnitState[] = [
      {
        regimentId: "west-guard",
        officerName: "Duplicate Vance",
        name: "Duplicate West Guard",
        role: "infantry",
        strength: 9,
        maxStrength: 10,
        status: "ready",
      },
    ];
    const collisionStart = startWaveEncounter(stoneGate, 1, win.commands, {
      initialReserves: collidingPool,
    });
    expect(collisionStart.ok).toBe(false);
    if (!collisionStart.ok) expect(collisionStart.error).toContain("cannot deploy twice");

    // Cannot commit reserve on withdrawal
    expect(
      confirmWaveDecision(started.encounter, "withdraw", campaignWaves, {
        reserveRegimentId: "wounded-reserve-guard",
        targetSlotId: "N1",
      }).ok,
    ).toBe(false);

    // Wounded reserve CAN legally deploy at its exact wounded strength (6), relieving a surviving infantry slot!
    const survivingInfantry = started.encounter.wave1State.units.find(
      (u) => u.side === "attacker" && u.role === "infantry" && u.strength > 0,
    );
    expect(survivingInfantry).toBeDefined();
    const targetSlot = survivingInfantry!.id;
    const expectedRelievedId = started.encounter.slotIdentities[targetSlot];

    const woundedPreview = previewReserveSubstitution(started.encounter, {
      reserveRegimentId: "wounded-reserve-guard",
      targetSlotId: targetSlot,
    });
    expect(woundedPreview.ok).toBe(true);
    if (!woundedPreview.ok) return;
    expect(woundedPreview.preview.deployedStrength).toBe(6);
    expect(woundedPreview.preview.targetStatus).toBe("survivor");
    expect(woundedPreview.preview.targetHex).toBe(campaignWaves.defenderSlots[targetSlot]);

    const stood = confirmWaveDecision(started.encounter, "stand", campaignWaves, {
      reserveRegimentId: "wounded-reserve-guard",
      targetSlotId: targetSlot,
    });
    expect(stood.ok).toBe(true);
    if (!stood.ok) return;

    // Verify persistent identities, exact wounded strength (6), valid hex, and ZERO duplicate regiment/unit/hex IDs!
    const roster = stood.encounter.wave2Roster;
    const regIds = roster.map((r) => r.regimentId);
    const unitIds = roster.map((r) => r.unitId);
    const hexes = roster.map((r) => r.hex);
    expect(new Set(regIds).size).toBe(regIds.length);
    expect(new Set(unitIds).size).toBe(unitIds.length);
    expect(new Set(hexes).size).toBe(hexes.length);
    expect(regIds).toContain("wounded-reserve-guard");
    expect(stood.encounter.relievedRegiments).toEqual([expectedRelievedId]);
    expect(regIds).not.toContain(expectedRelievedId); // relieved company stepped down, never deployed twice!

    // Also verify a battery reserve can legally relieve WB on J4
    const defaultStarted = startWaveEncounter(stoneGate, 1, win.commands);
    expect(defaultStarted.ok).toBe(true);
    if (defaultStarted.ok) {
      const batRelief = confirmWaveDecision(defaultStarted.encounter, "stand", campaignWaves, {
        reserveRegimentId: "bastion-reserve-battery",
        targetSlotId: "WB",
      });
      expect(batRelief.ok).toBe(true);
      if (batRelief.ok) {
        const wbSlot = batRelief.encounter.wave2Roster.find((r) => r.unitId === "WB");
        expect(wbSlot?.regimentId).toBe("bastion-reserve-battery");
        expect(wbSlot?.hex).toBe("J4");
        expect(batRelief.encounter.wave2Roster.map((r) => r.regimentId)).not.toContain("wand-battery");
      }
    }

    const deployedReserveEntry = roster.find((r) => r.regimentId === "wounded-reserve-guard");
    expect(deployedReserveEntry?.strength).toBe(6);
    expect(deployedReserveEntry?.source).toBe("reserve_relief");

    // Reserve status transitions to "deployed" during Wave 2
    expect(
      stood.encounter.reservePool.find((r) => r.regimentId === "wounded-reserve-guard")?.status,
    ).toBe("deployed");

    // Mid-wave play, save/resume, AI legal response, and post-wave exhaustion transition
    let cur = stood.encounter;
    let midSave: string | null = null;
    let steps = 0;
    while (cur.stage === "wave2_active" && steps < 200) {
      const cmd = chooseNextCommand(
        cur.wave2State!,
        cur.wave2State!.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
        cur.wave2Scenario!,
      )!;
      const next = applyWaveCommand(cur, cmd);
      expect(next.ok).toBe(true);
      if (!next.ok) break;
      cur = next.encounter;
      if (steps === 4 && cur.stage === "wave2_active") {
        midSave = exportWaveEncounterSave(cur);
      }
      steps++;
    }
    expect(cur.stage).toBe("complete");
    // After Wave 2 concludes, the committed reserve transitions cleanly to "exhausted"
    expect(
      cur.reservePool.find((r) => r.regimentId === "wounded-reserve-guard")?.status,
    ).toBe("exhausted");

    // Mid-wave save/resume reproduces identical final state, roster, exhaustion, and rewards
    expect(midSave).not.toBeNull();
    if (midSave) {
      const resumed = importWaveEncounterSave(midSave);
      expect(resumed.ok).toBe(true);
      if (resumed.ok) {
        expect(resumed.encounter.wave2Roster).toEqual(stood.encounter.wave2Roster);
        let rCur = resumed.encounter;
        while (rCur.stage === "wave2_active") {
          const cmd = chooseNextCommand(
            rCur.wave2State!,
            rCur.wave2State!.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
            rCur.wave2Scenario!,
          )!;
          const next = applyWaveCommand(rCur, cmd);
          expect(next.ok).toBe(true);
          if (!next.ok) break;
          rCur = next.encounter;
        }
        expect(rCur.wave2State).toEqual(cur.wave2State);
        expect(rCur.reservePool).toEqual(cur.reservePool);
        expect(rCur.reward).toEqual(cur.reward);
      }
    }
  });

  it("allows a reserve to fill a fallen Wave 1 infantry slot legally and compares 60 paired seeds with vs without reserve relief", () => {
    let tested = 0;
    let filledFallenSlot = 0;
    let baselineHeld = 0;
    let reliefHeld = 0;
    let illegal = 0;
    const defaultPool = createDefaultReservePool(campaignWaves);

    for (let seed = 1; seed <= 150 && tested < 60; seed++) {
      const win = playWave1ToVictory(seed);
      if (!win) continue;
      tested++;

      const started = startWaveEncounter(stoneGate, seed, win.commands, {
        initialReserves: defaultPool,
      });
      if (!started.ok) throw new Error(started.error);

      // Baseline Stand (no reserve relief)
      const baseStand = confirmWaveDecision(started.encounter, "stand", campaignWaves, null);
      if (!baseStand.ok) throw new Error(baseStand.error);
      let bCur = baseStand.encounter;
      while (bCur.stage === "wave2_active") {
        const cmd = chooseNextCommand(
          bCur.wave2State!,
          bCur.wave2State!.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
          bCur.wave2Scenario!,
        )!;
        const next = applyWaveCommand(bCur, cmd);
        if (!next.ok) {
          illegal++;
          break;
        }
        bCur = next.encounter;
      }
      if (bCur.reward.wave2Held) baselineHeld++;

      // Pick the weakest infantry slot (including fallen 0-Strength slots!) for Highland Reserve Guard (Strength 9)
      const infantrySlots = ["N1", "C1", "S1"];
      let weakestSlot = infantrySlots[0];
      let weakestStr = 99;
      for (const slotId of infantrySlots) {
        const str = started.encounter.wave1State.units.find((u) => u.id === slotId)?.strength ?? 0;
        if (str < weakestStr) {
          weakestStr = str;
          weakestSlot = slotId;
        }
      }
      if (weakestStr === 0) filledFallenSlot++;

      const reliefStand = confirmWaveDecision(started.encounter, "stand", campaignWaves, {
        reserveRegimentId: "highland-reserve-guard",
        targetSlotId: weakestSlot,
      });
      if (!reliefStand.ok) throw new Error(reliefStand.error);

      // Strict anti-double-deploy check on every single seed
      const regIds = reliefStand.encounter.wave2Roster.map((r) => r.regimentId);
      expect(new Set(regIds).size).toBe(regIds.length);
      for (const rel of reliefStand.encounter.relievedRegiments) {
        expect(regIds).not.toContain(rel);
      }

      let rCur = reliefStand.encounter;
      while (rCur.stage === "wave2_active") {
        const cmd = chooseNextCommand(
          rCur.wave2State!,
          rCur.wave2State!.activeSide === "attacker" ? "attacker_standard" : "defender_standard",
          rCur.wave2Scenario!,
        )!;
        const next = applyWaveCommand(rCur, cmd);
        if (!next.ok) {
          illegal++;
          break;
        }
        rCur = next.encounter;
      }
      if (rCur.reward.wave2Held) reliefHeld++;
    }

    console.log(
      "CARD-35 60-seed paired Wave 2 Reserve Relief comparison:",
      JSON.stringify({
        tested,
        filledFallenSlot,
        baselineHeld,
        reliefHeld,
        liftPp: Number((((reliefHeld - baselineHeld) / tested) * 100).toFixed(1)),
        illegal,
      }),
    );

    expect(tested).toBe(60);
    expect(illegal).toBe(0);
    expect(filledFallenSlot).toBeGreaterThan(0);
    expect(reliefHeld).toBeGreaterThanOrEqual(baselineHeld);
  });
});
