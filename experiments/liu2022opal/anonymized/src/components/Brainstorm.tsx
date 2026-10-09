// Processes 1–7 and 17.
import { useState } from 'react';
import { api } from '../api.ts';
import { useStore, type KeywordList } from '../store.ts';
import { composeCombos, composeWithModifiers } from '../lib/compose.ts';
import { activeModifiers, CheckList, ErrorText, GenerateButton, ModifierEditor, Spinner, useAsync } from './common.tsx';

const SAMPLE = `City council approves plan to turn abandoned rail yard into community gardens

After a decade of debate, the council voted 7-2 on Tuesday to convert the 40-acre rail yard on the east side into a network of community gardens, orchards and a solar-powered greenhouse. Residents who have tended guerrilla plots between the rusting tracks for years say the decision finally recognises what neighbours built themselves. Critics worry about soil contamination and the cost of cleanup.`;

const COLUMNS: { list: KeywordList; title: string; process: string; expandKind?: 'subject' | 'tone' }[] = [
  { list: 'subjects', title: 'Subjects', process: 'P4 · Subjects', expandKind: 'subject' },
  { list: 'tones', title: 'Tones', process: 'P5 · Tones', expandKind: 'tone' },
  { list: 'subjectExpansions', title: 'More subjects', process: 'P6 · More subjects' },
  { list: 'toneExpansions', title: 'More tones', process: 'P7 · More tones' },
];

export function Brainstorm() {
  const s = useStore();
  const kw = useAsync();
  const combos = composeCombos(
    s.checked.subjects,
    s.checked.tones,
    s.checked.subjectExpansions,
    s.checked.toneExpansions,
  ); // r29 (process 17)

  return (
    <div className="panel">
      <section>
        <h3>Source text</h3>
        <textarea
          rows={7}
          value={s.source}
          placeholder="Paste an article, brief or story you want to illustrate…"
          onChange={(e) => s.setSource(e.target.value)}
        />
        <div className="row">
          <button
            className="primary"
            disabled={!s.source.trim() || kw.busy}
            onClick={() => kw.run(async () => s.setKeywords(await api.keywords(s.source)))}
          >
            {kw.busy ? <Spinner /> : null} {s.subjects.length ? 'Brainstorm again' : 'Brainstorm keywords'}
          </button>
          {!s.source && (
            <button className="link" onClick={() => s.setSource(SAMPLE)}>
              use sample text
            </button>
          )}
        </div>
        <ErrorText error={kw.error} />
      </section>

      {s.subjects.length > 0 && (
        <>
          <section>
            <h3>Prompt modifiers</h3>
            <p className="hint">Active modifiers are combined with every checked keyword when you generate.</p>
            <ModifierEditor />
          </section>
          <div className="columns">
            {COLUMNS.map((c) => (
              <KeywordColumn key={c.list} {...c} modifiers={activeModifiers(s.modifiers)} />
            ))}
          </div>
          <section>
            <h3>Keyword combinations</h3>
            <p className="hint">
              Composed from everything checked above (checked subjects × checked tones). Use them in the Styles tab.
            </p>
            {combos.length ? (
              <ul className="combos">
                {combos.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            ) : (
              <p className="empty">Check some keywords to compose combinations.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function KeywordColumn({
  list,
  title,
  process,
  expandKind,
  modifiers,
}: {
  list: KeywordList;
  title: string;
  process: string;
  expandKind?: 'subject' | 'tone';
  modifiers: string[];
}) {
  const items = useStore((s) => s[list]);
  const checked = useStore((s) => s.checked[list]);
  const toggle = useStore((s) => s.toggleChecked);
  const clear = useStore((s) => s.clearChecked);
  const addExpansions = useStore((s) => s.addExpansions);
  const [expanding, setExpanding] = useState<string | null>(null); // r4 / r6
  const [error, setError] = useState<string | null>(null);

  const expand = async (keyword: string) => {
    if (!expandKind) return;
    setExpanding(keyword);
    setError(null);
    try {
      const { items } = await api.expand(keyword, expandKind);
      addExpansions(expandKind === 'subject' ? 'subjectExpansions' : 'toneExpansions', items);
    } catch (e: any) {
      setError(String(e?.message ?? e));
    } finally {
      setExpanding(null);
    }
  };

  return (
    <div className="column">
      <div className="column-head">
        <h4>{title}</h4>
        {checked.length > 0 && (
          <button className="link" onClick={() => clear(list)}>
            clear
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="empty">{expandKind ? 'No keywords yet.' : 'Use ⤷ on a keyword to expand it.'}</p>
      ) : (
        <CheckList
          items={items}
          checked={checked}
          onToggle={(k) => toggle(list, k)}
          render={
            expandKind
              ? (k) => (
                  <button
                    className="icon"
                    title={`Expand "${k}" into related ${expandKind}s`}
                    disabled={!!expanding}
                    onClick={() => expand(k)}
                  >
                    {expanding === k ? <Spinner /> : '⤷'}
                  </button>
                )
              : undefined
          }
        />
      )}
      <ErrorText error={error} />
      <GenerateButton prompts={composeWithModifiers(checked, modifiers)} source={process} />
    </div>
  );
}
