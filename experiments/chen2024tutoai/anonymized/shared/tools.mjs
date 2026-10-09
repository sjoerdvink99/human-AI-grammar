// Deterministic tool steps: tool_1 match, tool_2 compose, tool_3 translate.
import { drawScene } from './effects.mjs';
import { tokens } from './validate.mjs';

const STOP = new Set('a an the of and or to in on at for by with from is are was were be this that these those it its as than then into over under per'.split(' '));
const stem = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const content = (text) => tokens(text).filter((w) => !STOP.has(w)).map(stem);

/**
 * tool_1 match: link narration segments (r5) to figure entities (r3) → r8 links.
 * An entity term (name, alias or value) found verbatim in a segment scores 1;
 * otherwise the share of the term's content words present in the segment.
 */
export function match(entities, segments, { threshold = 0.6 } = {}) {
  const links = [];
  for (const seg of segments) {
    const segLower = ` ${tokens(seg.text).join(' ')} `;
    const segWords = new Set(content(seg.text));
    for (const ent of entities) {
      const terms = [ent.name, ...(ent.aliases || []), ent.value].filter((t) => t && String(t).trim());
      let best = { score: 0, phrase: '' };
      for (const term of terms) {
        const tt = tokens(term);
        if (!tt.length) continue;
        let score;
        if (segLower.includes(` ${tt.join(' ')} `)) score = 1;
        else {
          // partial match only for multi-word terms, and always ranked below a verbatim hit
          const cw = content(term);
          if (cw.length < 2) continue;
          score = (0.9 * cw.filter((w) => segWords.has(w)).length) / cw.length;
        }
        if (score > best.score || (score === best.score && term.length > best.phrase.length)) best = { score, phrase: term };
      }
      if (best.score >= threshold) {
        links.push({ id: `l${links.length + 1}`, segmentId: seg.id, entityId: ent.id, phrase: best.phrase, score: Math.round(best.score * 100) / 100 });
      }
    }
  }
  return links;
}

export function estimateDuration(text) {
  const words = tokens(text).length;
  return Math.max(2, Math.round((words / 2.6 + 0.6) * 10) / 10);
}

/**
 * tool_2 compose: build the scene graph r9 from entities, segments and links,
 * plus (in process 4) effect choices, framings and regions.
 */
export function compose(entities, segments, links, { effects = {}, framings = {}, regions = [] } = {}) {
  const regionOf = new Map(regions.map((r) => [r.segmentId, r.box]));
  const nodes = [];
  const edges = [];
  const usedEntities = new Set();
  segments.forEach((seg, i) => {
    const segLinks = links.filter((l) => l.segmentId === seg.id && entities.some((e) => e.id === l.entityId));
    const lower = seg.text.toLowerCase();
    segLinks.sort((a, b) => posOf(lower, a.phrase) - posOf(lower, b.phrase));
    const primary = segLinks[0];
    const box = regionOf.get(seg.id) || null;
    nodes.push({
      id: `scene:${seg.id}`, type: 'scene', segmentId: seg.id, order: i, text: seg.text,
      duration: estimateDuration(seg.text),
      framing: framings[seg.id] || 'full',
      effect: primary ? effects[primary.entityId] || 'highlight' : box ? 'highlight' : 'none',
      box,
    });
    if (i > 0) edges.push({ from: `scene:${segments[i - 1].id}`, to: `scene:${seg.id}`, type: 'next' });
    for (const l of segLinks) {
      usedEntities.add(l.entityId);
      edges.push({ from: `scene:${seg.id}`, to: `entity:${l.entityId}`, type: 'mentions', phrase: l.phrase });
    }
  });
  for (const e of entities) {
    nodes.push({ id: `entity:${e.id}`, type: 'entity', entityId: e.id, name: e.name, linked: usedEntities.has(e.id) });
  }
  return { nodes, edges };
}
const posOf = (text, phrase) => { const i = text.indexOf(String(phrase).toLowerCase()); return i < 0 ? 1e9 : i; };

/** Scenes of a graph in playback order (following `next` edges, falling back to `order`). */
export function orderedScenes(graph) {
  const scenes = graph.nodes.filter((n) => n.type === 'scene');
  const next = new Map(graph.edges.filter((e) => e.type === 'next').map((e) => [e.from, e.to]));
  const hasPrev = new Set(graph.edges.filter((e) => e.type === 'next').map((e) => e.to));
  const byId = new Map(scenes.map((s) => [s.id, s]));
  const out = [];
  const seen = new Set();
  for (const head of scenes.filter((s) => !hasPrev.has(s.id)).sort((a, b) => a.order - b.order)) {
    let cur = head.id;
    while (cur && byId.has(cur) && !seen.has(cur)) { seen.add(cur); out.push(byId.get(cur)); cur = next.get(cur); }
  }
  for (const s of scenes.sort((a, b) => a.order - b.order)) if (!seen.has(s.id)) out.push(s);
  return out;
}

