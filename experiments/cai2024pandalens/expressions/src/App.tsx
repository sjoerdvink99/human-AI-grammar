import { useCallback, useEffect, useState } from 'react';
import { api } from './api.ts';
import { emptyProfile, type MomentRecord, type PendingMoment, type Profile } from '../shared/types.ts';
import { SetupInterests } from './setup/SetupInterests.tsx';
import { SetupStyle } from './setup/SetupStyle.tsx';
import { CaptureView } from './capture/CaptureView.tsx';
import { JournalView } from './journal/JournalView.tsx';
import { BlogView } from './blog/BlogView.tsx';

type Tab = 'setup' | 'capture' | 'journal' | 'blog';

export function App() {
  const [tab, setTab] = useState<Tab>('setup');
  const [profile, setProfile] = useState<Profile>(emptyProfile());
  const [records, setRecords] = useState<MomentRecord[]>([]);
  const [pending, setPending] = useState<PendingMoment[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const m = await api.moments();
    setRecords(m.records);
    setPending(m.pending);
  }, []);

  useEffect(() => {
    Promise.all([api.profile(), api.moments()]).then(([p, m]) => {
      setProfile(p);
      setRecords(m.records);
      setPending(m.pending);
      if (p.interestCategories.length && p.questionStyle) setTab(m.records.length ? 'journal' : 'capture');
      setLoaded(true);
    }).catch(() => setLoaded(true));
  }, []);

  // poll while process 5 is running for any moment
  const processing = pending.some((p) => !p.error);
  useEffect(() => {
    if (!processing) return;
    const id = setInterval(() => void refresh(), 2000);
    return () => clearInterval(id);
  }, [processing, refresh]);

  const setupDone = profile.interestCategories.length > 0 && !!profile.questionStyle;
  const openQuestions = records.filter((r) => r.question).length;

  if (!loaded) return <div className="loading">Loading…</div>;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">🧭 Wayfarer</div>
        <nav>
          <button className={tab === 'setup' ? 'active' : ''} onClick={() => setTab('setup')}>Setup {setupDone && '✓'}</button>
          <button className={tab === 'capture' ? 'active' : ''} onClick={() => setTab('capture')}>Capture</button>
          <button className={tab === 'journal' ? 'active' : ''} onClick={() => setTab('journal')}>
            Journal {pending.length > 0 && <span className="badge busy">{pending.length}</span>}
            {openQuestions > 0 && <span className="badge">{openQuestions}</span>}
          </button>
          <button className={tab === 'blog' ? 'active' : ''} onClick={() => setTab('blog')}>Blog</button>
        </nav>
      </header>
      <main>
        {tab === 'setup' && (
          <div className="setup">
            <SetupInterests profile={profile} setProfile={setProfile} />
            <SetupStyle profile={profile} setProfile={setProfile} />
          </div>
        )}
        {/* Capture stays mounted so the camera keeps running while you check the journal. */}
        <div style={{ display: tab === 'capture' ? 'block' : 'none' }}>
          <CaptureView profile={profile} onSaved={refresh} />
        </div>
        {tab === 'journal' && <JournalView records={records} pending={pending} refresh={refresh} />}
        {tab === 'blog' && <BlogView records={records} />}
      </main>
    </div>
  );
}
