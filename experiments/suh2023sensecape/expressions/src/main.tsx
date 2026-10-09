import React from 'react';
import ReactDOM from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './styles.css';
import { CanvasView } from './components/CanvasView';
import { HierarchyPanel } from './components/HierarchyPanel';
import { Toolbar } from './components/Toolbar';

function App() {
  return (
    <ReactFlowProvider>
      <div className="app">
        <HierarchyPanel />
        <main className="main">
          <Toolbar />
          <CanvasView />
          <footer className="hint">
            Double-click to add a node · select a node for actions · ⌘/Ctrl+Enter asks · highlight text in an answer to extract it ·
            Shift-drag to select several · ⌘/Ctrl+C / V to copy between canvases · zoom out for summaries
          </footer>
        </main>
      </div>
    </ReactFlowProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
