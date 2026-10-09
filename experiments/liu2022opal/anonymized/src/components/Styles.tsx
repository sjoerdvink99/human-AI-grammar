// Processes 8 (library status), 9, 10, 11, 12, 13.
import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { useStore } from '../store.ts';
import { matchStyles } from '../lib/match.ts';
import { COMPOSITIONS, composeCombos, composeWithCompositions, composeWithStyles } from '../lib/compose.ts';
import type { StyleLibrary, StyleMatch } from '../../shared/types.ts';
import { CheckList, ErrorText, GenerateButton, Spinner, useAsync, VectorBars } from './common.tsx';

function useLibrary() {
  const [state, setState] = useState<{ library: StyleLibrary | null; building: boolean; error: string | null }>({
    library: null,
    building: false,
    error: null,
  });
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const s = await api.library();
        if (!alive) return;
        setState(s);
        if (s.building || (!s.library && !s.error)) timer = setTimeout(poll, 3000);
      } catch {
        timer = setTimeout(poll, 3000);
      }
    };
    poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [state.building]); // restart polling when a rebuild starts
  const rebuild = async () => setState(await api.rebuildLibrary());
  return { ...state, rebuild };
}

function ComboPicker({ combos, value, onChange }: { combos: string[]; value: string; onChange: (c: string) => void }) {
  if (!combos.length) return <p className="empty">Check keywords in the Brainstorm tab to compose keyword combinations.</p>;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— choose a keyword combination —</option>
      {combos.map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

function StyleList({ matches, checked, onToggle }: { matches: StyleMatch[]; checked: string[]; onToggle: (n: string) => void }) {
  const byName = new Map(matches.map((m) => [m.name, m]));
  return (
    <CheckList
      items={matches.map((m) => m.name)}
      checked={checked}
      onToggle={onToggle}
      render={(n) => {
        const m = byName.get(n)!;
        return (
          <div className="style-meta">
            <span className="score" title="similarity">
              {(m.score * 100).toFixed(0)}%
            </span>
            <VectorBars vector={m.vector} compact />
            <p className="desc">{m.description}</p>
          </div>
        );
      }}
    />
  );
}

const toggleIn = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

export function Styles() {
  const lib = useLibrary();
  const checked = useStore((s) => s.checked);
  const combos = composeCombos(checked.subjects, checked.tones, checked.subjectExpansions, checked.toneExpansions); // r29
  const searchResults = useStore((s) => s.searchResults); // r28
  const setSearchResults = useStore((s) => s.setSearchResults);
  const comboMatches = useStore((s) => s.comboMatches); // r30 + r32
  const setComboMatches = useStore((s) => s.setComboMatches);

  const [query, setQuery] = useState(''); // r26
  const [queryVector, setQueryVector] = useState<number[] | null>(null); // r27
  const [picked37, setPicked37] = useState<string[]>([]); // r37
  const [combo36, setCombo36] = useState(''); // r36
  const [combo30, setCombo30] = useState(''); // r30 (pending)
  const [picked33, setPicked33] = useState<string[]>([]); // r33
  const [combo41, setCombo41] = useState(''); // r41
  const [picked42, setPicked42] = useState<string[]>([]); // r42
  const [showLib, setShowLib] = useState(false);
  const search = useAsync();
  const match = useAsync();

  const library = lib.library;

  return (
    <div className="panel">
      <section>
        <div className="column-head">
          <h3>Style library</h3>
          {library && (
            <button className="link" onClick={() => setShowLib(!showLib)}>
              {showLib ? 'hide' : `show all ${library.styles.length}`}
            </button>
          )}
        </div>
        {lib.building || (!library && !lib.error) ? (
          <p className="hint">
            <Spinner /> Building the style library (describing and scoring {''}styles). This takes a minute or two, once.
          </p>
        ) : lib.error ? (
          <>
            <ErrorText error={lib.error} />
            <button onClick={lib.rebuild}>Retry building library</button>
          </>
        ) : (
          <p className="hint">
            {library!.styles.length} styles, built {new Date(library!.builtAt).toLocaleString()}.{' '}
            <button className="link" onClick={lib.rebuild}>
              rebuild
            </button>
          </p>
        )}
        {showLib && library && (
          <ul className="library">
            {library.styles.map((s, i) => (
              <li key={s.name}>
                <strong>{s.name}</strong>
                <VectorBars vector={library.vectors[i]} compact />
                <p className="desc">{s.description}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Process 9 + 12 */}
      <section>
        <h3>Search styles by description</h3>
        <div className="row">
          <input
            value={query}
            placeholder="e.g. warm, hand-made, a bit nostalgic"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && doSearch()}
          />
          <button disabled={!library || !query.trim() || search.busy} onClick={doSearch}>
            {search.busy ? <Spinner /> : 'Search'}
          </button>
        </div>
        <ErrorText error={search.error} />
        {queryVector && (
          <div className="query-vec">
            <span className="hint">Query reads as:</span>
            <VectorBars vector={queryVector} />
          </div>
        )}
        {searchResults.length > 0 && (
          <>
            <StyleList matches={searchResults} checked={picked37} onToggle={(n) => setPicked37(toggleIn(picked37, n))} />
            <div className="subsection">
              <h4>Apply checked styles to a keyword combination</h4>
              <ComboPicker combos={combos} value={combo36} onChange={setCombo36} />
              <GenerateButton
                source="P12 · Searched styles"
                prompts={
                  combo36 && combos.includes(combo36)
                    ? composeWithStyles(combo36, searchResults.filter((m) => picked37.includes(m.name)))
                    : []
                }
              />
            </div>
          </>
        )}
      </section>

      {/* Process 10 + 11 */}
      <section>
        <h3>Find styles that fit a keyword combination</h3>
        <div className="row">
          <ComboPicker combos={combos} value={combo30} onChange={setCombo30} />
          <button disabled={!library || !combo30 || match.busy} onClick={doMatch}>
            {match.busy ? <Spinner /> : 'Match styles'}
          </button>
        </div>
        <ErrorText error={match.error} />
        {comboMatches && (
          <>
            <p className="hint">
              Styles matching <strong>{comboMatches.combo}</strong>:
            </p>
            <StyleList
              matches={comboMatches.matches}
              checked={picked33}
              onToggle={(n) => setPicked33(toggleIn(picked33, n))}
            />
            <GenerateButton
              source="P11 · Matched styles"
              prompts={composeWithStyles(
                comboMatches.combo,
                comboMatches.matches.filter((m) => picked33.includes(m.name)),
              )}
            />
          </>
        )}
      </section>

      {/* Process 13 */}
      <section>
        <h3>Try compositions</h3>
        <ComboPicker combos={combos} value={combo41} onChange={setCombo41} />
        <CheckList items={COMPOSITIONS} checked={picked42} onToggle={(c) => setPicked42(toggleIn(picked42, c))} />
        <GenerateButton
          source="P13 · Compositions"
          prompts={combo41 && combos.includes(combo41) ? composeWithCompositions(combo41, picked42) : []}
        />
      </section>
    </div>
  );

  function doSearch() {
    if (!library || !query.trim()) return;
    search.run(async () => {
      const { vector } = await api.embed(query); // [model_2 translate] r26 → r27
      setQueryVector(vector);
      setSearchResults(matchStyles(library, vector)); // [tool_2 match] → r28
      setPicked37([]);
    });
  }

  function doMatch() {
    if (!library || !combo30) return;
    const combo = combo30;
    match.run(async () => {
      const { vector } = await api.embed(combo); // [model_2 translate] r30 → r31
      setComboMatches({ combo, matches: matchStyles(library, vector) }); // [tool_2 match] → r32
      setPicked33([]);
    });
  }
}
