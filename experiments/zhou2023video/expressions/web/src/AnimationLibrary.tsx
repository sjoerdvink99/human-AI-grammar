// animation_library_1 browser.
import { useEffect, useRef, useState } from 'react';
import type { Animation } from '../../shared/animations';
import type { Meta } from './api';
import { drawAnimationPreview } from './figure';

export function AnimationCanvas({ anim, width = 180, height = 140 }: { anim: Animation; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const loop = () => {
      const ctx = ref.current?.getContext('2d');
      if (ctx) drawAnimationPreview(ctx, anim, (performance.now() - start) / 1000);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [anim]);
  return <canvas ref={ref} width={width} height={height} className="anim-canvas" />;
}

export function AnimationLibrary({ meta }: { meta: Meta }) {
  const [actionId, setActionId] = useState(meta.actions[0].id);
  const action = meta.actions.find((a) => a.id === actionId)!;
  const anims = meta.animations.filter((a) => a.actionId === actionId);
  return (
    <section>
      <div className="section-head">
        <h2>Animation library</h2>
        <p className="muted">Reference motions that tool_1 matches to a CMAS item and machine grade.</p>
      </div>
      <label className="field inline">
        CMAS item
        <select value={actionId} onChange={(e) => setActionId(e.target.value)}>
          {meta.actions.map((a) => <option key={a.id} value={a.id}>{a.number}. {a.name}</option>)}
        </select>
      </label>
      <div className="grid">
        {anims.map((a) => (
          <div key={a.id} className="card">
            <AnimationCanvas anim={a} />
            <div className="card-body">
              <strong>Grade {a.grade}</strong>
              <div className="muted small">{action.gradeDescriptions[a.grade]}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
