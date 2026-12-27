import { useMemo, useState, type KeyboardEvent } from "react";
import { computeMatchAnalyticsFromSteps } from "../engine/analytics";
import type { ReplayStep } from "../engine/replay";
import type { Scenario } from "../engine/types";
import { MatchAnalyticsView } from "./MatchAnalytics";
import { eventText, sideName } from "./MatchPanels";

export function ReplayTheater({
  scenario,
  steps,
  index,
  playing,
  onSeek,
  onTogglePlay,
  onExit,
}: {
  scenario: Scenario;
  steps: readonly ReplayStep[];
  index: number;
  playing: boolean;
  onSeek: (nextIndex: number) => void;
  onTogglePlay: () => void;
  onExit: () => void;
}) {
  const [showAnalytics, setShowAnalytics] = useState(false);
  const total = Math.max(0, steps.length - 1);
  const step = steps[index] ?? steps[0]!;
  const stepAnalytics = useMemo(
    () => (showAnalytics ? computeMatchAnalyticsFromSteps(scenario, steps, index) : null),
    [showAnalytics, scenario, steps, index],
  );

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      onSeek(Math.max(0, index - 1));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onSeek(Math.min(total, index + 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      onSeek(0);
    } else if (event.key === "End") {
      event.preventDefault();
      onSeek(total);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onExit();
    }
  }

  return (
    <section
      className="field-card replay-theater"
      data-testid="replay-theater"
      data-replay-step={index}
      data-replay-total={total}
      aria-label="Replay theater"
      onKeyDown={handleKeyDown}
    >
      <div className="replay-header">
        <div>
          <span className="eyebrow">Replay Theater · Read-Only Chronicle</span>
          <strong data-testid="replay-step-label">
            Order {index} / {total} · Round {step.state.round} · {sideName(step.state.activeSide)}
          </strong>
        </div>
        <div className="replay-header-actions">
          <button
            type="button"
            className="action-button"
            data-testid="replay-analytics-btn"
            aria-pressed={showAnalytics}
            onClick={() => setShowAnalytics((open) => !open)}
          >
            {showAnalytics ? "Hide analytics" : "Analytics"}
          </button>
          <button
            type="button"
            className="action-button"
            data-testid="replay-exit-btn"
            onClick={onExit}
          >
            Exit replay
          </button>
        </div>
      </div>

      <div className="replay-scrubber-row">
        <div className="replay-buttons" role="group" aria-label="Replay playback controls">
          <button
            type="button"
            className="action-button"
            data-testid="replay-first-btn"
            aria-label="First order"
            disabled={index === 0}
            onClick={() => onSeek(0)}
          >
            First
          </button>
          <button
            type="button"
            className="action-button"
            data-testid="replay-prev-btn"
            aria-label="Previous order"
            disabled={index === 0}
            onClick={() => onSeek(Math.max(0, index - 1))}
          >
            Prev
          </button>
          <button
            type="button"
            className="action-button primary-action"
            data-testid="replay-play-btn"
            aria-label={playing ? "Pause replay" : "Play replay"}
            disabled={total === 0}
            onClick={onTogglePlay}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            className="action-button"
            data-testid="replay-next-btn"
            aria-label="Next order"
            disabled={index >= total}
            onClick={() => onSeek(Math.min(total, index + 1))}
          >
            Next
          </button>
          <button
            type="button"
            className="action-button"
            data-testid="replay-last-btn"
            aria-label="Last order"
            disabled={index >= total}
            onClick={() => onSeek(total)}
          >
            Last
          </button>
        </div>

        <input
          type="range"
          className="replay-range"
          data-testid="replay-scrubber"
          aria-label="Replay order scrubber"
          min={0}
          max={total}
          value={index}
          onChange={(event) => onSeek(Number(event.target.value))}
        />
      </div>

      <div className="replay-events" data-testid="replay-step-events" aria-live="polite">
        {step.events.length === 0 ? (
          <p className="field-help">Opening deployment before any orders were issued (Seed {step.state.seed}).</p>
        ) : (
          <ul className="service-deed-list">
            {step.events.map((event, idx) => (
              <li key={idx}>{eventText(scenario, event)}</li>
            ))}
          </ul>
        )}
      </div>

      {stepAnalytics && <MatchAnalyticsView analytics={stepAnalytics} compact />}
    </section>
  );
}
