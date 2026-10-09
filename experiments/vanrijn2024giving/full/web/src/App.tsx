import { useState } from 'react';
import { getParticipant, newParticipantId, setParticipant } from './api';
import MatchTask from './views/MatchTask';
import TagTask from './views/TagTask';
import RateTask from './views/RateTask';
import Researcher from './views/Researcher';
import Designer from './views/Designer';

type Mode = 'participant' | 'researcher' | 'designer';
type Study = 'match' | 'tag-image' | 'tag-voice' | 'rate-image' | 'rate-voice';

const STUDIES: { id: Study; label: string; hint: string }[] = [
  { id: 'match', label: '1 · Match voices', hint: 'Adjust one voice parameter to fit the robot' },
  { id: 'tag-image', label: '2 · Tag robots', hint: 'Describe robot pictures with words' },
  { id: 'tag-voice', label: '3 · Tag voices', hint: 'Describe robot voices with words' },
  { id: 'rate-image', label: '5 · Rate robots', hint: 'Rate robot pictures on attributes' },
  { id: 'rate-voice', label: '6 · Rate voices', hint: 'Rate robot voices on attributes' },
];

export default function App() {
  const initial = location.hash.slice(1) as Mode;
  const [mode, setModeState] = useState<Mode>(['participant', 'researcher', 'designer'].includes(initial) ? initial : 'participant');
  const setMode = (m: Mode) => {
    location.hash = m;
    setModeState(m);
  };
  const [study, setStudy] = useState<Study>('match');
  const [participant, setP] = useState(getParticipant());

  const switchParticipant = () => {
    const p = newParticipantId();
    setParticipant(p);
    setP(p);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">Robot Voice Lab</div>
        <nav className="modes">
          {(['participant', 'researcher', 'designer'] as Mode[]).map((m) => (
            <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
              {m[0].toUpperCase() + m.slice(1)}
            </button>
          ))}
        </nav>
        {mode === 'participant' && (
          <div className="participant">
            Participant <code>{participant}</code>
            <button className="small" onClick={switchParticipant} title="Simulate another crowd participant">
              New participant
            </button>
          </div>
        )}
      </header>
      {mode === 'participant' && (
        <div className="layout">
          <aside className="sidebar">
            {STUDIES.map((s) => (
              <button key={s.id} className={'side-item ' + (study === s.id ? 'active' : '')} onClick={() => setStudy(s.id)}>
                <strong>{s.label}</strong>
                <span>{s.hint}</span>
              </button>
            ))}
          </aside>
          <main className="main" key={participant + study}>
            {study === 'match' && <MatchTask participant={participant} />}
            {study === 'tag-image' && <TagTask participant={participant} modality="image" />}
            {study === 'tag-voice' && <TagTask participant={participant} modality="voice" />}
            {study === 'rate-image' && <RateTask participant={participant} modality="image" />}
            {study === 'rate-voice' && <RateTask participant={participant} modality="voice" />}
          </main>
        </div>
      )}
      {mode === 'researcher' && <Researcher />}
      {mode === 'designer' && <Designer />}
    </div>
  );
}
