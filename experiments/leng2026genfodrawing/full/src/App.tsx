import { useReducer } from 'react';
import { initialState, reducer, STAGES, stageReachable, StoreContext, type StageKey } from './state.ts';
import { PhotoStep } from './steps/PhotoStep.tsx';
import { AssociationStep } from './steps/AssociationStep.tsx';
import { DescriptionStep } from './steps/DescriptionStep.tsx';
import { SketchStep } from './steps/SketchStep.tsx';
import { GenerateStep } from './steps/GenerateStep.tsx';
import { DrawStep } from './steps/DrawStep.tsx';

export function App() {
  const [s, dispatch] = useReducer(reducer, initialState);
  const patch = (p: Partial<typeof s>) => dispatch({ type: 'patch', patch: p });
  const go = (stage: StageKey) => patch({ stage });
  const idx = STAGES.findIndex((x) => x.key === s.stage);
  const next = () => go(STAGES[Math.min(idx + 1, STAGES.length - 1)].key);

  return (
    <StoreContext.Provider value={{ s, patch }}>
      <div className="app">
        <nav className="rail">
          <h1>
            Found<span>·</span>Object
            <small>drawing assistant</small>
          </h1>
          <ol>
            {STAGES.map((st, i) => (
              <li key={st.key}>
                <button className={st.key === s.stage ? 'on' : ''} disabled={!stageReachable(s, st.key)} onClick={() => go(st.key)}>
                  <span className="num">{i + 1}</span> {st.title}
                </button>
              </li>
            ))}
          </ol>
          <button
            className="link small"
            onClick={() => confirm('Start over? Everything will be cleared.') && dispatch({ type: 'reset' })}
          >
            Start over
          </button>
        </nav>

        <main>
          <h2>{STAGES[idx].title}</h2>
          {s.stage === 'photo' && <PhotoStep next={next} />}
          {s.stage === 'ideas' && <AssociationStep next={next} />}
          {s.stage === 'description' && <DescriptionStep next={next} />}
          {s.stage === 'sketch' && <SketchStep next={next} />}
          {s.stage === 'generate' && <GenerateStep next={next} />}
          {s.stage === 'draw' && <DrawStep />}
        </main>

        <aside className="context">
          <h4>Your object</h4>
          {s.found_object ? <img className="obj" src={s.found_object} alt="found object" /> : <p className="muted small">none yet</p>}
          {s.association && (
            <>
              <h4>Idea</h4>
              <p>
                <strong>{s.association.subject}</strong>
                <br />
                <span className="muted small">object = {s.association.component}</span>
              </p>
            </>
          )}
          {s.description && (
            <>
              <h4>Description</h4>
              <p className="small">{s.description}</p>
            </>
          )}
          {s.chosen_elements.length > 0 && (
            <>
              <h4>Elements</h4>
              <div className="chips">
                {s.chosen_elements.map((e) => (
                  <span key={e} className="chip on small">
                    {e}
                  </span>
                ))}
              </div>
            </>
          )}
        </aside>
      </div>
    </StoreContext.Provider>
  );
}
