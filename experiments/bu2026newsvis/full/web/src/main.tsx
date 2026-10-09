import React from 'react';
import { createRoot } from 'react-dom/client';
import { ProjectProvider } from './store';
import { PipelineProvider } from './pipeline';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ProjectProvider>
      <PipelineProvider>
        <App />
      </PipelineProvider>
    </ProjectProvider>
  </React.StrictMode>,
);
