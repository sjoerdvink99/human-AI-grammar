// Setting page: setting_1 form, process 1 ([model_6 expand]~) and process 2 ([model_7 generate]~).
import { useState } from 'react';
import { CharId, CHAR_IDS, Portrait, Setting } from '../../shared/types.ts';
import { api } from '../api.ts';

interface Props {
  setting: Setting;
  portraits: Portrait[];
  onSetting: (s: Setting) => void;
  onPortraits: (p: Portrait[]) => void;
  onStart: () => void;
  onReset: () => void;
}

export function SettingPage({ setting, portraits, onSetting, onPortraits, onStart, onReset }: Props) {
  const [busy, setBusy] = useState<'expand' | 'portraits' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Generated setting text is reviewed before it replaces the author's (setting_1 → setting_2).
  const [proposal, setProposal] = useState<Setting | null>(null);

  const setChar = (c: CharId, patch: Partial<Setting['characters'][CharId]>) =>
    onSetting({ ...setting, characters: { ...setting.characters, [c]: { ...setting.characters[c], ...patch } } });

  const run = async (kind: 'expand' | 'portraits') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'expand') setProposal(await api.expandSetting(setting));
      else onPortraits(await api.portraits(setting));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="setting-page">
      <section className="card">
        <h2>Story setting</h2>
        <label>
          Title
          <input value={setting.title} onChange={(e) => onSetting({ ...setting, title: e.target.value })} placeholder="e.g. The Lantern Keepers" />
        </label>
        <label>
          Scene
          <textarea rows={3} value={setting.scene} onChange={(e) => onSetting({ ...setting, scene: e.target.value })} placeholder="Where and when does the story take place?" />
        </label>
        <div className="characters">
          {CHAR_IDS.map((c) => {
            const ch = setting.characters[c];
            const portrait = portraits.find((p) => p.character === c);
            return (
              <div key={c} className="character-card" style={{ borderColor: ch.color }}>
                <div className="portrait" style={{ background: ch.color }}>
                  {portrait ? <img src={portrait.dataUrl} alt={`${ch.name} portrait`} /> : <span>{(ch.name || c).slice(0, 1)}</span>}
                </div>
                <div className="character-fields">
                  <div className="row">
                    <label className="grow">
                      Character {c} name
                      <input value={ch.name} onChange={(e) => setChar(c, { name: e.target.value })} />
                    </label>
                    <label>
                      Color
                      <input type="color" value={ch.color} onChange={(e) => setChar(c, { color: e.target.value })} />
                    </label>
                  </div>
                  <label>
                    Description
                    <textarea rows={2} value={ch.description} onChange={(e) => setChar(c, { description: e.target.value })} placeholder="Personality, looks, how they move…" />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
        <div className="actions">
          <button onClick={() => run('expand')} disabled={!!busy} title="process 1: [model_6 expand]~">
            {busy === 'expand' ? 'Writing…' : '✨ Fill in with AI'}
          </button>
          <button onClick={() => run('portraits')} disabled={!!busy} title="process 2: [model_7 generate]~">
            {busy === 'portraits' ? 'Painting portraits…' : portraits.length ? '🎨 Regenerate portraits' : '🎨 Generate portraits'}
          </button>
          {portraits.length > 0 && <button className="ghost" onClick={() => onPortraits([])}>Remove portraits</button>}
          <span className="spacer" />
          <button className="ghost" onClick={() => confirm('Clear the setting and the whole recorded story?') && onReset()}>Reset all</button>
          <button className="primary" onClick={onStart}>Go to playground →</button>
        </div>
        {error && <div className="error">{error}</div>}
      </section>

      {proposal && (
        <section className="card proposal">
          <h3>AI suggestion</h3>
          <p><b>{proposal.title}</b></p>
          <p>{proposal.scene}</p>
          {CHAR_IDS.map((c) => (
            <p key={c}><b>{proposal.characters[c].name}</b> — {proposal.characters[c].description}</p>
          ))}
          <div className="actions">
            <button className="primary" onClick={() => { onSetting(proposal); setProposal(null); }}>Use this</button>
            <button onClick={() => run('expand')} disabled={!!busy}>{busy === 'expand' ? 'Writing…' : 'Try again'}</button>
            <button className="ghost" onClick={() => setProposal(null)}>Discard</button>
          </div>
        </section>
      )}
    </div>
  );
}
