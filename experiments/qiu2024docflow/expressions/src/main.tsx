import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { createRoot } from 'react-dom/client';
import { Inspector } from './components/Inspector';
import { Palette, PipelineCanvas } from './components/PipelineCanvas';
import { TopBar } from './components/TopBar';
import './styles.css';

function App() {
  return (
    <ReactFlowProvider>
      <div className="app">
        <TopBar />
        <div className="main">
          <Palette />
          <PipelineCanvas />
          <Inspector />
        </div>
      </div>
    </ReactFlowProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
