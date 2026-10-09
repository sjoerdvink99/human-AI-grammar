import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { loadPersisted, startPersistence } from './store.ts';
import { notify } from './notify.ts';
import './styles.css';

loadPersisted();
startPersistence((msg) => notify(msg));
createRoot(document.getElementById('root')!).render(<App />);
