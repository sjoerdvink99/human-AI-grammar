// human specify: framework (categorical)
import { FRAMEWORKS, FRAMEWORK_INFO, type Framework } from "../../../shared/types.ts";
import { MiniDiagram } from "./MiniDiagram.tsx";

export function FrameworkPicker({ value, onChange }: { value: Framework; onChange: (f: Framework) => void }) {
  return (
    <div className="framework-picker" role="radiogroup" aria-label="Narrative framework">
      {FRAMEWORKS.map((f) => {
        const info = FRAMEWORK_INFO[f];
        const n = Math.max(3, info.minClusters);
        return (
          <button key={f} role="radio" aria-checked={value === f} className={`fw-card ${value === f ? "on" : ""}`} onClick={() => onChange(f)}>
            <MiniDiagram framework={f} labels={Array.from({ length: n }, () => "")} height={56} />
            <strong>{info.label}</strong>
            <span>{info.blurb}</span>
          </button>
        );
      })}
    </div>
  );
}
