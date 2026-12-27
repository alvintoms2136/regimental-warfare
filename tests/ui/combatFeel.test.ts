import { describe, expect, test } from "vitest";
import type { StrikeEvent } from "../../src/engine/types";
import {
  impactSparks,
  shakeKeyframes,
  strikeArcPath,
  strikeDirection,
  strikeFeel,
  strikeFrameMs,
} from "../../src/ui/combatFeel";

function makeStrike(overrides: Partial<StrikeEvent> = {}): StrikeEvent {
  return {
    type: "strike",
    attackerId: "S1",
    targetUnitId: "G1",
    retaliation: false,
    dice: [4, 5, 2, 1],
    bonusHits: 0,
    rolledHits: 2,
    loss: 2,
    targetRemaining: 8,
    ...overrides,
  };
}

describe("combatFeel", () => {
  test("produces zero shake, hit-stop, recoil, or sparks on a zero-damage strike", () => {
    const feel = strikeFeel(makeStrike({ loss: 0, targetRemaining: 10 }));
    expect(feel).toEqual({
      tier: "miss",
      trauma: 0,
      hitStopMs: 0,
      shakeDurationMs: 0,
      shakeAmplitude: 0,
      shakeRotateDeg: 0,
      recoilPx: 0,
      sparkCount: 0,
    });
    expect(shakeKeyframes(feel, { x: 1, y: 0 })).toEqual([]);
    expect(impactSparks(feel.sparkCount, { x: 1, y: 0 })).toEqual([]);
  });

  test("scales trauma quadratically across light, heavy, and rout tiers within the 650 ms strike window", () => {
    const light = strikeFeel(makeStrike({ loss: 2, targetRemaining: 8 }));
    const heavy = strikeFeel(makeStrike({ loss: 5, targetRemaining: 5 }));
    const rout = strikeFeel(makeStrike({ loss: 5, targetRemaining: 0 }));

    expect(light.tier).toBe("light");
    expect(heavy.tier).toBe("heavy");
    expect(rout.tier).toBe("rout");

    expect(light.shakeAmplitude).toBeGreaterThan(0);
    expect(heavy.shakeAmplitude).toBeGreaterThan(light.shakeAmplitude);
    expect(rout.shakeAmplitude).toBeGreaterThan(heavy.shakeAmplitude);
    expect(rout.hitStopMs).toBeGreaterThan(heavy.hitStopMs);
    expect(heavy.hitStopMs).toBeGreaterThan(light.hitStopMs);

    for (const feel of [light, heavy, rout]) {
      expect(feel.hitStopMs + feel.shakeDurationMs).toBeLessThanOrEqual(strikeFrameMs);
      const frames = shakeKeyframes(feel, { x: 0.8, y: -0.6 });
      expect(frames.length).toBeGreaterThanOrEqual(4);
      expect(frames[0]?.transform).toBe("translate(0px, 0px) rotate(0deg)");
      expect(frames.at(-1)?.transform).toBe("translate(0px, 0px) rotate(0deg)");
    }
  });

  test("builds straight paths for melee and elevated parabolic arcs for ranged attacks", () => {
    const melee = strikeArcPath({ x: 100, y: 200 }, { x: 160, y: 150 }, false);
    const ranged = strikeArcPath({ x: 100, y: 200 }, { x: 260, y: 100 }, true);
    const verticalRanged = strikeArcPath({ x: 120, y: 300 }, { x: 120, y: 120 }, true);

    expect(melee).toContain(" L ");
    expect(ranged).toContain(" Q ");
    expect(verticalRanged).toContain(" Q 138.0 ");
  });

  test("normalizes strike vectors and distributes deterministic impact sparks", () => {
    const dir = strikeDirection({ x: 10, y: 20 }, { x: 13, y: 24 });
    expect(dir.distance).toBeCloseTo(5, 6);
    expect(dir.x).toBeCloseTo(0.6, 6);
    expect(dir.y).toBeCloseTo(0.8, 6);

    const sparks = impactSparks(6, dir);
    expect(sparks).toHaveLength(6);
    expect(impactSparks(6, dir)).toEqual(sparks);
  });
});
