import React from 'react';
import ReactDOM from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './styles.css';
import { CanvasView } from './components/CanvasView';
import { HierarchyPanel } from './components/HierarchyPanel';

function App() {
  return (
    <div className="app">
      <HierarchyPanel />
      <main className="main">
        <ReactFlowProvider>
          <CanvasView />
        </ReactFlowProvider>
      </main>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
