import type { Page } from '../types';

/** Renders the visual half of a multimodal page (r1/r5/r19). */
export function Scene({ page, height = 180 }: { page: Page; height?: number }) {
  const { sky, ground, actors } = page.scene;
  const step = 400 / (actors.length + 1);
  return (
    <svg viewBox="0 0 400 200" width="100%" height={height} role="img" aria-label="illustration" style={{ borderRadius: 10, display: 'block' }}>
      <rect width="400" height="200" fill={sky} />
      <ellipse cx="200" cy="215" rx="300" ry="70" fill={ground} />
      {actors.map((a, i) => (
        <text key={i} x={step * (i + 1)} y={i % 2 ? 140 : 125} fontSize="52" textAnchor="middle">
          {a}
        </text>
      ))}
    </svg>
  );
}

/** A page: illustration + text. */
export function PageView({ page, index }: { page: Page; index: number }) {
  return (
    <div className="page">
      <Scene page={page} />
      <p className="page-text">
        <span className="page-num">p.{index + 1}</span> {page.text}
      </p>
    </div>
  );
}
