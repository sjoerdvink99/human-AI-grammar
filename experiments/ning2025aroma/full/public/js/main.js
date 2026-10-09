import { initCook, refreshRecipes } from './cook.js';
import { initPrepare } from './prepare.js';

const tabs = { cook: document.querySelector('#tab-cook'), prepare: document.querySelector('#tab-prepare') };
function show(name) {
  for (const [k, btn] of Object.entries(tabs)) {
    btn.setAttribute('aria-selected', String(k === name));
    document.getElementById(k).hidden = k !== name;
  }
}
tabs.cook.addEventListener('click', () => { show('cook'); refreshRecipes(); });
tabs.prepare.addEventListener('click', () => show('prepare'));

initCook();
initPrepare({ onRecipeReady: (id) => refreshRecipes(id) });
refreshRecipes();
