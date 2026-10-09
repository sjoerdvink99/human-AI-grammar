import type { TitleCandidate } from '../../../shared/types';

// title_candidates_1* -> [human select] -> title_choice_1 (process 3)
const SOURCE_LABEL: Record<TitleCandidate['source'], string> = {
  markdown: 'from markdown',
  t5: 'text-to-text model',
  gnn: 'code-documentation model',
  template: 'template',
};

export default function TitleChooser({
  candidates,
  current,
  highlight,
  onPick,
}: {
  candidates: TitleCandidate[];
  current: string;
  highlight: boolean;
  onPick: (text: string) => void;
}) {
  return (
    <div className={`title-chooser ${highlight ? 'highlight' : ''}`}>
      <span className="label">Suggested titles</span>
      <div className="chips">
        {candidates.map((c) => (
          <button key={c.text} className={`chip ${c.text === current ? 'on' : ''}`} onClick={() => onPick(c.text)} title={SOURCE_LABEL[c.source]}>
            {c.text}
            <small>{SOURCE_LABEL[c.source]}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
