import type { DescriptionStyle, DescriptionVersion } from '../../../shared/types';

/**
 * Process 2: descriptive_description + creative_description -> [human_1 select] -> description_style.
 * Both descriptions are shown side by side; picking one is done on the descriptions themselves.
 */
export function StyleSelector(props: {
  version: DescriptionVersion;
  previous?: DescriptionVersion;
  selected: DescriptionStyle | null;
  onSelect: (s: DescriptionStyle) => void;
}) {
  const cards: { style: DescriptionStyle; label: string; hint: string; text: string; before?: string }[] = [
    {
      style: 'descriptive',
      label: 'Descriptive',
      hint: 'Objective: what is visible',
      text: props.version.descriptive_description,
      before: props.previous?.descriptive_description,
    },
    {
      style: 'creative',
      label: 'Creative',
      hint: 'Interpretive: mood and meaning',
      text: props.version.creative_description,
      before: props.previous?.creative_description,
    },
  ];
  return (
    <div className="style-selector" role="radiogroup" aria-label="Description style">
      {cards.map((c) => {
        const on = props.selected === c.style;
        return (
          <article key={c.style} className={`card description ${on ? 'selected' : ''}`}>
            <header>
              <div>
                <h3>{c.label}</h3>
                <small className="muted">{c.hint}</small>
              </div>
              <button role="radio" aria-checked={on} className={on ? 'primary' : 'secondary'} onClick={() => props.onSelect(c.style)}>
                {on ? '✓ Selected' : 'Use this style'}
              </button>
            </header>
            <p>{c.text}</p>
            {c.before && (
              <details>
                <summary>Before the revision</summary>
                <p className="muted">{c.before}</p>
              </details>
            )}
            <button className="link" onClick={() => navigator.clipboard?.writeText(c.text)}>
              Copy text
            </button>
          </article>
        );
      })}
    </div>
  );
}
