// version_records shown as a strip; ticking versions is the human select of process 9.
import type { VersionRecord } from "../../shared/types";
import { svgUrl } from "../lib/api";

const KIND: Record<VersionRecord["kind"], string> = {
  generate: "generated",
  regenerate: "edited prompt",
  attention: "attention",
  inpaint: "inpainted",
};

interface Props {
  versions: VersionRecord[];
  currentId: string | null;
  selected: string[];
  onToggle: (id: string) => void;
  onCompare: () => void;
  onClear: () => void;
}

export function VersionHistory({ versions, currentId, selected, onToggle, onCompare, onClear }: Props) {
  return (
    <section className="history">
      <div className="row between">
        <h2>Versions</h2>
        <div className="row">
          <button className="small" disabled={selected.length < 1} onClick={onCompare}>
            Compare {selected.length ? `(${selected.length})` : ""}
          </button>
          <button className="link" disabled={!versions.length} onClick={onClear}>clear history</button>
        </div>
      </div>
      <div className="strip">
        {versions.length === 0 && <div className="muted">Every generated or refined image is recorded here.</div>}
        {versions.map((v) => (
          <label key={v.id} className={`version ${v.id === currentId ? "current" : ""} ${selected.includes(v.id) ? "picked" : ""}`} title={v.prompt}>
            <img src={svgUrl(v.svg)} alt={`version ${v.index}`} />
            <span className="vlabel">
              <input type="checkbox" checked={selected.includes(v.id)} onChange={() => onToggle(v.id)} />#{v.index} {KIND[v.kind]}
            </span>
          </label>
        ))}
      </div>
    </section>
  );
}
