// Process 1, [human specify]: scene → agent_settings + party_settings
import { useEffect, useState } from 'react';
import { AVAILABLE_AVATARS } from '../library';
import type { DesignDraft, Participant, Party, TurnRule } from '../types';
import { listVoices } from '../simulation/speech';
import { uid } from '../seed';

export function ParticipantPanel({ draft, setDraft }: { draft: DesignDraft; setDraft: (d: DesignDraft) => void }) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(listVoices());
  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const load = () => setVoices(listVoices());
    window.speechSynthesis.addEventListener('voiceschanged', load);
    load();
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  const update = (p: Participant) => setDraft({ ...draft, participants: draft.participants.map((x) => (x.id === p.id ? p : x)) });
  return (
    <div className="panel participants">
      <h3>Participants · personas &amp; behaviour</h3>
      {draft.participants.length === 0 && <p className="muted small">Select avatars to create participants.</p>}
      {draft.participants.map((p) => {
        const av = AVAILABLE_AVATARS.find((a) => a.id === p.avatarId);
        return (
          <details key={p.id} className="participant" open={draft.participants.length <= 2}>
            <summary>
              <img src={av?.svg} alt="" />
              <b>{p.name}</b>
              <span className={`badge ${p.kind}`}>{p.kind === 'human' ? 'human participant' : 'AI agent'}</span>
            </summary>
            <div className="form">
              <label>
                Name
                <input value={p.name} onChange={(e) => update({ ...p, name: e.target.value })} />
              </label>
              <label>
                Role
                <select value={p.kind} onChange={(e) => update({ ...p, kind: e.target.value as Participant['kind'] })}>
                  <option value="ai">AI agent</option>
                  <option value="human">Human participant (real or simulated)</option>
                </select>
              </label>
              <label className="wide">
                Persona
                <textarea rows={2} value={p.persona} placeholder="e.g. a skeptical engineer who values evidence" onChange={(e) => update({ ...p, persona: e.target.value })} />
              </label>
              <label>
                Verbosity
                <select value={p.verbosity} onChange={(e) => update({ ...p, verbosity: e.target.value as Participant['verbosity'] })}>
                  <option value="brief">Brief</option>
                  <option value="normal">Normal</option>
                  <option value="elaborate">Elaborate</option>
                </select>
              </label>
              <label>
                Assertiveness {Math.round(p.assertiveness * 100)}%
                <input type="range" min={0} max={1} step={0.05} value={p.assertiveness} onChange={(e) => update({ ...p, assertiveness: +e.target.value })} />
              </label>
              <label>
                Voice
                <select value={p.voice} onChange={(e) => update({ ...p, voice: e.target.value })}>
                  <option value="">Auto</option>
                  {voices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Pitch {p.pitch.toFixed(2)}
                <input type="range" min={0.5} max={1.5} step={0.05} value={p.pitch} onChange={(e) => update({ ...p, pitch: +e.target.value })} />
              </label>
              <label>
                Rate {p.rate.toFixed(2)}
                <input type="range" min={0.7} max={1.4} step={0.05} value={p.rate} onChange={(e) => update({ ...p, rate: +e.target.value })} />
              </label>
            </div>
          </details>
        );
      })}
    </div>
  );
}

const RULES: { value: TurnRule; label: string }[] = [
  { value: 'round_robin', label: 'Round-robin' },
  { value: 'random', label: 'Random (weighted by assertiveness)' },
  { value: 'moderator', label: 'Moderator-led' },
  { value: 'addressed', label: 'Addressed speaks next' },
];

export function PartyPanel({ draft, setDraft, sceneId }: { draft: DesignDraft; setDraft: (d: DesignDraft) => void; sceneId: string }) {
  const update = (pt: Party) => setDraft({ ...draft, parties: draft.parties.map((x) => (x.id === pt.id ? pt : x)) });
  const add = () => {
    const pt: Party = { id: uid('party'), name: `Party ${draft.parties.length + 1}`, memberIds: draft.participants.map((p) => p.id), rule: 'round_robin' };
    setDraft({
      ...draft,
      parties: [...draft.parties, pt],
      scenes: draft.scenes.map((s) => (s.id === sceneId ? { ...s, partyIds: [...s.partyIds, pt.id] } : s)),
    });
  };
  const remove = (id: string) =>
    setDraft({ ...draft, parties: draft.parties.filter((p) => p.id !== id), scenes: draft.scenes.map((s) => ({ ...s, partyIds: s.partyIds.filter((x) => x !== id) })) });
  return (
    <div className="panel parties">
      <div className="row spread">
        <h3>Parties · turn-taking</h3>
        <button onClick={add}>+ Party</button>
      </div>
      {draft.parties.map((pt) => (
        <div key={pt.id} className="party">
          <div className="row">
            <input value={pt.name} onChange={(e) => update({ ...pt, name: e.target.value })} />
            <select value={pt.rule} onChange={(e) => update({ ...pt, rule: e.target.value as TurnRule })}>
              {RULES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
            <button className="icon" onClick={() => remove(pt.id)}>
              ✕
            </button>
          </div>
          <div className="members">
            {draft.participants.map((p) => (
              <label key={p.id}>
                <input
                  type="checkbox"
                  checked={pt.memberIds.includes(p.id)}
                  onChange={(e) => update({ ...pt, memberIds: e.target.checked ? [...pt.memberIds, p.id] : pt.memberIds.filter((x) => x !== p.id) })}
                />
                {p.name}
              </label>
            ))}
          </div>
          {pt.rule === 'moderator' && (
            <label className="small">
              Moderator{' '}
              <select value={pt.moderatorId ?? ''} onChange={(e) => update({ ...pt, moderatorId: e.target.value })}>
                <option value="">first member</option>
                {pt.memberIds.map((id) => (
                  <option key={id} value={id}>
                    {draft.participants.find((p) => p.id === id)?.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      ))}
    </div>
  );
}
