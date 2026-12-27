import type { GameState, Side, StrikeEvent, Unit } from "../engine/types";
import { strikeFrameMs } from "./combatFeel";
import type { OrderStep } from "./match";

export const moveStepMs = 180;

type Frame = {
  readonly side: Side;
  readonly round: number;
  readonly towerPoints: number;
  readonly units: readonly Unit[];
  readonly quartz: GameState["quartz"];
  readonly durationMs: number;
  readonly eventsShown: number;
};

export type BoardFrame = Frame & (
  | { readonly type: "move"; readonly unitId: string; readonly path: readonly string[] }
  | {
      readonly type: "resonance";
      readonly unitId: string;
      readonly cue: "Tune" | "Shelter Chord" | "Ward expired" | "Bridge Memory" | "Conduct" | "Aura faded";
    }
  | {
      readonly type: "strike";
      readonly strike: StrikeEvent;
      readonly from: string;
      readonly to: string;
      readonly ranged: boolean;
      readonly fracture: boolean;
      readonly wardBurned: boolean;
      readonly scattered: boolean;
    }
);

export function boardFrames(steps: readonly OrderStep[], reducedMotion: boolean): readonly BoardFrame[] {
  const frames: BoardFrame[] = [];
  for (const { before, after, events, eventOffset } of steps) {
    const order = events.find(event => "path" in event);
    const actor = before.units.find(unit => unit.id === order?.unitId);
    // A whole Solo turn may already be committed. Advance the visible position
    // only as far as this order's log, including events before the turn changes.
    const turn = { side: before.activeSide, round: before.round, towerPoints: before.tower.remainingPoints };
    let unitsAtExpiry = before.units;
    for (const [index, event] of events.entries()) {
      const eventsShown = eventOffset + index + 1;
      if (event.type === "tower_reset") turn.towerPoints = event.remainingPoints;
      if ("path" in event && !reducedMotion && event.path.length > 1) {
        frames.push({
          type: "move", ...turn, units: before.units, quartz: before.quartz,
          unitId: event.unitId, path: event.path, eventsShown: eventsShown - 1,
          durationMs: (event.path.length - 1) * moveStepMs,
        });
      }
      if (event.type === "unit_sheltered" || event.type === "ward_expired" ||
          event.type === "bridge_imprinted" || event.type === "unit_conducted" ||
          event.type === "conductor_aura_expired" ||
          (event.type === "unit_waited" && actor?.readiness && event.path.length === 1)) {
        const expiring = event.type === "ward_expired" || event.type === "conductor_aura_expired";
        if (event.type === "ward_expired") {
          unitsAtExpiry = unitsAtExpiry.map(unit => unit.id === event.unitId ? { ...unit, ward: null } : unit);
        } else if (event.type === "conductor_aura_expired") {
          unitsAtExpiry = unitsAtExpiry.map(unit => unit.id === event.unitId ? { ...unit, conductorAura: null } : unit);
        }
        const cue = event.type === "unit_sheltered"
          ? "Shelter Chord"
          : event.type === "ward_expired"
            ? "Ward expired"
            : event.type === "bridge_imprinted"
              ? "Bridge Memory"
              : event.type === "unit_conducted"
                ? "Conduct"
                : event.type === "conductor_aura_expired"
                  ? "Aura faded"
                  : "Tune";
        frames.push({
          ...turn, type: "resonance", eventsShown, durationMs: 480,
          units: expiring ? unitsAtExpiry : after.units, quartz: after.quartz,
          unitId: event.type === "unit_sheltered" ? event.targetUnitId : event.unitId,
          cue,
        });
      }
      if (event.type !== "strike" || !actor || !order) continue;
      const from = order.path.at(-1)!;
      const enemy = before.units.find(unit => unit.id === (event.retaliation ? event.attackerId : event.targetUnitId))!;
      const target = event.retaliation ? actor : enemy;
      const survivor = after.units.find(unit => unit.id === target.id);
      // A simultaneous snapshot would show the initiator's counterattack loss
      // (or removal) one frame early. Hold that token until the reply lands.
      const reply = events[index + 1];
      const units = reply?.type === "strike" && reply.retaliation
        ? before.units.map(unit => unit === actor ? { ...actor, hex: from, acted: true } : unit === enemy ? survivor! : unit)
        : after.units;
      frames.push({
        ...turn, units, quartz: after.quartz, type: "strike", strike: event, durationMs: strikeFrameMs, eventsShown,
        from: event.retaliation ? enemy.hex : from, to: event.retaliation ? from : enemy.hex,
        ranged: actor.role === "battery", fracture: order.type === "unit_fractured",
        wardBurned: !!target.ward && !survivor?.ward,
        scattered: survivor?.readiness === "scattered" && target.readiness !== "scattered",
      });
    }
  }
  return frames;
}
