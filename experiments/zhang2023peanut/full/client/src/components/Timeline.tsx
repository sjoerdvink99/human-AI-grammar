import type { ProjectState } from '../state';
import { SOURCE_COLORS } from './FrameCanvas';

/** Frame strip showing keyframes, propagated frames, interval consistency and the suggested next keyframe. */
export function Timeline({ s, index, setIndex }: { s: ProjectState; index: number; setIndex: (i: number) => void }) {
  const n = s.project.frames.length;
  const kf = new Set(s.keyframeAnnotations.map((k) => k.frameIndex));
  return (
    <div className="timeline">
      <div className="tl-row cells" data-testid="timeline">
        {s.project.frames.map((f) => {
          const a = s.annotationByFrame.get(f.index);
          const pred = s.predictedByFrame.get(f.index);
          const color = a ? SOURCE_COLORS[a.source] : pred ? SOURCE_COLORS.predicted : undefined;
          return (
            <div
              key={f.index}
              className={`cell ${f.index === index ? 'cur' : ''} ${kf.has(f.index) ? 'kf' : ''} ${pred && !a ? 'pred' : ''} ${s.nextKeyframe === f.index ? 'next' : ''}`}
              style={{ background: color, width: `${100 / n}%` }}
              title={`#${f.index} ${f.time.toFixed(2)}s${a ? ` · ${a.sound} (${a.source})` : pred ? ` · predicted ${pred.sound}` : ''}`}
              onClick={() => setIndex(f.index)}
            />
          );
        })}
      </div>
      <div className="tl-row intervals">
        {s.intervals.map((iv) => (
          <div
            key={`${iv.from}-${iv.to}`}
            className={`iv ${iv.consistency}`}
            style={{ left: `${((iv.from + 0.5) / n) * 100}%`, width: `${((iv.to - iv.from) / n) * 100}%` }}
            title={`frames ${iv.from}–${iv.to}: ${iv.consistency}`}
          />
        ))}
      </div>
      <div className="legend">
        <span><i style={{ background: SOURCE_COLORS.keyframe }} />keyframe</span>
        <span><i style={{ background: SOURCE_COLORS.interpolated }} />interpolated</span>
        <span><i style={{ background: SOURCE_COLORS.predicted }} />predicted (unconfirmed)</span>
        <span><i style={{ background: SOURCE_COLORS['next-frame'] }} />next-frame confirmed</span>
        <span><i style={{ background: SOURCE_COLORS.edited }} />edited in review</span>
        <span><i className="nk" />suggested keyframe</span>
        <span><i className="ivc" />consistent interval</span>
        <span><i className="ivi" />inconsistent interval</span>
      </div>
    </div>
  );
}
