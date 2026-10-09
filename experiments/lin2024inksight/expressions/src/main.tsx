import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { StoreProvider } from './state/store';
import { SAMPLE_CHARTS } from './data/samples';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider defaultChart={SAMPLE_CHARTS[0].id}>
      <App />
    </StoreProvider>
  </StrictMode>,
);
