import { useEffect, useState } from 'react';
import { Home } from './components/Home';
import { Workspace } from './components/Workspace';
import { RecorderPage } from './components/RecorderPage';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export function App() {
  const hash = useHash();
  const art = hash.match(/^#\/artwork\/([\w-]+)/);
  const rec = hash.match(/^#\/record\/([\w-]+)/);
  if (rec) return <RecorderPage id={rec[1]} />;
  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">
          System X <span>· artwork descriptions</span>
        </a>
      </header>
      {art ? <Workspace id={art[1]} /> : <Home />}
    </div>
  );
}
