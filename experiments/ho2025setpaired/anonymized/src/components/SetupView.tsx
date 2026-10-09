import { useState } from 'react';
import type { Library } from '../api';
import type { Book, GenerationSettings } from '../types';
import { Scene } from './Scene';

interface Props {
  library: Library;
  book: Book | null; // r5
  onSelectBook: (b: Book) => void; // P1 [human_1 select]
  guidelines: string; // r4
  onGuidelines: (g: string) => void;
  settings: GenerationSettings; // r6
  onSettings: (s: GenerationSettings) => void; // P1 [human_1 specify]
  onGenerate: () => void;
  busy: string | null;
}

/** Process 1: choose a book, specify settings, generate questions. */
export function SetupView({ library, book, onSelectBook, guidelines, onGuidelines, settings, onSettings, onGenerate, busy }: Props) {
  const [showLibrary, setShowLibrary] = useState(false);
  return (
    <div className="setup">
      <section>
        <h2>1. Choose a book</h2>
        <div className="gallery">
          {library.books.map((b) => (
            <button key={b.id} className={`book-card ${book?.id === b.id ? 'selected' : ''}`} onClick={() => onSelectBook(b)}>
              <Scene page={b.pages[0]} height={110} />
              <strong>{b.title}</strong>
              <span className="muted">Ages {b.ageRange} · {b.pages.length} pages</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2>2. Tell us about the reader</h2>
        <div className="form-row">
          <label>
            Child's age
            <input type="number" min={2} max={10} value={settings.childAge} onChange={(e) => onSettings({ ...settings, childAge: Number(e.target.value) })} />
          </label>
          <label>
            Number of questions
            <input type="number" min={1} max={10} value={settings.numQuestions} onChange={(e) => onSettings({ ...settings, numQuestions: Number(e.target.value) })} />
          </label>
        </div>
        <label className="block">
          Anything to focus on? (optional)
          <input type="text" placeholder="e.g. naming feelings, new words, kindness" value={settings.focus} onChange={(e) => onSettings({ ...settings, focus: e.target.value })} />
        </label>
      </section>

      <section>
        <button className="link" onClick={() => setShowLibrary(!showLibrary)}>
          {showLibrary ? '▾' : '▸'} Question guidelines, types and examples
        </button>
        {showLibrary && (
          <div className="library">
            <label className="block">
              Guidelines the model follows
              <textarea rows={7} value={guidelines} onChange={(e) => onGuidelines(e.target.value)} />
            </label>
            <div className="two-col">
              <div>
                <h4>Question types</h4>
                <ul>
                  {library.questionTypes.map((t) => (
                    <li key={t.id}><strong>{t.name}</strong> — {t.description}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h4>Example questions</h4>
                <ul>
                  {library.exemplars.map((e, i) => (
                    <li key={i}><em>{e.type}</em>: {e.question} <span className="muted">({e.answer})</span></li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </section>

      <div className="actions">
        <button className="primary" disabled={!book || !!busy} onClick={onGenerate}>
          {busy ?? 'Generate questions'}
        </button>
      </div>
    </div>
  );
}
