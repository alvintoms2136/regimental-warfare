import { useRef, useState } from "react";
import type { Scenario } from "../engine/types";
import { briefing, commanderTitle, soloLabel } from "./battlefields";
import { describeCombat } from "./Inspector";
import { Icon } from "./Insignia";
import goblin from "./art/goblin-portrait.webp";
import battery from "./art/battery-portrait.webp";
import guard from "./art/guard-portrait.webp";

function fieldLessons(scenario: Scenario) {
  const { minRange, maxRange } = scenario.roles.battery;
  const { opening, target } = briefing(scenario);
  const { matchup, mitigation } = describeCombat(scenario);
  return [
    {
      title: "Two ways to win", image: null,
      text: <>Play both armies on one device, or choose <b>{soloLabel(scenario)}</b> in Match setup and start a match against the computer.</>,
      tip: <>Attackers must capture the {scenario.terrainTypes.tower.label} or defeat every defender. Defenders win by defeating the {commanderTitle(scenario)} or holding through round {scenario.rules.maxRounds}.</>,
    },
    {
      title: "Give your first order", image: scenario.soloSide === "attacker" ? guard : goblin,
      text: <>Pick a ready regiment on the map or in the list. Gold hexes show where it can go. Pick a destination to preview the route, then choose a red target to see the odds.</>,
      tip: <>{opening} Press Esc to cancel a preview for free.</>,
    },
    {
      title: "Read the battlefield", image: battery,
      text: <>Trees and ridges grant cover. Each gold pip helps reduce damage. Moving next to an enemy stops your march. A surviving melee target can strike back.</>,
      tip: <>Batteries can hit targets {minRange}–{maxRange} hexes away if they stand still. Move or fire once per turn. End turn forfeits unused orders.</>,
    },
    {
      title: `Watch the ${target}`, image: scenario.soloSide === "attacker" ? null : guard,
      text: <>Attacking infantry on {scenario.rules.towerHex} can choose <b>Capture {target}</b> each turn. Their current Strength is subtracted from its {scenario.rules.towerMaxCapturePoints} capture points. At zero, the Attackers win immediately.</>,
      tip: <>Wound the capturer to slow the countdown. If it leaves or falls, the {target} resets. Keep the {commanderTitle(scenario)} close to allies for an extra hit, but keep your commander safe.</>,
    },
    {
      title: "Regiment matchups", image: guard,
      text: <>{Object.entries(scenario.roles).map(([id, role]) => <span key={id} style={{ display: "block" }}>
        <b>{role.label} · Move {role.move} · Armor {role.armor}</b><br />{id === "infantry" && `Attacking infantry can capture the ${target}. `}{matchup[id as keyof typeof matchup]}
      </span>)}</>,
      tip: <>Cross rivers at bridges. Woods grant {scenario.terrainTypes.woods.defenseStars} cover, ridges and the {target} grant {scenario.terrainTypes.ridge.defenseStars}. {mitigation}</>,
    },
    ...(scenario.resonance ? [{
      title: "Resonance Magic", image: battery,
      text: <>Neutral casters spend one shared Quartz. <b>Wait (Tune)</b> in place for a stronger cast that spends Tuning instead. Move + Wait never tunes. Passing preserves readiness.</>,
      tip: <>Infantry can shelter themselves or an adjacent ally after moving. A Ward absorbs extra damage on one roll, including retaliation. Stationary batteries can fracture cover. Losing {scenario.resonance.rules.scatterLossThreshold}+ Strength scatters casters. Wait in place to tune again, or complete an ordinary order to recover.</>,
    }] : []),
  ];
}

export function FieldGuide({ scenario }: { scenario: Scenario }) {
  const lessons = fieldLessons(scenario);
  const guide = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const lesson = lessons[step]!;
  return <>
    <button className="tool guide-trigger" onClick={() => { setStep(0); guide.current?.showModal(); }}
      aria-label="Field guide" title="Field guide"><Icon name="book" /><span>Field guide</span></button>
    <dialog ref={guide} className="field-dialog guide" aria-labelledby="guide-title" data-landscape={briefing(scenario).slug}>
      {lesson.image ? <img src={lesson.image} alt="" /> : <div className="guide-landscape" />}
      <button className="tool close-guide" aria-label="Close field guide" onClick={() => guide.current?.close()}><Icon name="close" /></button>
      <div className="dialog-body" aria-live="polite">
        <div className="eyebrow">Field guide &nbsp; / &nbsp; {step + 1} of {lessons.length}</div>
        <h2 id="guide-title">{lesson.title}</h2>
        <p>{lesson.text}</p><p>{lesson.tip}</p>
        <div className="control-buttons">
          <button className="action-button" disabled={!step} onClick={() => setStep(step - 1)}>Back</button>
          {step === lessons.length - 1
            ? <button className="action-button primary-action" onClick={() => guide.current?.close()}>Return to board</button>
            : <button className="action-button primary-action" onClick={() => setStep(step + 1)}>Next <Icon name="turn" /></button>}
        </div>
      </div>
    </dialog>
  </>;
}
