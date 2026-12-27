import { useEffect, useRef } from "react";
import { Icon } from "./Insignia";

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

const SHORTCUTS: readonly { readonly keys: string; readonly label: string }[] = [
  { keys: "Tab / Shift + Tab", label: "Move focus across regiments, reachable hexes, and controls" },
  { keys: "Enter / Space", label: "Select a regiment, preview a destination, or activate a button" },
  { keys: "Esc", label: "Cancel move preview, skip playback, exit Replay Theater, or close a dialog" },
  { keys: "T", label: "Toggle the enemy threat overlay (melee and battery danger hexes)" },
  { keys: "C", label: "Open or close the Tactical Codex & live mitigation calculator" },
  { keys: "?", label: "Open or close this keyboard controls quick reference" },
  { keys: "← / → / Home / End", label: "Scrub orders backward, forward, or to ends in Replay Theater" },
];

export function KeyboardHelp() {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "?" || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableElement(event.target)) return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (dialog.open) {
        event.preventDefault();
        dialog.close();
        return;
      }
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      dialog.showModal();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return <>
    <button
      type="button"
      className="tool"
      data-testid="keyboard-help-btn"
      aria-label="Keyboard controls"
      title="Keyboard controls (?)"
      onClick={() => dialogRef.current?.showModal()}
    >
      <Icon name="keyboard" />
    </button>
    <dialog
      ref={dialogRef}
      className="field-dialog keyboard-help-dialog"
      data-testid="keyboard-help-dialog"
      aria-labelledby="keyboard-help-title"
    >
      <button
        type="button"
        className="tool close-guide"
        aria-label="Close keyboard controls"
        onClick={() => dialogRef.current?.close()}
      >
        <Icon name="close" />
      </button>
      <div className="dialog-body">
        <div className="eyebrow">Controls &nbsp; / &nbsp; Accessibility</div>
        <h2 id="keyboard-help-title">Keyboard controls</h2>
        <p className="field-help">Every board order, threat toggle, and replay scrub works with keyboard or pointer.</p>
        <dl className="shortcut-list">
          {SHORTCUTS.map((entry) => (
            <div key={entry.keys} className="shortcut-row">
              <dt><kbd>{entry.keys}</kbd></dt>
              <dd>{entry.label}</dd>
            </div>
          ))}
        </dl>
        <div className="control-buttons">
          <button
            type="button"
            className="action-button primary-action"
            onClick={() => dialogRef.current?.close()}
          >
            Return to board
          </button>
        </div>
      </div>
    </dialog>
  </>;
}
