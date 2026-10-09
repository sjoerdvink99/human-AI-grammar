import { useState } from 'react';
import type { Mode, Version } from '../shared/types.ts';
import { ContextQuestion } from './views/ContextQuestion.tsx';
import { ExplainCode } from './views/ExplainCode.tsx';
import { GeneralQuestion } from './views/GeneralQuestion.tsx';
import { HelpFix } from './views/HelpFix.tsx';
import { HelpWrite } from './views/HelpWrite.tsx';

const MODES: { id: Mode; label: string; blurb: string }[] = [
  { id: 'general', label: 'General question', blurb: 'Ask about a C concept or library function.' },
  { id: 'context', label: 'Question from code', blurb: 'Ask a question about your own code.' },
  { id: 'write', label: 'Help write code', blurb: 'Get a plan in pseudocode for a program you need to write.' },
  { id: 'explain', label: 'Explain code', blurb: 'Understand code line by line.' },
  { id: 'fix', label: 'Help fix code', blurb: 'Find out where your code goes wrong.' },
];

const VIEWS: Record<Mode, (p: { version: Version }) => React.ReactElement> = {
  general: GeneralQuestion, context: ContextQuestion, write: HelpWrite, explain: ExplainCode, fix: HelpFix,
};

export function App() {
  const [version, setVersion] = useState<Version>('v2');
  const [mode, setMode] = useState<Mode>('general');

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="logo">C</span> C Programming Assistant</div>
        <div className="seg" role="tablist" aria-label="Assistant version">
          {(['v1', 'v2'] as Version[]).map((v) => (
            <button key={v} className={version === v ? 'active' : ''} onClick={() => setVersion(v)}>
              {v === 'v1' ? 'Version 1' : 'Version 2'}
            </button>
          ))}
        </div>
      </header>
      <nav className="tabs" role="tablist">
        {MODES.map((m) => (
          <button key={m.id} role="tab" aria-selected={mode === m.id} className={mode === m.id ? 'active' : ''} onClick={() => setMode(m.id)}>
            {m.label}
          </button>
        ))}
      </nav>
      <p className="blurb">{MODES.find((m) => m.id === mode)!.blurb} The assistant never shows full solution code.</p>
      <main>
        {(['v1', 'v2'] as Version[]).flatMap((v) =>
          MODES.map((m) => {
            const View = VIEWS[m.id];
            return (
              <div key={`${v}-${m.id}`} hidden={v !== version || m.id !== mode}>
                <View version={v} />
              </div>
            );
          }),
        )}
      </main>
    </div>
  );
}
