// Presentation of tutorial_1 (artifact multimodal): objects gallery, dependency graph, step cards.
import { useState } from 'react';
import type { Tutorial } from './types';
import { graphSvg } from './lib/tutorial';
import { formatTime } from './lib/transcript';
import { playRange } from './player';

export function TutorialView({ t }: { t: Tutorial }) {
  const [focusObj, setFocusObj] = useState<string | null>(null);
  const obj = new Map(t.objects.map((o) => [o.id, o]));
  return (
    <article className="tutorial">
      <h1>{t.title}</h1>
      <h3>What you need</h3>
      <div className="objs">
        {t.objects.map((o) => (
          <figure key={o.id} className={'obj' + (focusObj === o.id ? ' selected' : '')} onClick={() => setFocusObj(focusObj === o.id ? null : o.id)}>
            {o.image ? <img src={o.image} alt={o.name} /> : <div className="noimg" />}
            <figcaption>{o.name}<small>{o.usedIn.length ? `steps ${o.usedIn.join(', ')}` : 'not linked'}</small></figcaption>
          </figure>
        ))}
      </div>
      <h3>How the steps depend on each other</h3>
      <div className="graph-wrap" dangerouslySetInnerHTML={{ __html: graphSvg(t) }} />
      <h3>Steps</h3>
      {t.steps.map((s) => (
        <section key={s.id} id={`step-${s.number}`} className={'tstep' + (focusObj && s.objectIds.includes(focusObj) ? ' highlight' : '') + (focusObj && !s.objectIds.includes(focusObj) ? ' dim' : '')}>
          <div className="thumb">
            {s.thumbnail ? <img src={s.thumbnail} alt="" /> : <div className="noimg" />}
            <button className="tiny" onClick={() => playRange(s.start, s.end)}>▶ {formatTime(s.start)}–{formatTime(s.end)}</button>
          </div>
          <div>
            <h4><span className="n">{s.number}</span> {s.description}</h4>
            <p className="muted small">{s.dependsOn.length ? <>After step {s.dependsOn.map((d, i) => <span key={d}>{i ? ', ' : ''}<a href={`#step-${d}`}>{d}</a></span>)}</> : 'Can start right away'}</p>
            <div className="chips">
              {s.objectIds.map((id) => obj.get(id)).filter(Boolean).map((o) => (
                <span key={o!.id} className="chip">{o!.image && <img src={o!.image} alt="" />}{o!.name}</span>
              ))}
            </div>
          </div>
        </section>
      ))}
    </article>
  );
}
