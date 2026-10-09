import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { Home } from './Home';
import { WriterView } from './writer/WriterView';
import { ReaderView } from './reader/ReaderView';

function useHashRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash.replace(/^#\/?/, '').split('?')[0].split('/');
}

function App() {
  const [page, id] = useHashRoute();
  if (page === 'write' && id) return <WriterView key={id} docId={id} />;
  if (page === 'read' && id) return <ReaderView key={id} docId={id} />;
  return <Home />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
