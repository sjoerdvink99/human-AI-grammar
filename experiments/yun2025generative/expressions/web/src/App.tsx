import { useState } from 'react';
import SpaceView from './space/SpaceView';
import ReviewsView from './reviews/ReviewsView';

export default function App() {
  const [tab, setTab] = useState<'space' | 'reviews'>('space');
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">System X</div>
        <nav className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'space'} className={tab === 'space' ? 'active' : ''} onClick={() => setTab('space')}>
            Knowledge space
          </button>
          <button role="tab" aria-selected={tab === 'reviews'} className={tab === 'reviews' ? 'active' : ''} onClick={() => setTab('reviews')}>
            App reviews
          </button>
        </nav>
      </header>
      <main className="main">{tab === 'space' ? <SpaceView /> : <ReviewsView />}</main>
    </div>
  );
}
