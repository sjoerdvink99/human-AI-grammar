import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Home from './pages/Home.tsx';
import Tag from './pages/Tag.tsx';
import Debrief from './pages/Debrief.tsx';
import Projector from './pages/Projector.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/tag/:id" element={<Tag />} />
        <Route path="/debrief/:id" element={<Debrief />} />
        <Route path="/projector/:id" element={<Projector />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
