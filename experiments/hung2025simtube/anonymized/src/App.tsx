import { useEffect, useState } from 'react';
import { InputForm } from './components/InputForm.tsx';
import { ProjectList } from './components/ProjectList.tsx';
import { ProjectView } from './components/ProjectView.tsx';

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
  const m = hash.match(/^#\/p\/([a-z0-9-]+)/i);
  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">
          System X <span>video question map</span>
        </a>
      </header>
      {m ? (
        <ProjectView id={m[1]} />
      ) : (
        <main className="home">
          <InputForm onCreated={(id) => (location.hash = `#/p/${id}`)} />
          <ProjectList />
        </main>
      )}
    </div>
  );
}
