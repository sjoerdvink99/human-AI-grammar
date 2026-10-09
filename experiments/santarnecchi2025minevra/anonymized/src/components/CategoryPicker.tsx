import { CATEGORIES, type Category } from '../../shared/types';

const ICONS: Record<Category, string> = {
  furniture: '🪑',
  plant: '🪴',
  lighting: '💡',
  decoration: '🖼',
  appliance: '🔌',
  animal: '🐈',
  vehicle: '🚲',
  other: '📦',
};

/** r3 — artifact categorical: the object category, picked with toggle buttons. */
export function CategoryPicker({ value, onChange }: { value: Category; onChange: (c: Category) => void }) {
  return (
    <section className="card">
      <h2>
        <span className="step">2</span> Category
      </h2>
      <div className="chips" role="radiogroup">
        {CATEGORIES.map((c) => (
          <button key={c} role="radio" aria-checked={value === c} className={`chip ${value === c ? 'active' : ''}`} onClick={() => onChange(c)}>
            {ICONS[c]} {c}
          </button>
        ))}
      </div>
    </section>
  );
}
