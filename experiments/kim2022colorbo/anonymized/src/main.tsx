import { createRoot } from 'react-dom/client';
import { App } from './App';
import { WIDGET_CSS } from '../shared/execute';
import './styles.css';

// Widget styles shared by the tile previews (r13) and the executed prototype (r14).
const style = document.createElement('style');
style.textContent = WIDGET_CSS;
document.head.appendChild(style);

createRoot(document.getElementById('root')!).render(<App />);
