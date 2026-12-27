import { memo, useLayoutEffect, useMemo, useRef } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { neighbors } from "../engine/hex";
import type { GameState, HexCell, Readiness, Scenario, Unit } from "../engine/types";
import { moveStepMs } from "./boardPlayback";
import type { BoardFrame } from "./boardPlayback";
import {
  impactSparks,
  moveStepEasing,
  shakeKeyframes,
  strikeArcPath,
  strikeDirection,
  strikeFeel,
} from "./combatFeel";
import atlas from "./art/terrain.webp";
import townGuard from "./art/town-guard.webp";
import goblin from "./art/goblin-skirmisher.webp";
import boarRiders from "./art/boar-riders.webp";
import { briefing, faction, unitStatus } from "./battlefields";
import paladin from "./art/paladin.webp";
import commander from "./art/field-commander.webp";
import wandBattery from "./art/wand-battery.webp";
import siegeCatapult from "./art/siege-catapult.webp";

const radius = 36;
const hexWidth = Math.sqrt(3) * radius;
const origin = 14;
const polygon = Array.from({ length: 6 }, (_, index) => {
  const angle = index * Math.PI / 3 - Math.PI / 2;
  return `${radius * Math.cos(angle)},${radius * Math.sin(angle)}`;
}).join(" ");

function center(cell: HexCell) {
  return {
    x: origin + hexWidth * (cell.col + 0.5 + (cell.row % 2) / 2),
    y: origin + radius * (1 + cell.row * 1.5),
  };
}

function activateByKey(event: KeyboardEvent<SVGGElement>, act: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    act();
  }
}

const tiles: Record<string, [number, number]> = {
  plain: [0, 0], woods: [1, 0], ridge: [2, 0],
  river: [0, 1], bridge: [1, 1], tower: [2, 1],
};

// Art variation belongs to the tile, independent of the match seed and combat RNG.
function tileHash(cell: HexCell) {
  const key = Math.imul(cell.col + 1, 73856093) ^ Math.imul(cell.row + 1, 19349663);
  return Math.imul(key ^ (key >>> 16), 0x45d9f3b) >>> 0;
}

function Riverbanks({ cell, scenario }: { cell: HexCell; scenario: Scenario }) {
  if (cell.terrain === "river" || cell.terrain === "bridge") return null;
  const here = center(cell);
  return neighbors(scenario, cell).filter(other => other.terrain === "river").map(river => {
    const there = center(river);
    const angle = Math.atan2(there.y - here.y, there.x - here.x) * 180 / Math.PI;
    return <g key={river.id} data-bank-toward={river.id} transform={`rotate(${angle}) translate(${hexWidth / 2} 0)`}>
      <path fill="url(#wet-bank)" d="M0 -18 Q-9 -11 -6 -4 T-8 8 L0 18Z" />
      <path d="M-1.5 -15 Q-4 -8 -2 -2 T-2 14" stroke="#e6d6a3" strokeOpacity=".52" fill="none"
        strokeWidth="1.1" strokeLinecap="round" strokeDasharray="4 2 1 4 2 5" strokeDashoffset={tileHash(cell) % 18}/>
    </g>;
  });
}

const Terrain = memo(function Terrain({ cell, scenario }: { cell: HexCell; scenario: Scenario }) {
  const [col, row] = tiles[cell.terrain];
  const vertical = scenario.riverLine?.axis === "col";
  const plain = cell.terrain === "plain";
  const varied = cell.terrain === "woods" || cell.terrain === "ridge";
  const hash = tileHash(cell);
  const size = plain ? 340 : varied ? 416 + (hash >>> 18) % 41 : 502;
  // Keep a five-pixel gutter on all four sides of a cropped forest or ridge.
  const choices = 512 - size - 10 + 1;
  const dx = plain ? 8 + (cell.col * 73 + cell.row * 41) % 156 : 5 + hash % choices;
  const dy = plain ? 8 + (cell.row * 97 + cell.col * 55) % 156 : 5 + (hash >>> 8) % choices;
  const mirror = varied && (hash >>> 31) === 1;
  const rotate = vertical && (cell.terrain === "bridge" || cell.terrain === "river");
  // Offset alternating banks toward the shared edge of the staggered hexes.
  const offset = (cell.row % 2 ? -1 : 1) * hexWidth / 6;
  return (
    <g className="terrain-art" clipPath="url(#tile-clip)" aria-hidden="true">
      <svg transform={rotate ? `translate(${offset} 0) rotate(90)` : mirror ? "scale(-1 1)" : undefined}
        x={rotate ? -37 : -32} y={rotate ? -43 : -37} width={rotate ? 74 : 64} height={rotate ? 86 : 74}
        viewBox={`${col * 512 + dx} ${row * 512 + dy} ${size} ${size}`} preserveAspectRatio="none">
        <use href="#terrain-atlas" />
      </svg>
      <polygon points={polygon} fill="url(#tile-shade)" />
      <Riverbanks cell={cell} scenario={scenario} />
    </g>
  );
});

