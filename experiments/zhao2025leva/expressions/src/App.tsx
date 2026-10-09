import { useState } from 'react';
import { StoreProvider } from './state/store';
import { AskPanel, DataPicker, HistoryPanel, InsightPanel, ModeToggle, TaskPanel, ViewsGrid } from './components/Panels';
import { Tour } from './tour/Tour';
import { Report } from './report/Report';

function Workspace() {
  const [tour, setTour] = useState(false);
  const [report, setReport] = useState(false);
  return (
    <div className="app">
      <header className="topbar no-print">
        <h1>System X</h1>
        <DataPicker />
        <ModeToggle />
        <div className="spacer" />
        <button id="cmp-tour" onClick={() => setTour(true)}>Tour</button>
        <button id="cmp-report" className="primary" onClick={() => setReport(true)}>Report</button>
      </header>
      <div className="layout" style={{ display: report ? 'none' : undefined }}>
        <aside className="left">
          <TaskPanel />
          <AskPanel />
          <HistoryPanel />
        </aside>
        <main><ViewsGrid /></main>
        <aside className="right"><InsightPanel /></aside>
      </div>
      {report && <Report onClose={() => setReport(false)} />}
      {tour && <Tour onClose={() => setTour(false)} />}
    </div>
  );
}

export default function App() {
  return <StoreProvider><Workspace /></StoreProvider>;
}
