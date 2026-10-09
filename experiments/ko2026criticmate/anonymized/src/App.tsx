import { ContextPanel } from "./components/ContextPanel";
import { STAGES, emptySession, reachable, useSession } from "./state";
import { SetupStage } from "./stages/SetupStage";
import { DraftsStage, ElementsStage, FactsStage, InsightsStage } from "./stages/AuthorStages";
import { CriteriaStage } from "./stages/CriteriaStage";
import { FinalStage, GroundingStage, ScoresStage } from "./stages/EvaluatorStages";
import type { StageProps } from "./stages/types";

const VIEWS = [SetupStage, ElementsStage, FactsStage, InsightsStage, DraftsStage, CriteriaStage, ScoresStage, GroundingStage, FinalStage];

export default function App() {
  const [s, setS] = useSession();
  const max = Math.max(reachable(s), s.stage);
  const props: StageProps = {
    s,
    set: (fn) => setS((x) => fn(x)),
    goTo: (stage) => setS((x) => ({ ...x, stage })),
  };
  const View = VIEWS[s.stage];

  return (
    <div className="app">
      <header>
        <h1>System X <small>image description studio</small></h1>
        <button className="secondary small" onClick={() => confirm("Start a new session? Current work is discarded.") && setS(emptySession())}>
          New session
        </button>
      </header>
      <div className={`layout ${s.stage === 8 ? "wide" : ""}`}>
        <nav className="rail">
          <div className="rail-group">Author · model_1</div>
          {STAGES.map((st, i) => (
            <div key={st.key}>
              {i === 5 && <div className="rail-group">Evaluator · model_2</div>}
              <button
                className={`rail-item ${i === s.stage ? "active" : ""}`}
                disabled={i > max}
                onClick={() => props.goTo(i)}
              >
                <span className="num">{i + 1}</span>
                <span>{st.title}<br /><small>{st.reps}</small></span>
              </button>
            </div>
          ))}
        </nav>
        <main><View {...props} /></main>
        <ContextPanel s={s} stage={s.stage} />
      </div>
    </div>
  );
}
