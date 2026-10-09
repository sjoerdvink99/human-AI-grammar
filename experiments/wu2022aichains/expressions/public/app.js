import { initReview } from './review.js';
import { initFlashcards } from './flashcards.js';
import { initMetaphors } from './metaphors.js';
import { initVis } from './vis.js';
import { initTextEntry } from './textentry.js';

document.querySelectorAll('#tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === btn.dataset.tab));
  });
});

initReview();
initFlashcards();
initMetaphors();
initVis();
initTextEntry();
