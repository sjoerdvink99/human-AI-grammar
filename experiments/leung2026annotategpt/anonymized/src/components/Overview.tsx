// Process 6: [tool translate] r6* + r16* + r17* -> r26 (overview bar); [human select] -> r27; [tool translate] -> r28 (via onJump)
import type { AIAnnotation, DocModel, InkGroup, Rect } from '../types';

interface Props {
  doc: DocModel;
  groups: InkGroup[];
  ai: AIAnnotation[];
  showRejected: boolean;
  viewport: { top: number; height: number }; // fractions 0..1
  onJump: (target: { page: number; rect: Rect | null; frac?: number; aiId?: string; groupId?: string }) => void;
}

export function Overview({ doc, groups, ai, showRejected, viewport, onJump }: Props) {
  const total = doc.pages.reduce((s, p) => s + p.height, 0);
  const offsets: Record<number, number> = {};
  let acc = 0;
  for (const p of doc.pages) {
    offsets[p.page] = acc;
    acc += p.height;
  }
  const frac = (page: number, y: number) => ((offsets[page] ?? 0) + y) / total;

  return (
    <div
      className="overview"
      title="Overview of all marks — click to jump"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const f = (e.clientY - r.top) / r.height;
        onJump({ page: 0, rect: null, frac: f }); // r27 = a position
      }}
    >
      {doc.pages.slice(1).map((p) => (
        <div key={p.page} className="ov-page-sep" style={{ top: `${frac(p.page, 0) * 100}%` }} />
      ))}
      <div className="ov-viewport" style={{ top: `${viewport.top * 100}%`, height: `${viewport.height * 100}%` }} />
      {groups.map((g) => (
        <button
          key={g.id}
          className="ov-mark ov-user"
          style={{ top: `${frac(g.page, g.bbox.y) * 100}%` }}
          title="Your annotation"
          onClick={(e) => {
            e.stopPropagation();
            onJump({ page: g.page, rect: g.bbox, groupId: g.id }); // r27 = this mark
          }}
        />
      ))}
      {ai
        .filter((a) => showRejected || a.status !== 'rejected')
        .map((a) => (
          <button
            key={a.id}
            className={`ov-mark ov-ai ov-${a.status}`}
            style={{ top: `${frac(a.page, a.rects[0]?.y ?? 0) * 100}%` }}
            title={`AI (${a.status}): ${a.quote}`}
            onClick={(e) => {
              e.stopPropagation();
              onJump({ page: a.page, rect: a.rects[0] ?? null, aiId: a.id });
            }}
          />
        ))}
    </div>
  );
}
