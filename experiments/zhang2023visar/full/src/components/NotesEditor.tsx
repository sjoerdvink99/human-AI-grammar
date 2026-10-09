// text: artifact language — the writer's planning text. Processes 1 and 2 start here.
import { useRef, useState } from "react";

interface Props {
  notes: string;
  setNotes: (s: string) => void;
  onRecommend: (argument: string) => void; // process 1: argument_1
  onAddGoal: (goal: string) => void; // process 2: user_goal_1
}

export function NotesEditor({ notes, setNotes, onRecommend, onAddGoal }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [selection, setSelection] = useState("");
  const [open, setOpen] = useState(true);

  // [human select] a span of the text
  const readSelection = () => {
    const el = ref.current;
    if (!el) return;
    setSelection(el.value.slice(el.selectionStart, el.selectionEnd).trim());
  };

  return (
    <div className="notes">
      <div className="section-head" onClick={() => setOpen(!open)}>
        <span>{open ? "▾" : "▸"} Text</span>
        <span className="hint">Write your ideas, then select an argument or a goal of your own.</span>
      </div>
      {open && (
        <>
          <textarea
            ref={ref}
            value={notes}
            placeholder="e.g. Cities should ban private cars from their centers. They make streets dangerous and noisy, and…"
            onChange={(e) => setNotes(e.target.value)}
            onSelect={readSelection}
            onMouseUp={readSelection}
            onKeyUp={readSelection}
          />
          <div className={`selection-bar ${selection ? "" : "disabled"}`}>
            <span className="sel-text">{selection ? `“${selection.slice(0, 80)}${selection.length > 80 ? "…" : ""}”` : "Select text to use it"}</span>
            <button disabled={!selection} onClick={() => onRecommend(selection)} title="Model recommends aspects and discussion points for this argument">
              ✦ Recommend goals
            </button>
            <button disabled={!selection} onClick={() => onAddGoal(selection)} title="Add this text as your own goal in the outline">
              + Add as my goal
            </button>
          </div>
        </>
      )}
    </div>
  );
}