const regimentArt = {
  blue: { infantry: townGuard, heavy: paladin, battery: wandBattery },
  rust: { infantry: goblin, heavy: boarRiders, battery: siegeCatapult },
};

export function unitArt(scenario: Scenario, unit: Unit) {
  const army = faction(scenario, unit.side);
  return unit.isCommander && army === "rust" ? commander : regimentArt[army][unit.role];
}

function ReadinessMark({ readiness }: { readiness: Readiness }) {
  return <g className={`readiness-mark ${readiness}`}>
    {readiness === "neutral" && <circle r="6" />}
    {readiness === "tuned" && <>
      <path d="M0 -10 8 -3 6 6 0 10 -6 6 -8 -3Z" />
      <path className="rune" d="M-3 -5V-1Q-3 3 0 3T3 -1V-5M0 3V6"/>
    </>}
    {readiness === "scattered" && <>
      <path d="M-1 -9 -9 -5 -7 4 -4 6 -3 1 -6 -1Z M4 -6 9 -3 6 6 -2 9 3 1 0 -1Z"/>
      <path className="rune" d="M2 -8 -3 -1 1 1 -3 8" />
    </>}
  </g>;
}

export function ReadinessLegend() {
  return <div className="map-legend readiness-legend">
    {(["neutral", "tuned", "scattered"] as const).map(status => <span key={status}>
      <svg viewBox="-12 -12 24 24" width="19" height="19" aria-hidden="true">
        <ReadinessMark readiness={status} />
      </svg>
      {status[0].toUpperCase() + status.slice(1)}
    </span>)}
  </div>;
}

function ResonanceMarks({ unit }: { unit: Unit }) {
  return <g className="resonance-marks" aria-hidden="true">
    {unit.readiness && <g transform="translate(-21 -2)"><ReadinessMark readiness={unit.readiness} /></g>}
    {unit.ward && <g className="ward-mark" transform="translate(19 -1)" data-testid="ward-badge">
      <path d="M-9 -6 0 -9 9 -6V0Q8 6 0 10Q-8 6 -9 0Z" />
      <text textAnchor="middle" y="3">{unit.ward.stars}★</text>
    </g>}
    {unit.conductor && <g className="conductor-mark" transform="translate(-19 13)" data-testid={`conductor-pips-${unit.id}`}>
      <rect x="-12" y="-6" width="24" height="12" rx="3" />
      <text textAnchor="middle" y="3">{unit.conductor.pips}/{unit.conductor.maxPips}</text>
    </g>}
    {unit.conductorAura && <g className="conductor-aura-mark" transform="translate(19 -16)" data-testid={`conductor-aura-${unit.id}`}>
      <circle r="7" />
      <text textAnchor="middle" y="3">+{unit.conductorAura.stars}</text>
    </g>}
  </g>;
}

