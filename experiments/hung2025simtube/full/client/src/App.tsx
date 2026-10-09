import { useEffect, useState } from 'react';
import { Home } from './components/Home.tsx';
import { ProjectPage } from './components/ProjectPage.tsx';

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
  const m = hash.match(/^#\/p\/([\w-]+)/);
  return (
    <>
      <header className="topbar">
        <a href="#/" className="brand">▶ Preview Audience</a>
        <span className="tagline">See how viewers might react before you publish</span>
      </header>
      <main>{m ? <ProjectPage key={m[1]} id={m[1]} /> : <Home />}</main>
    </>
  );
}
