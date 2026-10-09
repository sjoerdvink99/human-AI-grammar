// Pipeline log: shows every transformation as it runs, with its actor, status and output.
let container: HTMLElement | null = null;
export const mountLog = (el: HTMLElement) => { container = el; };

export function log(actor: string, label: string) {
  const li = document.createElement('li');
  li.className = 'log-entry running';
  li.innerHTML = `<span class="actor actor-${actor.split('_')[0]}">${actor}</span><span class="label"></span><div class="detail"><span class="spinner"></span></div>`;
  (li.querySelector('.label') as HTMLElement).textContent = label;
  container?.prepend(li);
  const detail = li.querySelector('.detail') as HTMLElement;
  return {
    done(text?: string) { li.className = 'log-entry done'; detail.textContent = text ?? ''; },
    fail(text: string) { li.className = 'log-entry failed'; detail.textContent = text; },
  };
}