function StrikeCue({ frame, scenario }: {
  frame: Extract<BoardFrame, { type: "strike" }>;
  scenario: Scenario;
}) {
  const from = center(scenario.cellsById[frame.from]!);
  const to = center(scenario.cellsById[frame.to]!);
  const { strike } = frame;
  const feel = strikeFeel(strike);
  const direction = strikeDirection(from, to);
  const arcPath = strikeArcPath(from, to, frame.ranged);
  const sparks = impactSparks(feel.sparkCount, direction);
  const damage = strike.loss > 0 ? `−${strike.loss}` : "No damage";
  const cueStyle = { "--hit-stop": `${feel.hitStopMs}ms` } as CSSProperties;

  return (
    <g className="strike-cue" role="img" style={cueStyle}
      aria-label={`${strike.attackerId} ${strike.retaliation ? "counterattacks" : "attacks"} ${strike.targetUnitId}, ${strike.loss} Strength lost${frame.wardBurned ? ", Ward spent" : ""}`}
      data-testid="board-strike" data-source={strike.attackerId} data-target={strike.targetUnitId}
      data-impact-hex={frame.to} data-loss={strike.loss} data-retaliation={strike.retaliation}
      data-ranged={frame.ranged} data-routed={strike.targetRemaining === 0}
      data-impact-tier={feel.tier} data-hit-stop={feel.hitStopMs} data-aura={strike.bonusHits > 0}>
      <path className="strike-streak" pathLength="1" d={arcPath} />
      <circle className="strike-origin" cx={from.x} cy={from.y} r="22" />
      <g transform={`translate(${to.x} ${to.y})`}>
        {feel.hitStopMs > 0 && <circle className="strike-flash" r="23" />}
        {strike.bonusHits > 0 && <circle className="strike-aura-ring" r="29" />}
        <circle className="strike-impact" r="24" />
        {frame.wardBurned && <g data-testid="ward-burn" className="ward-burn" transform="translate(0 32)">
          <rect x="-39" y="-8" width="78" height="16" rx="4" />
          <path d="M-33 -4 -28 -5 -31 0 -29 1 -31 4Z M-25 -5 -21 -4 -22 2 -28 5 -26 0 -28 -1Z"/>
          <text x="6" y="3.5" textAnchor="middle">Ward spent</text>
        </g>}
        {strike.targetRemaining === 0 && <circle className="strike-shatter" r="30" />}
        {sparks.map((spark, index) => (
          <line key={index} className="strike-spark" x1={spark.x1} y1={spark.y1} x2={spark.x2} y2={spark.y2} />
        ))}
        <g className="strike-damage-group">
          <text className="strike-damage" textAnchor="middle" y="-25">{damage}</text>
          {(strike.retaliation || strike.targetRemaining === 0) && (
            <text className="strike-caption" textAnchor="middle" y="-43">
              {strike.targetRemaining === 0 ? "Routed" : "Counter"}
            </text>
          )}
        </g>
      </g>
    </g>
  );
}

interface TacticalBoardProps {
  scenario: Scenario;
  state: GameState;
  towerContested: boolean;
  escortUnitId?: string | null;
  honouredUnitIds?: ReadonlySet<string>;
  selectedId: string | null;
  targetId: string | null;
  previewTargetId?: string | null;
  previewAura?: boolean;
  coverage?: { movement: ReadonlySet<string>; threat: ReadonlySet<string> };
  enemyThreat?: { melee: ReadonlySet<string>; ranged: ReadonlySet<string> };
  reachable: ReadonlySet<string>;
  attackable: ReadonlySet<string>;
  path: readonly string[];
  frame?: BoardFrame;
  frameIndex?: number;
  onHex: (id: string) => void;
  onUnit: (id: string) => void;
  onTargetPreview: (id: string | null) => void;
}

