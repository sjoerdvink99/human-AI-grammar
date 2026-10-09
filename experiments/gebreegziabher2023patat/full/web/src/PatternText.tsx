// Renders a pattern (formal medium) as syntax-highlighted element chips.
import type { ElementT, Pattern } from './types';

const TITLES: Record<ElementT['t'], string> = {
  word: 'exact word',
  lemma: 'any form of this word',
  soft: 'this word or a synonym (soft match) — click to edit',
  pos: 'part of speech',
  ent: 'entity type',
  wild: 'gap of up to 3 words',
};

export function elementLabel(e: ElementT) {
  switch (e.t) {
    case 'lemma': return `[${e.v}]`;
    case 'soft': return `(${e.v})`;
    case 'pos': return `$${e.v}`;
    case 'ent': return `#${e.v}`;
    case 'wild': return '*';
    default: return e.v;
  }
}

export function PatternText({ pattern, onSoftClick }: { pattern: Pattern; onSoftClick?: (anchor: string) => void }) {
  return (
    <span className="pattern">
      {pattern.elements.map((e, i) => (
        <span key={i}>
          {i > 0 && <span className="plus">+</span>}
          <span
            className={`el el-${e.t} ${e.t === 'soft' && onSoftClick ? 'clickable' : ''}`}
            title={TITLES[e.t]}
            onClick={e.t === 'soft' && onSoftClick ? (ev) => { ev.stopPropagation(); onSoftClick(e.v); } : undefined}
          >
            {elementLabel(e)}
          </span>
        </span>
      ))}
    </span>
  );
}
