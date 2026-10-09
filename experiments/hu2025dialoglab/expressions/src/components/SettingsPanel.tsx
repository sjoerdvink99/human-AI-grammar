// Process 1, [human specify]: agent_settings* (one per avatar) + party_settings* (one per scene)
import { useEffect, useState } from 'react';
import type { AgentSettings, PartySettings, Scene } from '../../shared/types.ts';
import { avatarById, svgUrl } from '../assets.ts';
import { listVoices, speak, speechAvailable } from '../speech.ts';

interface Props {
  agents: AgentSettings[];
  party: PartySettings | undefined;
  scene: Scene | undefined;
  onAgent: (a: AgentSettings) => void;
  onParty: (p: PartySettings) => void;
}

export default function SettingsPanel({ agents, party, scene, onAgent, onParty }: Props) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(listVoices());
  useEffect(() => {
    if (!speechAvailable) return;
    const h = () => setVoices(listVoices());
    window.speechSynthesis.addEventListener('voiceschanged', h);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', h);
  }, []);
  const inScene = new Set(scene?.placements.filter((p) => p.kind === 'avatar').map((p) => p.itemId));

  return (
    <div className="panel settings">
      <h3>Party settings {scene ? <small>· {scene.name}</small> : null}</h3>
      {scene && party ? (
        <div className="form">
          <label>
            Topic
            <input value={party.topic} onChange={(e) => onParty({ ...party, topic: e.target.value })} placeholder="What the group talks about" />
          </label>
          <label>
            Group goal
            <input value={party.groupGoal} onChange={(e) => onParty({ ...party, groupGoal: e.target.value })} placeholder="What the conversation should achieve" />
          </label>
          <label>
            Human's role
            <input value={party.humanRole} onChange={(e) => onParty({ ...party, humanRole: e.target.value })} />
          </label>
          <label>
            Turn-taking
            <select value={party.turnTaking} onChange={(e) => onParty({ ...party, turnTaking: e.target.value as PartySettings['turnTaking'] })}>
              <option value="mention_first">Addressed agent first, else round robin</option>
              <option value="round_robin">Strict round robin</option>
            </select>
          </label>
        </div>
      ) : (
        <p className="hint">Create a scene first.</p>
      )}

      <h3>Agent settings</h3>
      {agents.length === 0 && <p className="hint">Select avatars in the library.</p>}
      {agents.map((a) => {
        const av = avatarById(a.avatarId);
        return (
          <details key={a.avatarId} className={`agent-card ${inScene.has(a.avatarId) ? 'in-scene' : ''}`} open={inScene.has(a.avatarId) && !a.persona}>
            <summary>
              {av && <img src={svgUrl(av.svg)} alt="" />}
              <b>{a.name}</b> <span className="muted">{a.role}</span>
              {inScene.has(a.avatarId) && <span className="tag">in scene</span>}
            </summary>
            <div className="form">
              <label>
                Name
                <input value={a.name} onChange={(e) => onAgent({ ...a, name: e.target.value })} />
              </label>
              <label>
                Role
                <input value={a.role} onChange={(e) => onAgent({ ...a, role: e.target.value })} placeholder="facilitator, expert, skeptic…" />
              </label>
              <label>
                Persona
                <textarea rows={3} value={a.persona} onChange={(e) => onAgent({ ...a, persona: e.target.value })} placeholder="Background, opinions, motivations" />
              </label>
              <label>
                Speaking style
                <input value={a.speakingStyle} onChange={(e) => onAgent({ ...a, speakingStyle: e.target.value })} />
              </label>
              <label>
                Voice
                <select value={a.voiceName} onChange={(e) => onAgent({ ...a, voiceName: e.target.value })}>
                  <option value="">Browser default</option>
                  {voices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>
              <div className="row">
                <label>
                  Rate {a.rate.toFixed(1)}
                  <input type="range" min={0.6} max={1.6} step={0.1} value={a.rate} onChange={(e) => onAgent({ ...a, rate: Number(e.target.value) })} />
                </label>
                <label>
                  Pitch {a.pitch.toFixed(1)}
                  <input type="range" min={0.5} max={1.8} step={0.1} value={a.pitch} onChange={(e) => onAgent({ ...a, pitch: Number(e.target.value) })} />
                </label>
                <button className="small" onClick={() => speak(`Hi, I'm ${a.name}.`, a)} disabled={!speechAvailable}>
                  ▶ Test
                </button>
              </div>
            </div>
          </details>
        );
      })}
    </div>
  );
}
