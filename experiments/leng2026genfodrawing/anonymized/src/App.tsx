import { useCallback, useState } from "react";
import { initialState, type AppState } from "./state.ts";
import { ProductStep } from "./steps/ProductStep.tsx";
import { ConceptStep } from "./steps/ConceptStep.tsx";
import { CopyStep } from "./steps/CopyStep.tsx";
import { LayoutStep } from "./steps/LayoutStep.tsx";
import { BackgroundStep } from "./steps/BackgroundStep.tsx";
import { FinishStep } from "./steps/FinishStep.tsx";

const STAGES = [
  { key: "product", label: "Product", sub: "photo → cut-out", C: ProductStep, ready: (_s: AppState) => true },
  { key: "concept", label: "Concept", sub: "brief → concept", C: ConceptStep, ready: (s: AppState) => !!s.productCutout },
  { key: "copy", label: "Copy", sub: "headline & lines", C: CopyStep, ready: (s: AppState) => !!s.concept },
  { key: "layout", label: "Layout", sub: "layout, sketch, style", C: LayoutStep, ready: (s: AppState) => !!s.copyLines },
  { key: "background", label: "Background", sub: "generate & choose", C: BackgroundStep, ready: (s: AppState) => !!s.bgPrompt },
  { key: "finish", label: "Finish", sub: "compose & export", C: FinishStep, ready: (s: AppState) => !!s.composedPoster },
] as const;

export default function App() {
  const [s, setS] = useState<AppState>(initialState);
  const [stage, setStage] = useState(0);
  const patch = useCallback((p: Partial<AppState>) => setS((prev) => ({ ...prev, ...p })), []);
  const Current = STAGES[stage].C;

  return (
    <div className="app">
      <aside>
        <h1>Poster Studio</h1>
        <p className="small muted">Product photo → advertising poster</p>
        <ol className="stages">
          {STAGES.map((st, i) => (
            <li key={st.key}>
              <button className={i === stage ? "on" : ""} disabled={!st.ready(s)} onClick={() => setStage(i)}>
                <span className="num">{i + 1}</span>
                <span><b>{st.label}</b><small>{st.sub}</small></span>
              </button>
            </li>
          ))}
        </ol>
        <button className="ghostbtn" onClick={() => { if (confirm("Start over? All work is lost.")) { setS(initialState); setStage(0); } }}>Start over</button>
      </aside>
      <main>
        <Current s={s} patch={patch} next={() => setStage((x) => Math.min(x + 1, STAGES.length - 1))} />
      </main>
    </div>
  );
}
