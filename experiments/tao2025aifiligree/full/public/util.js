export const $ = (sel) => document.querySelector(sel);

export function el(tag, props = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) n.append(c);
  return n;
}

export const svgToUrl = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

export function svgToBase64DataUrl(svg) {
  const bytes = new TextEncoder().encode(svg);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return 'data:image/svg+xml;base64,' + btoa(bin);
}

export function imgFor(image, alt = '') {
  return el('img', { src: svgToUrl(image.svg), alt, width: image.width, height: image.height });
}

export async function api(path, body) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export function setStatus(node, text, kind = '') {
  node.textContent = text;
  node.className = 'status ' + kind;
}

export function elapsed(node, label) {
  const t0 = Date.now();
  setStatus(node, label, 'busy');
  const id = setInterval(() => setStatus(node, `${label} ${Math.round((Date.now() - t0) / 1000)}s`, 'busy'), 1000);
  return () => clearInterval(id);
}

function download(href, name) {
  const a = el('a', { href, download: name });
  document.body.append(a);
  a.click();
  a.remove();
}
export function downloadSvg(image, name) {
  download(svgToUrl(image.svg), `${name}.svg`);
}
export async function downloadPng(image, name) {
  const img = new Image();
  img.src = svgToUrl(image.svg);
  await img.decode();
  const c = el('canvas', { width: image.width * 2, height: image.height * 2 });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  download(c.toDataURL('image/png'), `${name}.png`);
}

/** Renders the filigree prompt library as clickable chips that toggle keywords in a text field. */
export function renderLibrary(container, library, input, groups) {
  container.innerHTML = '';
  const terms = () => input.value.split(',').map((s) => s.trim()).filter(Boolean);
  const chips = [];
  for (const g of library) {
    if (groups && !groups.includes(g.group)) continue;
    const row = el('div', { class: 'chips' });
    for (const item of g.items) {
      const chip = el('button', {
        class: 'chip',
        type: 'button',
        text: item,
        onclick: () => {
          const t = terms();
          const i = t.indexOf(item);
          if (i >= 0) t.splice(i, 1);
          else t.push(item);
          input.value = t.join(', ');
          sync();
        },
      });
      chips.push(chip);
      row.append(chip);
    }
    container.append(el('div', { class: 'group' }, [el('div', { class: 'group-name', text: g.group }), row]));
  }
  const sync = () => {
    const t = terms();
    for (const c of chips) c.classList.toggle('on', t.includes(c.textContent));
  };
  input.addEventListener('input', sync);
  sync();
}
