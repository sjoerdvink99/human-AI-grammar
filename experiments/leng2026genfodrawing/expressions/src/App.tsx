import { useState } from 'react';
import { ContourPanel, RefinePanel, VariantsPanel } from './panels/SidePanels';
import { AssociateStage } from './stages/AssociateStage';
import { DescribeStage } from './stages/DescribeStage';
import { DrawStage } from './stages/DrawStage';
import { LayoutStage } from './stages/LayoutStage';
import { PhotoStage } from './stages/PhotoStage';
import { ReferencesStage } from './stages/ReferencesStage';
import { StyleStage } from './stages/StyleStage';
import { STAGES, useStore } from './store';

const STAGE_VIEWS = [PhotoStage, AssociateStage, DescribeStage, LayoutStage, StyleStage, ReferencesStage, DrawStage];
const SIDE = { variants: 'Association variants', refine: 'Refine elements', contour: 'Contour sketch' } as const;
type Side = keyof typeof SIDE;

export default function App() {
  const s = useStore();
  const [side, setSide] = useState<Side | null>(null);
  // a stage is reachable when the representations it starts from exist
  const reachable = [
    true, !!s.foundObject, !!s.association, !!s.description, !!s.layout, s.rounds.length > 0, !!s.drawingReference,
  ];
  const sideEnabled: Record<Side, boolean> = { variants: !!s.association, refine: !!s.description, contour: !!s.foundObject };
  const View = STAGE_VIEWS[s.stage];

  return (
    <div className={`app ${side ? 'with-side' : ''}`}>
      <nav className="stepper">
        <h1>Found&nbsp;Object<br /><small>drawing studio</small></h1>
        <ol>
          {STAGES.map((name, i) => (
            <li key={name}>
              <button className={i === s.stage ? 'on' : ''} disabled={!reachable[i]} onClick={() => s.set({ stage: i })}>
                <span className="num">{i + 1}</span> {name}
              </button>
            </li>
          ))}
        </ol>
        <div className="side-toggles">
          {(Object.keys(SIDE) as Side[]).map((k) => (
            <button key={k} disabled={!sideEnabled[k]} className={side === k ? 'on' : ''} onClick={() => setSide(side === k ? null : k)}>{SIDE[k]}</button>
          ))}
        </div>
        {s.foundObject && (
          <div className="mini">
            <img src={s.foundObject.dataUrl} alt="" />
            <span>{s.foundObject.label}{s.association ? ` → ${s.association.concept}` : ''}</span>
          </div>
        )}
      </nav>
      <main><View /></main>
      {side && (
        <aside className="sidepanel">
          <header><h3>{SIDE[side]}</h3><button onClick={() => setSide(null)} aria-label="close">×</button></header>
          {side === 'variants' && <VariantsPanel />}
          {side === 'refine' && <RefinePanel />}
          {side === 'contour' && <ContourPanel />}
        </aside>
      )}
    </div>
  );
}
