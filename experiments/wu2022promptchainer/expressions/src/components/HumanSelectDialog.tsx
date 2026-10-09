// P11 [human select]: the run pauses here until the user picks one item from the collection.
import { useSyncExternalStore } from "react";
import { humanSelectBus } from "../api";
import { useStore } from "../state/store";
import { ValueView } from "./ValueView";

export function HumanSelectDialog() {
  const pending = useSyncExternalStore(humanSelectBus.subscribe, humanSelectBus.get);
  const label = useStore((s) => s.chain.nodes.find((n) => n.id === pending?.nodeId)?.data.label);
  if (!pending) return null;
  return (
    <div className="modal-back">
      <div className="modal">
        <h3>Choose one · {label}</h3>
        <p className="hint">The chain is paused. Pick the item to continue with.</p>
        <div className="choices">
          {pending.items.map((it, i) => (
            <button key={i} className="choice" onClick={() => humanSelectBus.choose(it)}>
              <span className="muted">Option {i + 1}</span>
              <ValueView value={it} />
            </button>
          ))}
        </div>
        <button onClick={() => humanSelectBus.cancel()}>Cancel run step</button>
      </div>
    </div>
  );
}