export function TacticalBoard({
  scenario, state, towerContested, escortUnitId, honouredUnitIds, selectedId, targetId, previewTargetId, previewAura, coverage, enemyThreat, reachable, attackable, path, frame, frameIndex, onHex, onUnit, onTargetPreview,
}: TacticalBoardProps) {
  const motion = frame?.type === "move" ? frame : undefined;
  const strikeFrame = frame?.type === "strike" ? frame : undefined;
  // Editing setup or dismissing a notice must not restart the same impact.
  const activeFeel = useMemo(() => strikeFrame && strikeFeel(strikeFrame.strike), [strikeFrame]);
  const activeDirection = useMemo(() => {
    if (!strikeFrame) return;
    return strikeDirection(center(scenario.cellsById[strikeFrame.from]!), center(scenario.cellsById[strikeFrame.to]!));
  }, [strikeFrame, scenario]);
  const movingToken = useRef<SVGGElement>(null);
  const stageRef = useRef<SVGGElement>(null);

  useLayoutEffect(() => {
    if (!motion || !movingToken.current) return;
    const start = center(scenario.cellsById[motion.path[0]!]!);
    const keyframes = motion.path.map((id, index) => {
      const step = center(scenario.cellsById[id]!);
      return {
        offset: (index * moveStepMs) / motion.durationMs,
        transform: `translate(${step.x - start.x}px, ${step.y - start.y}px)`,
        easing: moveStepEasing,
      };
    });
    const animation = movingToken.current.animate(keyframes, {
      duration: motion.durationMs, fill: "forwards",
    });
    return () => animation.cancel();
  }, [motion, scenario]);

  useLayoutEffect(() => {
    if (!strikeFrame || !activeFeel || !activeDirection || !stageRef.current) return;
    if (activeFeel.shakeAmplitude <= 0) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const frames = shakeKeyframes(activeFeel, activeDirection);
    if (!frames.length) return;
    const animation = stageRef.current.animate(frames, {
      duration: activeFeel.shakeDurationMs,
      delay: activeFeel.hitStopMs,
      easing: "linear",
      fill: "none",
    });
    return () => animation.cancel();
  }, [strikeFrame, activeFeel, activeDirection, frameIndex]);

  const viewWidth = origin * 2 + hexWidth * (scenario.cols + 0.5);
  const viewHeight = origin * 2 + radius * (2 + (scenario.rows - 1) * 1.5);
  const destination = path.length > 1 ? path.at(-1) : undefined;
  const targets = new Set(state.units.filter((unit) => attackable.has(unit.id)).map((unit) => unit.hex));
  const visiblePath = motion?.path ?? path;
  const selectedUnit = selectedId ? state.units.find((unit) => unit.id === selectedId) : undefined;
  const previewTarget = !frame && selectedUnit && previewTargetId && attackable.has(previewTargetId)
    ? state.units.find((unit) => unit.id === previewTargetId)
    : undefined;
  const previewFromHex = destination ?? selectedUnit?.hex;
  const previewFrom = previewFromHex ? center(scenario.cellsById[previewFromHex]!) : undefined;
  const previewTo = previewTarget ? center(scenario.cellsById[previewTarget.hex]!) : undefined;

  return (
    <svg
      aria-label={`${briefing(scenario).title} tactical map`}
      aria-busy={!!frame}
      className="tactical-board"
      data-testid="tactical-board"
      viewBox={`0 0 ${viewWidth} ${viewHeight}`}
    >
      <defs>
        <image id="terrain-atlas" href={atlas} width="1536" height="1024" />
        <clipPath id="tile-clip"><polygon points={polygon} /></clipPath>
        <linearGradient id="wet-bank">
          <stop stopColor="#123933" stopOpacity="0" />
          <stop offset=".7" stopColor="#183c33" stopOpacity=".54" />
          <stop offset="1" stopColor="#171f19" stopOpacity=".78" />
        </linearGradient>
        <radialGradient id="tile-shade" r="62%">
          <stop offset="45%" stopColor="#191809" stopOpacity="0" />
          <stop offset="100%" stopColor="#161709" stopOpacity=".52" />
        </radialGradient>
      </defs>
      <g ref={stageRef} className="board-stage" data-testid="board-stage">
      <g className="map-edge" transform="translate(0 5)" aria-hidden="true">
        {scenario.cells.map(cell => {
          const { x, y } = center(cell);
          return <polygon key={cell.id} transform={`translate(${x} ${y})`} points={polygon} />;
        })}
      </g>
      {/* Keep atlas bounds out of the interactive hex groups. */}
      {scenario.cells.map(cell => {
        const { x, y } = center(cell);
        return <g key={cell.id} transform={`translate(${x} ${y})`} data-surface={cell.terrain}>
          <Terrain cell={cell} scenario={scenario} />
        </g>;
      })}
      {scenario.cells.map((cell) => {
        const { x, y } = center(cell);
        const isReachable = reachable.has(cell.id);
        const terrain = scenario.terrainTypes[cell.terrain];
        const bridgeImprint = state.bridgeImprints?.find((entry) => entry.hex === cell.id);
        const threatKind = enemyThreat
          ? enemyThreat.melee.has(cell.id) && enemyThreat.ranged.has(cell.id)
            ? "both"
            : enemyThreat.melee.has(cell.id)
              ? "melee"
              : enemyThreat.ranged.has(cell.id)
                ? "ranged"
                : undefined
          : undefined;
        return (
          <g
            key={cell.id}
            className="hex-tile"
            transform={`translate(${x} ${y})`}
            data-hex={cell.id}
            data-terrain={cell.terrain}
            data-contested={cell.terrain === "tower" && towerContested ? "true" : undefined}
            data-reachable={isReachable}
            data-movement={coverage?.movement.has(cell.id)}
            data-threat={coverage?.threat.has(cell.id)}
            data-enemy-threat={threatKind}
            data-bridge-imprint={bridgeImprint ? String(bridgeImprint.stars) : undefined}
            data-attackable={targets.has(cell.id)}
            data-destination={destination === cell.id}
            role={isReachable ? "button" : undefined}
            aria-label={`${cell.id} ${terrain.label}`}
            tabIndex={isReachable ? 0 : undefined}
            onClick={() => onHex(cell.id)}
            onKeyDown={(event) => activateByKey(event, () => onHex(cell.id))}
          >
            <title>{`${cell.id} · ${terrain.label} · ${terrain.defenseStars} defense stars`}</title>
            <polygon points={polygon} />
            {Array.from({ length: terrain.defenseStars }, (_, index) =>
              <circle className="defense-pip" key={index} cx={(index - (terrain.defenseStars - 1) / 2) * 6} cy="24" r="2.15" />,
            )}
            {bridgeImprint && (
              <g className="bridge-imprint-mark" data-testid={`bridge-imprint-${cell.id}`} transform="translate(0 16)" aria-hidden="true">
                <rect x="-18" y="-7" width="36" height="14" rx="4" />
                <text textAnchor="middle" y="3">+{bridgeImprint.stars}★</text>
              </g>
            )}
          </g>
        );
      })}
      {visiblePath.length > 1 && (
        <polyline
          className="preview-path"
          data-testid={motion ? "committed-path" : "preview-path"}
          points={visiblePath.map((id) => {
            const { x, y } = center(scenario.cellsById[id]!);
            return `${x},${y}`;
          }).join(" ")}
        />
      )}
      {previewTarget && previewFrom && previewTo && selectedUnit && (
        <g className="attack-telegraph" data-testid="attack-telegraph"
          data-target={previewTarget.id} data-ranged={selectedUnit.role === "battery"} data-aura={Boolean(previewAura)}
          aria-hidden="true">
          <path className="telegraph-arc" d={strikeArcPath(previewFrom, previewTo, selectedUnit.role === "battery")} />
          <circle className="telegraph-reticle" cx={previewTo.x} cy={previewTo.y} r="25" />
          {previewAura && <circle className="telegraph-aura" cx={previewFrom.x} cy={previewFrom.y} r="28" />}
        </g>
      )}
      {(frame?.units ?? state.units).map((unit) => {
        const { x, y } = center(scenario.cellsById[unit.hex]!);
        const sideName = unit.side === "attacker" ? "Attacker" : "Defender";
        const status = unitStatus(unit);
        const moving = motion?.unitId === unit.id;
        const lunging = Boolean(strikeFrame && !strikeFrame.ranged && strikeFrame.strike.attackerId === unit.id && activeDirection);
        const struck = Boolean(strikeFrame && activeFeel && activeFeel.recoilPx > 0 && strikeFrame.strike.targetUnitId === unit.id && activeDirection);
        const bodyStyle = (lunging || struck) && activeDirection
          ? {
              "--lunge-x": `${(activeDirection.x * 6).toFixed(2)}px`,
              "--lunge-y": `${(activeDirection.y * 6).toFixed(2)}px`,
              "--recoil-x": `${(activeDirection.x * (activeFeel?.recoilPx ?? 0)).toFixed(2)}px`,
              "--recoil-y": `${(activeDirection.y * (activeFeel?.recoilPx ?? 0)).toFixed(2)}px`,
              "--hit-stop": `${activeFeel?.hitStopMs ?? 0}ms`,
            } as CSSProperties
          : undefined;
        return (
          <g
            key={unit.id}
            className="unit-token"
            transform={`translate(${x} ${y})`}
            data-unit={unit.id}
            data-side={unit.side}
            data-position={unit.hex}
            data-strength={unit.strength}
            data-acted={unit.acted}
            data-readiness={unit.readiness ?? "none"}
            data-ward-stars={unit.ward?.stars ?? 0}
            data-conductor-pips={unit.conductor ? unit.conductor.pips : undefined}
            data-conductor-aura-stars={unit.conductorAura?.stars ?? 0}
            data-commander={unit.isCommander}
            data-escort={escortUnitId === unit.id ? "true" : undefined}
            data-honour={honouredUnitIds?.has(unit.id) ? "red-gorge-veteran" : undefined}
            data-selected={selectedId === unit.id || targetId === unit.id}
            data-targetable={attackable.has(unit.id)}
            data-struck={struck ? activeFeel?.tier : undefined}
            role="button"
            aria-disabled={frame ? true : undefined}
            aria-label={`${unit.name}, ${sideName}, ${unit.hex}, strength ${unit.strength}${status ? ", " + status : ""}${unit.acted ? ", acted" : ""}`}
            aria-pressed={selectedId === unit.id || targetId === unit.id}
            tabIndex={0}
            onClick={() => onUnit(unit.id)}
            onKeyDown={(event) => activateByKey(event, () => onUnit(unit.id))}
            onPointerEnter={() => onTargetPreview(attackable.has(unit.id) ? unit.id : null)}
            onPointerLeave={() => onTargetPreview(null)}
            onFocus={() => onTargetPreview(attackable.has(unit.id) ? unit.id : null)}
            onBlur={() => onTargetPreview(null)}
          >
            <title>{`${unit.name} · ${unit.hex} · ${unit.strength} Strength${status ? " · " + status : ""}`}</title>
            <g ref={moving ? movingToken : undefined} data-testid={moving ? "moving-unit" : undefined}>
              <g
                key={lunging || struck ? `hit-${frameIndex}` : "idle"}
                className={`unit-body${moving ? " unit-marching" : ""}${lunging ? " unit-lunging" : ""}${struck ? " unit-struck" : ""}`}
                style={bodyStyle}
              >
                {unit.isCommander && <circle className="banner-aura" r="27" />}
                {escortUnitId === unit.id && <circle className="escort-ring" r="25" />}
                {faction(scenario, unit.side) === "blue"
                  ? <circle className="unit-shape" r="20" />
                  : <path className="unit-shape" d="M-20-14Q0-24 20-14v13c0 11-10 19-20 23C-10 18-20 10-20-1Z" />}
                <image className="unit-art" href={unitArt(scenario, unit)} x="-27" y="-30" width="54" height="51" />
                <text className="unit-id" textAnchor="middle" x="-13" y="16">{unit.id}</text>
                {unit.isCommander && (
                  <path className="commander-mark" d="m-8-23-2-8 6 4 4-6 4 6 6-4-2 8z" />
                )}
                {escortUnitId === unit.id && (
                  <g className="escort-mark" data-testid="board-escort-badge" transform="translate(0 -25)">
                    <polygon points="0,-6 6,0 0,6 -6,0" />
                  </g>
                )}
                {honouredUnitIds?.has(unit.id) && (
                  <g className="honour-mark" data-testid="board-honour-badge" transform="translate(-17 -16)">
                    <circle r="6.5" />
                    <path d="M-3 1 0 -2.5 3 1 M-3 4 0 0.5 3 4" />
                  </g>
                )}
                {unit.acted && !moving && <path className="acted-check" d="M12 -16l3 3 6-7" />}
                {status && <ResonanceMarks unit={unit} />}
                <rect className="strength-badge" x="8" y="8" width="20" height="15" rx="4" />
                <text className="strength-label" x="18" y="19" textAnchor="middle">{unit.strength}</text>
              </g>
            </g>
          </g>
        );
      })}
      {scenario.cells.map(cell => {
        const { x, y } = center(cell);
        return <text className="hex-coordinate" key={cell.id} x={x - 22} y={y - 15}>{cell.id}</text>;
      })}
      {strikeFrame && <StrikeCue key={frameIndex} frame={strikeFrame} scenario={scenario} />}
      </g>
    </svg>
  );
}
