import type { PuzzleSession, TacticalPuzzle } from "../engine/puzzles";
import { tacticalPuzzles } from "../engine/puzzles";
import { Icon } from "./Insignia";
import type { PuzzleCompletionRecord } from "./puzzleStorage";

interface PuzzleBriefingCardProps {
  session: PuzzleSession;
  completion: PuzzleCompletionRecord | null;
  onReset: () => void;
  onSelectPuzzle: (puzzle: TacticalPuzzle) => void;
}

export function PuzzleBriefingCard({
  session,
  completion,
  onReset,
  onSelectPuzzle,
}: PuzzleBriefingCardProps) {
  const { puzzle, status, message, playerOrders } = session;
  const currentIndex = tacticalPuzzles.findIndex((entry) => entry.id === puzzle.id);
  const nextPuzzle =
    currentIndex >= 0 && currentIndex + 1 < tacticalPuzzles.length
      ? tacticalPuzzles[currentIndex + 1]!
      : null;

  return (
    <section
      className="field-card puzzle-briefing"
      aria-labelledby="puzzle-briefing-heading"
      data-testid="puzzle-briefing"
      data-status={status}
    >
      <div className="eyebrow">
        Drill {puzzle.number} of {tacticalPuzzles.length} · {puzzle.mechanicTag}
      </div>
      <h2 id="puzzle-briefing-heading">
        <Icon name="target" /> {puzzle.title}
      </h2>
      <p className="field-help">{puzzle.briefing}</p>
      <p className="puzzle-goal" data-testid="puzzle-goal">
        <strong>Objective:</strong> {puzzle.goalLabel}
      </p>
      <div
        className={`puzzle-status-banner puzzle-status-${status}`}
        data-testid="puzzle-status"
        data-status={status}
        role="status"
        aria-live="polite"
      >
        <strong>
          {status === "solved"
            ? `Drill solved (${playerOrders} ${playerOrders === 1 ? "order" : "orders"})`
            : status === "failed"
              ? "Drill failed"
              : "In progress"}
        </strong>
        <span>{message}</span>
        {completion && (
          <small data-testid="puzzle-best-orders">
            Best: {completion.bestOrders} {completion.bestOrders === 1 ? "order" : "orders"}
          </small>
        )}
      </div>
      <details className="puzzle-hint" data-testid="puzzle-hint">
        <summary>Tactical hint</summary>
        <p>{puzzle.hint}</p>
      </details>
      <div className="control-buttons">
        <button
          type="button"
          className={`action-button ${status === "failed" ? "primary-action" : ""}`}
          data-testid="puzzle-reset-btn"
          onClick={onReset}
        >
          <Icon name="restart" /> {status === "in_progress" ? "Reset drill" : "Retry drill"}
        </button>
        {nextPuzzle && (
          <button
            type="button"
            className={`action-button ${status === "solved" ? "primary-action" : ""}`}
            data-testid="puzzle-next-btn"
            onClick={() => onSelectPuzzle(nextPuzzle)}
          >
            Next · {nextPuzzle.title}
          </button>
        )}
      </div>
    </section>
  );
}
