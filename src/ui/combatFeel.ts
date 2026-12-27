import type { StrikeEvent } from "../engine/types";

export type ImpactTier = "miss" | "light" | "heavy" | "rout";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface StrikeDirection extends Point {
  readonly distance: number;
}

export interface StrikeFeel {
  readonly tier: ImpactTier;
  readonly trauma: number;
  readonly hitStopMs: number;
  readonly shakeDurationMs: number;
  readonly shakeAmplitude: number;
  readonly shakeRotateDeg: number;
  readonly recoilPx: number;
  readonly sparkCount: number;
}

export interface SparkRay {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

// Per-segment ease-out curve so regiments step cleanly from hex center to hex center.
export const moveStepEasing = "cubic-bezier(0.22, 1, 0.36, 1)";
export const strikeFrameMs = 650;

const maxShakeOffset = 5.5;
const maxShakeRotateDeg = 0.85;

export function strikeFeel(strike: StrikeEvent): StrikeFeel {
  if (strike.loss <= 0) {
    return {
      tier: "miss",
      trauma: 0,
      hitStopMs: 0,
      shakeDurationMs: 0,
      shakeAmplitude: 0,
      shakeRotateDeg: 0,
      recoilPx: 0,
      sparkCount: 0,
    };
  }

  const routed = strike.targetRemaining === 0;
  const heavy = strike.loss >= 4;
  const tier: ImpactTier = routed ? "rout" : heavy ? "heavy" : "light";
  const trauma = Math.min(1, 0.28 + strike.loss * 0.11 + (routed ? 0.35 : 0));
  const intensity = trauma * trauma;

  return {
    tier,
    trauma: Number(trauma.toFixed(3)),
    hitStopMs: routed ? 105 : heavy ? 80 : 50,
    shakeDurationMs: routed ? 340 : heavy ? 270 : 210,
    shakeAmplitude: Number((maxShakeOffset * intensity).toFixed(2)),
    shakeRotateDeg: Number((maxShakeRotateDeg * intensity).toFixed(2)),
    recoilPx: Number((2.5 + 4.5 * intensity).toFixed(2)),
    sparkCount: routed ? 8 : heavy ? 6 : 4,
  };
}

export function strikeDirection(from: Point, to: Point): StrikeDirection {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-6) return { x: 0, y: -1, distance: 0 };
  return { x: dx / distance, y: dy / distance, distance };
}

export function strikeArcPath(from: Point, to: Point, ranged: boolean): string {
  const y1 = from.y - 4;
  const y2 = to.y - 4;
  if (!ranged) {
    return `M ${from.x.toFixed(1)} ${y1.toFixed(1)} L ${to.x.toFixed(1)} ${y2.toFixed(1)}`;
  }

  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const lift = Math.min(72, Math.max(26, distance * 0.28));
  const bowX = Math.abs(to.x - from.x) < 12 ? 18 : 0;
  const cx = (from.x + to.x) / 2 + bowX;
  const cy = (y1 + y2) / 2 - lift;
  return `M ${from.x.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${to.x.toFixed(1)} ${y2.toFixed(1)}`;
}

export function shakeKeyframes(feel: StrikeFeel, direction: Point): Keyframe[] {
  if (feel.shakeAmplitude <= 0 || feel.shakeDurationMs <= 0) return [];

  const steps = 8;
  const frames: Keyframe[] = [{ offset: 0, transform: "translate(0px, 0px) rotate(0deg)" }];

  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const decay = (1 - t) * (1 - t);
    // Initial directional impulse followed by smooth damped oscillation.
    const impulse = i === 1 ? 0.65 : 0;
    const waveX = Math.sin(i * 2.35) * (1 - impulse) + direction.x * impulse;
    const waveY = Math.cos(i * 3.15) * (1 - impulse) + direction.y * impulse;
    const rot = Math.sin(i * 2.85) * feel.shakeRotateDeg * decay;
    const x = feel.shakeAmplitude * decay * waveX;
    const y = feel.shakeAmplitude * decay * waveY;
    frames.push({
      offset: Number(t.toFixed(3)),
      transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${rot.toFixed(2)}deg)`,
    });
  }

  frames.push({ offset: 1, transform: "translate(0px, 0px) rotate(0deg)" });
  return frames;
}

export function impactSparks(count: number, direction: Point): readonly SparkRay[] {
  if (count <= 0) return [];
  const baseAngle = Math.atan2(direction.y, direction.x);
  return Array.from({ length: count }, (_, index) => {
    const angle = baseAngle + (index / count) * Math.PI * 2 + 0.35;
    const inner = 13;
    const outer = index % 2 === 0 ? 29 : 23;
    return {
      x1: Number((Math.cos(angle) * inner).toFixed(1)),
      y1: Number((Math.sin(angle) * inner).toFixed(1)),
      x2: Number((Math.cos(angle) * outer).toFixed(1)),
      y2: Number((Math.sin(angle) * outer).toFixed(1)),
    };
  });
}