/** Rebuild `next` edges and `order` from a list of scene ids (used by graph editing). */
export function reorderScenes(graph, sceneIds) {
  const nodes = graph.nodes.map((n) => (n.type === 'scene' ? { ...n, order: sceneIds.indexOf(n.id) } : n))
    .filter((n) => n.type !== 'scene' || n.order >= 0);
  const edges = graph.edges.filter((e) => e.type !== 'next' && (e.type !== 'mentions' || sceneIds.includes(e.from)));
  for (let i = 1; i < sceneIds.length; i++) edges.push({ from: sceneIds[i - 1], to: sceneIds[i], type: 'next' });
  return { nodes, edges };
}

/** Timeline for playback: scenes with start times, mentioned phrases. */
export function timeline(graph) {
  let t = 0;
  return orderedScenes(graph).map((s) => {
    const phrases = graph.edges.filter((e) => e.type === 'mentions' && e.from === s.id).map((e) => e.phrase);
    const item = { id: s.id, text: s.text, start: t, duration: s.duration, framing: s.framing, effect: s.effect, box: s.box, phrases };
    t += s.duration;
    return item;
  });
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * tool_3 translate: turn the final state into r12, a self-contained multimodal presentation
 * (figure + animated emphasis + captions + spoken narration via Web Speech).
 */
export function translate({ graph, figure, title = 'Narrated figure' }) {
  const data = { title, scenes: timeline(graph), image: figure.dataUrl };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#1d1f23;color:#eee;display:flex;flex-direction:column;align-items:center}
h1{font-size:18px;font-weight:600;margin:16px}
canvas{background:#fff;max-width:96vw;border-radius:6px}
#cap{min-height:3.2em;max-width:900px;margin:12px 16px;font-size:20px;text-align:center}
#cap mark{background:#e8590c;color:#fff;border-radius:3px;padding:0 3px}
.bar{display:flex;gap:8px;align-items:center;margin-bottom:24px}
button{font:inherit;padding:6px 14px;border-radius:6px;border:0;background:#e8590c;color:#fff;cursor:pointer}
input[type=range]{width:320px}
</style></head><body>
<h1>${esc(title)}</h1>
<canvas id="cv" width="960" height="600"></canvas>
<div id="cap"></div>
<div class="bar"><button id="play">Play</button><input id="seek" type="range" min="0" max="1000" value="0">
<label><input id="speak" type="checkbox" checked> Voice</label></div>
<script>
const DATA = ${JSON.stringify(data).replace(/</g, '\\u003c')};
${drawScene.toString()}
const cv=document.getElementById('cv'),ctx=cv.getContext('2d'),cap=document.getElementById('cap');
const total=DATA.scenes.reduce((a,s)=>a+s.duration,0)||1;
const img=new Image();img.src=DATA.image;
let t=0,playing=false,last=0,spoken=-1;
img.onload=()=>{const r=img.naturalWidth/img.naturalHeight;cv.height=Math.round(cv.width/Math.max(0.5,Math.min(r,3)));frame();};
function idx(){let i=DATA.scenes.findIndex(s=>t<s.start+s.duration);return i<0?DATA.scenes.length-1:i;}
function esc(s){return s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}
function caption(s){const low=s.text.toLowerCase(),marks=[];for(const p of s.phrases){if(!p)continue;const i=low.indexOf(p.toLowerCase());if(i>=0&&!marks.some(m=>i<m[1]&&i+p.length>m[0]))marks.push([i,i+p.length]);}
marks.sort((a,b)=>a[0]-b[0]);let h='',k=0;for(const [a,b] of marks){h+=esc(s.text.slice(k,a))+'<mark>'+esc(s.text.slice(a,b))+'</mark>';k=b;}return h+esc(s.text.slice(k));}
function frame(){const i=idx(),s=DATA.scenes[i];if(!s)return;const p=(t-s.start)/s.duration;
drawScene(ctx,img,s,DATA.scenes[i-1]||null,p,t);cap.innerHTML=caption(s);document.getElementById('seek').value=Math.round(t/total*1000);
if(playing&&spoken!==i&&document.getElementById('speak').checked&&'speechSynthesis'in window){spoken=i;speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(s.text));}}
function loop(now){if(!playing)return;t+=(now-last)/1000;last=now;if(t>=total){t=total-0.001;playing=false;document.getElementById('play').textContent='Replay';}frame();requestAnimationFrame(loop);}
document.getElementById('play').onclick=()=>{if(playing){playing=false;speechSynthesis&&speechSynthesis.cancel();document.getElementById('play').textContent='Play';return;}
if(t>=total-0.01)t=0;playing=true;spoken=-1;last=performance.now();document.getElementById('play').textContent='Pause';requestAnimationFrame(loop);};
document.getElementById('seek').oninput=e=>{t=e.target.value/1000*total;spoken=-1;frame();};
</script></body></html>`;
}
