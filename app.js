/* Shot Designer — main application
 * Plain-JS, SVG canvas, browser-storage with downloadable JSON saves,
 * PDF export 6-shots-per-A4, and StudioBinder script parsing.
 */
(function () {
'use strict';

/* ----------- Constants & helpers ----------- */
const SVG_NS = 'http://www.w3.org/2000/svg';
const STORAGE_KEY = 'shotdesigner.v1';
const DEFAULT_ACTOR_COLORS = [
  '#e63946', '#1d4ed8', '#16a34a', '#d97706', '#7c3aed',
  '#0891b2', '#be185d', '#475569'
];
const CANVAS_W = 1000;
const CANVAS_H = 700;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const uid = (p = 'id') => p + '_' + Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function el(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) {
    if (attrs[k] === false || attrs[k] == null) continue;
    node.setAttribute(k, attrs[k]);
  }
  for (const c of [].concat(children)) {
    if (c == null) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

function tag(name, attrs = {}, children = []) {
  const node = document.createElement(name);
  for (const k in attrs) {
    if (k === 'class') node.className = attrs[k];
    else if (k === 'on' && typeof attrs[k] === 'object') {
      for (const ev in attrs[k]) node.addEventListener(ev, attrs[k][ev]);
    } else if (k.startsWith('data-')) node.setAttribute(k, attrs[k]);
    else if (attrs[k] !== false && attrs[k] != null) node[k] = attrs[k];
  }
  for (const c of [].concat(children)) {
    if (c == null || c === false) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

function showToast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

/* ----------- State ----------- */
const state = {
  projectName: 'Untitled project',
  actors: [],            // [{id, name, color}]
  shots: [],             // [{id, title, description, elements:[], dialogueLineIds:[]}]
  script: { lines: [] }, // parsed dialogue lines: [{id, character, parenthetical, text}]
  ui: {
    activeShotId: null,
    selectedElementId: null,
    tool: 'select'
  }
};

function newShot() {
  return {
    id: uid('shot'),
    title: '',
    description: '',
    elements: [],
    dialogueLineIds: []
  };
}

function newActor(name, color) {
  return { id: uid('actor'), name: name || 'Actor', color: color || pickActorColor() };
}

function pickActorColor() {
  const used = new Set(state.actors.map(a => a.color));
  for (const c of DEFAULT_ACTOR_COLORS) if (!used.has(c)) return c;
  // fallback random
  return '#' + Math.floor(Math.random()*0xffffff).toString(16).padStart(6, '0');
}

function activeShot() {
  return state.shots.find(s => s.id === state.ui.activeShotId) || state.shots[0];
}

function selectedElement() {
  const s = activeShot(); if (!s) return null;
  return s.elements.find(e => e.id === state.ui.selectedElementId) || null;
}

/* ----------- Persistence ----------- */
function save() {
  try {
    const data = {
      projectName: state.projectName,
      actors: state.actors,
      shots: state.shots,
      script: state.script
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    // Quota / private mode etc — silent
  }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    Object.assign(state, {
      projectName: data.projectName || 'Untitled project',
      actors: Array.isArray(data.actors) ? data.actors : [],
      shots: Array.isArray(data.shots) && data.shots.length ? data.shots : [newShot()],
      script: data.script || { lines: [] }
    });
    state.ui.activeShotId = state.shots[0].id;
    return true;
  } catch (e) { return false; }
}

function downloadJSON() {
  const data = {
    _format: 'shot-designer-project',
    _version: 1,
    projectName: state.projectName,
    actors: state.actors,
    shots: state.shots,
    script: state.script
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = (state.projectName || 'shot-designer-project').replace(/[^\w\-]+/g, '_') + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
  showToast('Project saved to your downloads');
}

function loadFromFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || !Array.isArray(data.shots)) throw new Error('bad file');
      state.projectName = data.projectName || 'Untitled project';
      state.actors = data.actors || [];
      state.shots = data.shots.length ? data.shots : [newShot()];
      state.script = data.script || { lines: [] };
      state.ui.activeShotId = state.shots[0].id;
      state.ui.selectedElementId = null;
      save(); renderAll();
      showToast('Project loaded');
    } catch (e) { showToast('Could not open that file'); }
  };
  reader.readAsText(file);
}

/* ----------- Initial state seed ----------- */
function seedIfEmpty() {
  if (!state.shots.length) {
    state.shots.push(newShot());
    state.ui.activeShotId = state.shots[0].id;
  }
  if (!state.actors.length) {
    state.actors.push(newActor('Actor 1', DEFAULT_ACTOR_COLORS[0]));
  }
}

/* ============================================
   Rendering
   ============================================ */

function renderAll() {
  $('#project-name').value = state.projectName;
  renderShotList();
  renderActorRoster();
  renderInspector();
  renderCanvas();
  renderToolbar();
}

/* ---- Shot list ---- */
function renderShotList() {
  const list = $('#shot-list');
  list.innerHTML = '';
  state.shots.forEach((shot, i) => {
    const li = tag('li', {
      class: shot.id === state.ui.activeShotId ? 'active' : '',
      on: { click: (e) => {
        // Don't switch shots when clicking row buttons
        if (e.target.closest('.shot-del') || e.target.closest('.shot-dup')) return;
        switchShot(shot.id);
      }}
    }, [
      tag('span', { class: 'shot-num' }, [String(i + 1)]),
      tag('span', { class: 'shot-name' }, [shot.title || `Shot ${i + 1}`]),
      tag('button', {
        class: 'shot-dup',
        title: 'Duplicate shot — copies elements & dialogue into a new shot below',
        on: { click: () => duplicateShotById(shot.id) }
      }, ['⎘']),
      tag('button', {
        class: 'shot-del',
        title: 'Delete shot',
        on: { click: () => deleteShot(shot.id) }
      }, ['×'])
    ]);
    list.appendChild(li);
  });
}

function switchShot(id) {
  state.ui.activeShotId = id;
  state.ui.selectedElementId = null;
  renderAll();
}

function addShot() {
  const s = newShot();
  state.shots.push(s);
  state.ui.activeShotId = s.id;
  state.ui.selectedElementId = null;
  save(); renderAll();
}

function deleteShot(id) {
  if (state.shots.length === 1) { showToast('At least one shot is required'); return; }
  if (!confirm('Delete this shot?')) return;
  const idx = state.shots.findIndex(s => s.id === id);
  state.shots.splice(idx, 1);
  if (state.ui.activeShotId === id) {
    state.ui.activeShotId = state.shots[Math.max(0, idx - 1)].id;
  }
  save(); renderAll();
}

function duplicateShotById(id) {
  const idx = state.shots.findIndex(s => s.id === id);
  if (idx < 0) return;
  const shot = state.shots[idx];
  // Deep clone, then re-key the shot ID and every element ID so nothing
  // is shared by reference between the original and the copy.
  const copy = JSON.parse(JSON.stringify(shot));
  copy.id = uid('shot');
  copy.elements.forEach(e => { e.id = uid('el'); });
  // dialogueLineIds reference script line IDs and SHOULD stay the same —
  // the duplicate covers the same dialogue by default.
  state.shots.splice(idx + 1, 0, copy);
  state.ui.activeShotId = copy.id;
  state.ui.selectedElementId = null;
  save(); renderAll();
  showToast('Shot duplicated');
}

/* ---- Actor roster ---- */
function renderActorRoster() {
  const list = $('#actor-roster');
  list.innerHTML = '';
  state.actors.forEach((a) => {
    const li = tag('li', {}, [
      tag('span', { class: 'swatch', style: `background:${a.color}` }),
      tag('input', {
        type: 'text', value: a.name,
        on: { input: (e) => { a.name = e.target.value; save(); renderShotList(); renderCanvas(); } }
      }),
      tag('input', {
        type: 'color', value: a.color,
        on: { input: (e) => { a.color = e.target.value; save(); renderActorRoster(); renderCanvas(); } }
      }),
      tag('button', {
        class: 'actor-del', title: 'Remove actor',
        on: { click: () => removeActor(a.id) }
      }, ['×'])
    ]);
    list.appendChild(li);
  });
}

function addActor() {
  state.actors.push(newActor(`Actor ${state.actors.length + 1}`));
  save(); renderActorRoster();
}

function removeActor(id) {
  if (!confirm('Remove this actor from the roster? Existing actor markers on the canvas will remain.')) return;
  state.actors = state.actors.filter(a => a.id !== id);
  save(); renderActorRoster();
}

/* ---- Inspector ---- */
function renderInspector() {
  const shot = activeShot();
  const idx = state.shots.indexOf(shot);
  $('#shot-heading').textContent = `Shot ${idx + 1}`;
  $('#shot-title').value = shot.title || '';
  $('#shot-description').value = shot.description || '';

  const dlist = $('#shot-dialogue');
  dlist.innerHTML = '';
  shot.dialogueLineIds.forEach((lineId) => {
    const ln = state.script.lines.find(l => l.id === lineId);
    if (!ln) return;
    dlist.appendChild(tag('li', {}, [
      tag('div', { class: 'who' }, [ln.character]),
      ln.parenthetical ? tag('div', { class: 'par' }, [ln.parenthetical]) : null,
      tag('div', { class: 'what' }, [ln.text]),
      tag('button', {
        class: 'remove', title: 'Remove from shot',
        on: { click: () => {
          shot.dialogueLineIds = shot.dialogueLineIds.filter(id => id !== lineId);
          save(); renderInspector();
        }}
      }, ['×'])
    ]));
  });

  renderProperties();
}

function renderProperties() {
  const wrap = $('#properties');
  wrap.innerHTML = '';
  const e = selectedElement();
  if (!e) {
    wrap.appendChild(tag('p', { class: 'hint' }, ['Select an element on the canvas to edit its properties.']));
    return;
  }
  const rows = [];
  const addRow = (label, input) => rows.push(tag('div', { class: 'row' }, [tag('label', {}, [label]), input]));

  if (e.type === 'actor') {
    addRow('Actor', actorSelect(e));
    addRow('Label', textInput(e, 'label', 'optional override'));
  } else if (e.type === 'camera') {
    addRow('Label', textInput(e, 'label', 'CAM 1'));
    addRow('Rotation', numberInput(e, 'rotation', { min: 0, max: 359, step: 5 }));
  } else if (e.type === 'object') {
    addRow('Label', textInput(e, 'label', 'desk, chair…'));
  } else if (e.type === 'text') {
    addRow('Text', textInput(e, 'text', ''));
  } else if (e.type === 'wall' || e.type === 'door') {
    // No extra props for now
    rows.push(tag('p', { class: 'hint' }, ['Drag the endpoints to resize.']));
  } else if (e.type === 'arrow' || e.type === 'movement') {
    addRow('Label', textInput(e, 'label', 'optional'));
  }

  rows.push(tag('div', { class: 'row' }, [
    tag('label', {}, ['']),
    tag('button', {
      class: 'btn btn-small',
      on: { click: () => deleteSelected() }
    }, ['Delete'])
  ]));
  rows.forEach(r => wrap.appendChild(r));
}

function actorSelect(e) {
  const sel = tag('select', {
    on: { change: (ev) => { e.actorId = ev.target.value; save(); renderCanvas(); } }
  });
  sel.appendChild(tag('option', { value: '' }, ['—']));
  state.actors.forEach(a => {
    const o = tag('option', { value: a.id }, [a.name]);
    if (a.id === e.actorId) o.selected = true;
    sel.appendChild(o);
  });
  return sel;
}
function textInput(e, key, placeholder) {
  return tag('input', {
    type: 'text', value: e[key] || '', placeholder: placeholder || '',
    on: { input: (ev) => { e[key] = ev.target.value; save(); renderCanvas(); } }
  });
}
function numberInput(e, key, opts = {}) {
  return tag('input', {
    type: 'number', value: e[key] || 0,
    min: opts.min, max: opts.max, step: opts.step || 1,
    on: { input: (ev) => { e[key] = Number(ev.target.value || 0); save(); renderCanvas(); } }
  });
}

/* ============================================
   Toolbar / tools
   ============================================ */
function setTool(tool) {
  state.ui.tool = tool;
  if (tool !== 'select') state.ui.selectedElementId = null;
  renderToolbar(); renderCanvas(); renderProperties();
}
function renderToolbar() {
  $$('.tool[data-tool]').forEach(b => {
    b.classList.toggle('active', b.dataset.tool === state.ui.tool);
  });
  const c = $('#canvas');
  c.classList.toggle('tool-select', state.ui.tool === 'select');
}

/* ============================================
   Canvas rendering
   ============================================ */

function renderCanvas() {
  const layer = $('#layer-elements');
  const overlay = $('#layer-overlay');
  layer.innerHTML = ''; overlay.innerHTML = '';
  const shot = activeShot(); if (!shot) return;
  shot.elements.forEach(e => layer.appendChild(elementToSVG(e, false)));

  // selection overlay
  const sel = selectedElement();
  if (sel) {
    const { bbox, handles } = elementSelectionGeom(sel);
    overlay.appendChild(el('rect', {
      class: 'selected-halo',
      x: bbox.x - 4, y: bbox.y - 4,
      width: bbox.w + 8, height: bbox.h + 8,
      rx: 4, ry: 4
    }));
    handles.forEach(h => overlay.appendChild(h));
  }
}

function elementToSVG(e, forExport) {
  switch (e.type) {
    case 'actor': return svgActor(e);
    case 'camera': return svgCamera(e);
    case 'arrow': return svgArrow(e, false);
    case 'movement': return svgArrow(e, true);
    case 'wall': return svgWall(e);
    case 'door': return svgDoor(e);
    case 'object': return svgObject(e);
    case 'text': return svgText(e);
  }
  return el('g');
}

function svgActor(e) {
  const actor = state.actors.find(a => a.id === e.actorId);
  const color = actor ? actor.color : '#666';
  const label = e.label || (actor ? actor.name : 'Actor');
  const initials = label.split(/\s+/).map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';
  const g = el('g', { class: 'actor', 'data-id': e.id, transform: `translate(${e.x}, ${e.y})` });
  g.appendChild(el('circle', { r: 22, fill: color }));
  g.appendChild(el('text', {}, [initials]));
  g.appendChild(el('text', { y: 36, fill: '#1f2937', 'font-weight': 500 }, [label]));
  return g;
}

function svgCamera(e) {
  // Wedge pointing right (+x), rotated by e.rotation
  const r = e.rotation || 0;
  const g = el('g', { class: 'camera', 'data-id': e.id, transform: `translate(${e.x}, ${e.y}) rotate(${r})` });
  // body
  g.appendChild(el('rect', { x: -14, y: -10, width: 22, height: 20, rx: 3, fill: '#1f2937' }));
  // lens / view cone
  g.appendChild(el('path', { d: 'M 8 -8 L 28 -22 L 28 22 L 8 8 Z', fill: '#1f2937', 'fill-opacity': 0.15, stroke: '#1f2937', 'stroke-width': 1.5 }));
  g.appendChild(el('circle', { cx: 0, cy: 0, r: 4, fill: '#fff' }));
  if (e.label) {
    g.appendChild(el('text', {
      x: 0, y: 28, 'text-anchor': 'middle', fill: '#1f2937', 'font-size': 12, 'font-weight': 600,
      transform: `rotate(${-r})`
    }, [e.label]));
  }
  return g;
}

function svgArrow(e, dashed) {
  const g = el('g', { class: dashed ? 'shot-move' : 'shot-arrow', 'data-id': e.id });
  const lineCls = dashed ? 'shot-move' : 'shot-arrow';
  const marker = dashed ? 'arrowhead-move' : 'arrowhead';
  g.appendChild(el('line', {
    x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
    class: lineCls,
    'marker-end': `url(#${marker})`
  }));
  if (e.label) {
    const mx = (e.x1 + e.x2) / 2, my = (e.y1 + e.y2) / 2;
    g.appendChild(el('text', { x: mx, y: my - 6, 'text-anchor': 'middle', class: 'label-text' }, [e.label]));
  }
  return g;
}

function svgWall(e) {
  const g = el('g', { 'data-id': e.id });
  g.appendChild(el('line', { x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, class: 'wall' }));
  return g;
}

function svgDoor(e) {
  // A door is drawn as a small wall section with an arc indicating swing
  const g = el('g', { 'data-id': e.id, transform: `translate(${e.x}, ${e.y}) rotate(${e.rotation || 0})` });
  const w = e.width || 50;
  // jamb
  g.appendChild(el('line', { x1: 0, y1: 0, x2: 0, y2: 0, class: 'wall' })); // anchor
  g.appendChild(el('line', { x1: 0, y1: -3, x2: 0, y2: 3, class: 'wall' })); // hinge tick
  // swing arc
  g.appendChild(el('path', { d: `M ${w} 0 A ${w} ${w} 0 0 0 0 -${w}`, class: 'door' }));
  // door panel
  g.appendChild(el('line', { x1: 0, y1: 0, x2: 0, y2: -w, class: 'door' }));
  return g;
}

function svgObject(e) {
  const g = el('g', { class: 'object', 'data-id': e.id });
  const x = e.x, y = e.y, w = e.w || 80, h = e.h || 50;
  g.appendChild(el('rect', { x, y, width: w, height: h, rx: 3 }));
  g.appendChild(el('text', { x: x + w/2, y: y + h/2 }, [e.label || 'Object']));
  return g;
}

function svgText(e) {
  const g = el('g', { 'data-id': e.id });
  g.appendChild(el('text', { x: e.x, y: e.y, class: 'label-text' }, [e.text || 'Label']));
  return g;
}

/* Bounding boxes for selection */
function elementSelectionGeom(e) {
  let bbox = { x: 0, y: 0, w: 0, h: 0 };
  const handles = [];
  switch (e.type) {
    case 'actor':   bbox = { x: e.x - 24, y: e.y - 24, w: 48, h: 60 }; break;
    case 'camera': {
      bbox = { x: e.x - 30, y: e.y - 24, w: 60, h: 50 };
      // Rotation handle — sits on a 50px circle around the camera, in the
      // direction the camera is currently pointing. Drag it to rotate.
      const rad = ((e.rotation || 0) * Math.PI) / 180;
      const hx = e.x + Math.cos(rad) * 50;
      const hy = e.y + Math.sin(rad) * 50;
      handles.push(makeHandle(hx, hy, (_dx, _dy, p) => {
        if (!p) return;
        const ang = Math.atan2(p.y - e.y, p.x - e.x) * 180 / Math.PI;
        e.rotation = Math.round(ang);
      }, 'rotate'));
      break;
    }
    case 'object':  bbox = { x: e.x, y: e.y, w: e.w || 80, h: e.h || 50 };
                    handles.push(makeHandle(bbox.x + bbox.w, bbox.y + bbox.h, (dx, dy) => {
                      e.w = Math.max(20, (e.w || 80) + dx);
                      e.h = Math.max(20, (e.h || 50) + dy);
                    })); break;
    case 'text':    bbox = { x: e.x - 4, y: e.y - 16, w: estimateTextWidth(e.text || 'Label') + 8, h: 22 }; break;
    case 'arrow':
    case 'movement':
    case 'wall':    {
      const minx = Math.min(e.x1, e.x2), miny = Math.min(e.y1, e.y2);
      const maxx = Math.max(e.x1, e.x2), maxy = Math.max(e.y1, e.y2);
      bbox = { x: minx - 6, y: miny - 6, w: maxx - minx + 12, h: maxy - miny + 12 };
      handles.push(makeHandle(e.x1, e.y1, (dx, dy) => { e.x1 += dx; e.y1 += dy; }));
      handles.push(makeHandle(e.x2, e.y2, (dx, dy) => { e.x2 += dx; e.y2 += dy; }));
      break;
    }
    case 'door': {
      const w = e.width || 50;
      bbox = { x: e.x - w, y: e.y - w, w: w * 2, h: w * 2 };
      // Rotation handle for the door's hinge orientation
      const rad = ((e.rotation || 0) * Math.PI) / 180;
      const hx = e.x + Math.cos(rad) * (w + 14);
      const hy = e.y + Math.sin(rad) * (w + 14);
      handles.push(makeHandle(hx, hy, (_dx, _dy, p) => {
        if (!p) return;
        const ang = Math.atan2(p.y - e.y, p.x - e.x) * 180 / Math.PI;
        e.rotation = Math.round(ang);
      }, 'rotate'));
      break;
    }
  }
  return { bbox, handles };
}

function estimateTextWidth(s) { return Math.max(20, s.length * 7); }

function makeHandle(x, y, onDrag, kind) {
  const attrs = { class: 'handle' + (kind ? ' handle-' + kind : ''), cx: x, cy: y, r: kind === 'rotate' ? 7 : 5 };
  const c = el('circle', attrs);
  c.__handleDrag = onDrag;
  if (kind === 'rotate') {
    // Draw a small ring inside so it visually reads as "rotate"
    c.setAttribute('fill', '#fff');
  }
  return c;
}

/* ============================================
   Canvas interaction
   ============================================ */

let drag = null;

function svgPoint(evt) {
  const svg = $('#canvas');
  const pt = svg.createSVGPoint();
  pt.x = evt.clientX; pt.y = evt.clientY;
  const ctm = svg.getScreenCTM();
  if (!ctm) return { x: 0, y: 0 };
  const local = pt.matrixTransform(ctm.inverse());
  return { x: local.x, y: local.y };
}

function findElementAt(p) {
  const shot = activeShot();
  // iterate in reverse (topmost first)
  for (let i = shot.elements.length - 1; i >= 0; i--) {
    const e = shot.elements[i];
    if (hitTest(e, p)) return e;
  }
  return null;
}

function hitTest(e, p) {
  switch (e.type) {
    case 'actor':
      return Math.hypot(p.x - e.x, p.y - e.y) <= 26;
    case 'camera':
      return Math.abs(p.x - e.x) <= 22 && Math.abs(p.y - e.y) <= 22;
    case 'object': {
      const w = e.w || 80, h = e.h || 50;
      return p.x >= e.x && p.x <= e.x + w && p.y >= e.y && p.y <= e.y + h;
    }
    case 'text':
      return Math.abs(p.x - e.x) < estimateTextWidth(e.text || 'Label') / 2 + 20 && Math.abs(p.y - e.y) < 14;
    case 'arrow':
    case 'movement':
    case 'wall':
      return distanceToSegment(p, { x: e.x1, y: e.y1 }, { x: e.x2, y: e.y2 }) <= 8;
    case 'door': {
      const w = e.width || 50;
      return Math.hypot(p.x - e.x, p.y - e.y) <= w;
    }
  }
  return false;
}

function distanceToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/* Add a new element of the current tool */
function addElementAt(tool, p) {
  const shot = activeShot();
  let e = null;
  switch (tool) {
    case 'actor': {
      // Pick the first roster actor that isn't already on this shot.
      // If everyone's already placed (or there's only one in the roster),
      // fall back to the first actor — the user can re-assign in the panel.
      const placedIds = new Set(
        shot.elements.filter(x => x.type === 'actor').map(x => x.actorId)
      );
      let actor = state.actors.find(a => !placedIds.has(a.id));
      if (!actor) actor = state.actors[0];
      e = { id: uid('el'), type: 'actor', x: p.x, y: p.y, actorId: actor ? actor.id : null, label: '' };
      break;
    }
    case 'camera':
      e = { id: uid('el'), type: 'camera', x: p.x, y: p.y, rotation: 0, label: 'CAM ' + ((shot.elements.filter(x => x.type === 'camera').length) + 1) };
      break;
    case 'object':
      e = { id: uid('el'), type: 'object', x: p.x - 40, y: p.y - 25, w: 80, h: 50, label: 'Object' };
      break;
    case 'text':
      e = { id: uid('el'), type: 'text', x: p.x, y: p.y, text: 'Label' };
      break;
    case 'door':
      e = { id: uid('el'), type: 'door', x: p.x, y: p.y, width: 50, rotation: 0 };
      break;
    // arrow/movement/wall handled via drag-to-create
  }
  if (e) {
    shot.elements.push(e);
    state.ui.selectedElementId = e.id;
    // Tools are sticky: keep the same tool active so users can place several in a row.
    // Press Esc or click the Select tool to stop placing.
    save();
  }
  return e;
}

function startDragCreate(tool, p) {
  const shot = activeShot();
  let e;
  if (tool === 'arrow') e = { id: uid('el'), type: 'arrow', x1: p.x, y1: p.y, x2: p.x + 1, y2: p.y + 1, label: '' };
  else if (tool === 'movement') e = { id: uid('el'), type: 'movement', x1: p.x, y1: p.y, x2: p.x + 1, y2: p.y + 1, label: '' };
  else if (tool === 'wall') e = { id: uid('el'), type: 'wall', x1: p.x, y1: p.y, x2: p.x + 1, y2: p.y + 1 };
  if (!e) return null;
  shot.elements.push(e);
  state.ui.selectedElementId = e.id;
  return e;
}

function deleteSelected() {
  const shot = activeShot();
  const id = state.ui.selectedElementId;
  if (!id) return;
  shot.elements = shot.elements.filter(x => x.id !== id);
  state.ui.selectedElementId = null;
  save(); renderAll();
}

function bindCanvasEvents() {
  const svg = $('#canvas');

  svg.addEventListener('mousedown', (evt) => {
    const p = svgPoint(evt);
    const tool = state.ui.tool;

    // Handle drag of overlay handles
    if (evt.target.classList && evt.target.classList.contains('handle')) {
      const node = evt.target;
      drag = { type: 'handle', start: p, last: p, fn: node.__handleDrag };
      evt.preventDefault();
      return;
    }

    if (tool === 'select') {
      const hit = findElementAt(p);
      if (hit) {
        state.ui.selectedElementId = hit.id;
        drag = { type: 'move', start: p, last: p, target: hit };
        renderAll();
      } else {
        state.ui.selectedElementId = null;
        renderAll();
      }
      return;
    }

    // Tool placement
    if (tool === 'arrow' || tool === 'movement' || tool === 'wall') {
      const e = startDragCreate(tool, p);
      drag = { type: 'create-line', start: p, last: p, target: e };
      renderCanvas();
      return;
    }

    // Single-click placement
    addElementAt(tool, p);
    renderAll();
  });

  window.addEventListener('mousemove', (evt) => {
    if (!drag) return;
    const p = svgPoint(evt);
    const dx = p.x - drag.last.x, dy = p.y - drag.last.y;
    drag.last = p;
    if (drag.type === 'move') {
      moveElementBy(drag.target, dx, dy);
      renderCanvas();
    } else if (drag.type === 'create-line') {
      drag.target.x2 = p.x; drag.target.y2 = p.y;
      // shift => snap to horizontal/vertical for walls
      if (evt.shiftKey || drag.target.type === 'wall') {
        const ax = Math.abs(p.x - drag.target.x1);
        const ay = Math.abs(p.y - drag.target.y1);
        if (drag.target.type === 'wall') {
          if (ax > ay) drag.target.y2 = drag.target.y1; else drag.target.x2 = drag.target.x1;
        }
      }
      renderCanvas();
    } else if (drag.type === 'handle') {
      drag.fn(dx, dy, p);
      renderCanvas();
    }
  });

  window.addEventListener('mouseup', () => {
    if (!drag) return;
    if (drag.type === 'create-line') {
      const t = drag.target;
      // If it's a tiny accidental drag, give it some default length
      if (Math.hypot(t.x2 - t.x1, t.y2 - t.y1) < 6) {
        t.x2 = t.x1 + 80; t.y2 = t.y1;
      }
      // Tools are sticky — leave the line tool active so multiple arrows / walls
      // can be drawn in a row. Press Esc or click Select to stop.
    }
    drag = null;
    save(); renderAll();
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (evt) => {
    const tag = (evt.target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const map = { v: 'select', a: 'actor', c: 'camera', r: 'arrow', m: 'movement', w: 'wall', d: 'door', o: 'object', t: 'text' };
    if (map[evt.key]) { setTool(map[evt.key]); evt.preventDefault(); }
    if (evt.key === 'Delete' || evt.key === 'Backspace') {
      if (state.ui.selectedElementId) { deleteSelected(); evt.preventDefault(); }
    }
    if (evt.key === 'Escape') { state.ui.selectedElementId = null; setTool('select'); }
  });
}

function moveElementBy(e, dx, dy) {
  if ('x' in e) e.x += dx;
  if ('y' in e) e.y += dy;
  if ('x1' in e) { e.x1 += dx; e.y1 += dy; }
  if ('x2' in e) { e.x2 += dx; e.y2 += dy; }
}

/* ============================================
   StudioBinder PDF script parsing
   ============================================ */

async function importScriptPDF(file) {
  if (!window.pdfjsLib) { showToast('PDF library not loaded'); return; }
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const allLines = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    // Group items into lines by y-coord
    const items = content.items
      .map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5] }))
      .filter(it => it.str.trim().length || it.str === '');
    // sort by y desc (PDF y origin is bottom), then x
    items.sort((a, b) => (b.y - a.y) || (a.x - b.x));
    let curY = null, curLine = null;
    for (const it of items) {
      if (curY == null || Math.abs(it.y - curY) > 3) {
        if (curLine) allLines.push(curLine);
        curLine = { y: it.y, x: it.x, text: it.str };
        curY = it.y;
      } else {
        curLine.text += it.str;
      }
    }
    if (curLine) allLines.push(curLine);
  }
  // Now parse into dialogue entries
  const lines = parseScriptLines(allLines);
  state.script = { lines };
  save();
  showToast(`Imported ${lines.length} dialogue lines from script`);
}

function parseScriptLines(rawLines) {
  // Action margin = smallest x with at least 3 occurrences (excluding very-near-0 which are
  // page numbers / scene headings). Most common ≠ leftmost — dialogue is often more frequent
  // than action, so we have to take the leftmost meaningful column.
  const xCounts = {};
  rawLines.forEach(l => {
    if (!l.text || !l.text.trim()) return;
    const k = Math.round((l.x || 0) / 2) * 2;
    xCounts[k] = (xCounts[k] || 0) + 1;
  });
  const sortedXs = Object.keys(xCounts).map(Number).sort((a, b) => a - b);
  let actionX = null;
  for (const x of sortedXs) {
    if (xCounts[x] >= 3 && x >= 4) { actionX = x; break; }
  }
  if (actionX == null) actionX = sortedXs[0] || 0;

  const isScene = (t) => /^\s*\d*\s*(INT|EXT|EST|I\/E|INT\.\/EXT)\.?\b/.test(t);
  const isCharacterCue = (t, x) => {
    const trimmed = t.trim().replace(/\s*\(CONT'?D\)\s*$/i, '');
    if (!trimmed || trimmed.length > 40) return false;
    if (isScene(trimmed)) return false;
    if (!/[A-Z]/.test(trimmed)) return false;          // must contain a letter
    if (/[a-z]/.test(trimmed)) return false;           // cannot contain lowercase
    if (x < actionX + 20) return false;                // must be indented past action
    if (!/^[A-Z][A-Z0-9 .,'\-\/&()\#]*$/.test(trimmed)) return false;
    if (/^(FADE|CUT|DISSOLVE|SMASH|TITLE|END)\b/.test(trimmed)) return false;
    return true;
  };

  const out = [];
  let mode = 'action';
  let cur = null;

  for (let i = 0; i < rawLines.length; i++) {
    const ln = rawLines[i];
    const text = (ln.text || '').replace(/\s+/g, ' ').trim();
    const x = ln.x || 0;

    if (!text) {
      if (cur && cur.text.length) { out.push(cur); cur = null; }
      mode = 'action';
      continue;
    }

    if (isCharacterCue(text, x)) {
      if (cur && cur.text.length) out.push(cur);
      cur = {
        id: uid('dl'),
        character: text.replace(/\s*\(CONT'?D\)\s*$/i, '').trim(),
        parenthetical: '',
        text: ''
      };
      mode = 'dialogue';
      continue;
    }

    if (mode === 'dialogue') {
      // Parenthetical (allow trailing whitespace already trimmed; tolerate leading "( ")
      const par = text.match(/^\(\s*(.*?)\s*\)\s*$/);
      if (par && cur && !cur.text) {
        cur.parenthetical = (cur.parenthetical ? cur.parenthetical + ' ' : '') + par[1].trim();
        continue;
      }
      // End of dialogue: line back at action margin
      if (x <= actionX + 8 && !/^\(/.test(text)) {
        if (cur && cur.text.length) out.push(cur);
        cur = null;
        mode = 'action';
        continue;
      }
      // Dialogue continuation
      if (cur) cur.text = (cur.text ? cur.text + ' ' : '') + text;
    }
  }
  if (cur && cur.text.length) out.push(cur);
  return out;
}

/* Dialogue picker modal */
function openDialoguePicker() {
  const modal = $('#dialogue-modal');
  const list = $('#dialogue-modal-list');
  list.innerHTML = '';
  if (!state.script.lines.length) {
    list.appendChild(tag('p', { class: 'hint' },
      ['No script imported yet. Click "Import script…" in the top bar to load a StudioBinder PDF.']));
  } else {
    const shot = activeShot();
    const already = new Set(shot.dialogueLineIds);
    state.script.lines.forEach(ln => {
      const id = `pick_${ln.id}`;
      const checkbox = tag('input', { type: 'checkbox', id });
      if (already.has(ln.id)) { checkbox.checked = true; checkbox.disabled = true; }
      const row = tag('div', { class: 'row' }, [
        checkbox,
        tag('label', { htmlFor: id }, [
          tag('div', { class: 'who' }, [ln.character]),
          ln.parenthetical ? tag('div', { class: 'par' }, [`(${ln.parenthetical})`]) : null,
          tag('div', { class: 'what' }, [ln.text])
        ])
      ]);
      list.appendChild(row);
    });
  }
  modal.classList.remove('hidden');
}

function closeDialoguePicker() { $('#dialogue-modal').classList.add('hidden'); }

function applySelectedDialogue() {
  const shot = activeShot();
  $$('#dialogue-modal-list input[type=checkbox]').forEach(cb => {
    if (cb.checked && !cb.disabled) {
      const id = cb.id.replace(/^pick_/, '');
      if (!shot.dialogueLineIds.includes(id)) shot.dialogueLineIds.push(id);
    }
  });
  closeDialoguePicker(); save(); renderInspector();
}

/* ============================================
   PDF export — 6 shots per A4 page
   ============================================ */

async function exportPDF() {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210, pageH = 297;
  const margin = 12;

  // Cover header (project name) at top of each page
  const cellsPerPage = 6;
  const cols = 2, rows = 3;
  const headerH = 14;
  const cellW = (pageW - margin * 2) / cols;
  const cellH = (pageH - margin * 2 - headerH) / rows;

  for (let i = 0; i < state.shots.length; i++) {
    const idx = i % cellsPerPage;
    if (idx === 0) {
      if (i > 0) pdf.addPage();
      // Header
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11);
      pdf.text(state.projectName || 'Shot Designer', margin, margin + 6);
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
      pdf.text(`Page ${Math.floor(i / cellsPerPage) + 1} of ${Math.ceil(state.shots.length / cellsPerPage)}`,
               pageW - margin, margin + 6, { align: 'right' });
      pdf.setDrawColor(220); pdf.line(margin, margin + 9, pageW - margin, margin + 9);
    }
    const col = idx % cols, row = Math.floor(idx / cols);
    const cx = margin + col * cellW;
    const cy = margin + headerH + row * cellH;
    drawShotCell(pdf, state.shots[i], i + 1, cx, cy, cellW, cellH);
  }

  pdf.save(((state.projectName || 'shots').replace(/[^\w\-]+/g, '_')) + '.pdf');
  showToast('PDF exported');
}

function drawShotCell(pdf, shot, num, x, y, w, h) {
  // Cell border
  pdf.setDrawColor(190);
  pdf.roundedRect(x + 1, y + 1, w - 2, h - 2, 1.5, 1.5, 'S');

  const padX = 3, padY = 4;
  // Shot number + title
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10);
  const numText = `Shot ${num}`;
  pdf.text(numText, x + padX, y + padY + 3.5);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
  const titleX = x + padX + pdf.getTextWidth(numText) + 2;
  const titleMax = w - (titleX - x) - padX;
  const title = shot.title || '';
  pdf.text(pdf.splitTextToSize(title, titleMax), titleX, y + padY + 3.5);

  // Drawing area takes ~ top 55% of cell
  const drawX = x + padX;
  const drawY = y + padY + 6;
  const drawW = w - padX * 2;
  const drawH = h * 0.55 - 6;
  // Clip box
  pdf.setDrawColor(220);
  pdf.rect(drawX, drawY, drawW, drawH, 'S');

  // Render the shot's SVG to a temporary image and embed
  // We do this synchronously by serializing SVG to canvas
  const dataUrl = renderShotToImage(shot, drawW * 4, drawH * 4); // higher res
  if (dataUrl) {
    pdf.addImage(dataUrl, 'PNG', drawX, drawY, drawW, drawH);
  }

  // Description / notes
  const descY = drawY + drawH + 3;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8);
  pdf.text('Description', x + padX, descY);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8);
  const descText = shot.description || '';
  const descLines = pdf.splitTextToSize(descText, w - padX * 2);
  pdf.text(descLines.slice(0, 3), x + padX, descY + 3);

  // Dialogue
  const dlgY = descY + 3 + Math.min(descLines.length, 3) * 3 + 2;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(8);
  pdf.text('Dialogue', x + padX, dlgY);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5);
  const lines = shot.dialogueLineIds.map(id => state.script.lines.find(l => l.id === id)).filter(Boolean);
  let cy = dlgY + 3;
  const maxY = y + h - padY;
  for (const ln of lines) {
    if (cy >= maxY - 3) { pdf.text('…', x + padX, cy); break; }
    pdf.setFont('helvetica', 'bold');
    const who = ln.character + (ln.parenthetical ? ` (${ln.parenthetical})` : '') + ':';
    const whoLines = pdf.splitTextToSize(who, w - padX * 2);
    pdf.text(whoLines, x + padX, cy); cy += whoLines.length * 2.8;
    pdf.setFont('helvetica', 'normal');
    const what = pdf.splitTextToSize(ln.text, w - padX * 2 - 3);
    pdf.text(what, x + padX + 3, cy); cy += what.length * 2.8 + 0.5;
  }
}

function renderShotToImage(shot, w, h) {
  // Build a fresh SVG with just this shot's elements at canvas size, then rasterize via Image
  const svg = el('svg', {
    xmlns: SVG_NS, width: w, height: h,
    viewBox: `0 0 ${CANVAS_W} ${CANVAS_H}`
  });
  // simple white bg
  svg.appendChild(el('rect', { x: 0, y: 0, width: CANVAS_W, height: CANVAS_H, fill: '#fff' }));
  // defs (markers) — duplicate the markers we use
  const defs = el('defs');
  defs.innerHTML = `
    <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#1f2937" /></marker>
    <marker id="ahm" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#0d6efd" /></marker>
  `;
  svg.appendChild(defs);
  shot.elements.forEach(e => {
    const g = elementToSVG(e, true);
    // rewire markers to ah/ahm for export
    g.querySelectorAll('[marker-end]').forEach(node => {
      const m = node.getAttribute('marker-end');
      if (m && m.includes('arrowhead-move')) node.setAttribute('marker-end', 'url(#ahm)');
      else if (m) node.setAttribute('marker-end', 'url(#ah)');
    });
    svg.appendChild(g);
  });

  // Inline minimal styles since the rasterized SVG won't pull from CSS
  const style = el('style');
  style.textContent = `
    .actor circle { stroke: rgba(0,0,0,0.4); stroke-width: 1.5; }
    .actor text { font: 600 12px sans-serif; text-anchor: middle; dominant-baseline: middle; fill: #fff; }
    .actor text:nth-of-type(2) { fill: #1f2937; font-weight: 500; }
    .camera path { fill-opacity: 0.15; stroke: #1f2937; stroke-width: 1.5; }
    .camera circle { fill: #fff; }
    .wall { stroke: #1f2937; stroke-width: 6; stroke-linecap: square; }
    .door { stroke: #1f2937; stroke-width: 2; fill: none; }
    .object rect { fill: #fafbfc; stroke: #1f2937; stroke-width: 1.5; }
    .object text { font: 500 11px sans-serif; text-anchor: middle; dominant-baseline: middle; fill: #1f2937; }
    .label-text { font: 500 13px sans-serif; fill: #1f2937; }
    .shot-arrow { stroke: #1f2937; stroke-width: 2; fill: none; }
    .shot-move { stroke: #0d6efd; stroke-width: 2; stroke-dasharray: 6 4; fill: none; }
  `;
  svg.insertBefore(style, svg.firstChild);

  const xml = new XMLSerializer().serializeToString(svg);
  // Use canvas to convert to PNG synchronously? Actually drawImage from svg blob is async.
  // We'll do it synchronously with data: URL + new Image() blocking — but jsPDF doesn't await.
  // Trick: create canvas, drawImage of an img element after onload, but we want sync.
  // Instead we use a synchronous approach: data URL of SVG directly works in jsPDF if it's
  // a raster — so we MUST rasterize. We'll wrap the export in async and await it. Since exportPDF
  // is async, we'll change this function to be async too.
  return _svgToPngDataURL(xml, w, h);
}

// Simple sync-ish SVG-to-PNG using a pre-cached cache; we'll just do async and await in export.
let _svgRenderCache = new Map();
function _svgToPngDataURL(xml, w, h) {
  // Returns a data URL synchronously by drawing to a hidden canvas via a same-thread
  // ImageBitmap — not possible synchronously, so we cache previously-rendered images.
  // To keep export reliable we instead fall back to using <foreignObject> → not enough.
  // We perform a pre-pass before exportPDF: see rasterizeAllShots.
  if (_svgRenderCache.has(xml)) return _svgRenderCache.get(xml);
  return null;
}

async function rasterizeAllShots() {
  const cache = new Map();
  for (const shot of state.shots) {
    const w = 800, h = 560;
    const xml = buildShotXML(shot, w, h);
    const url = await rasterizeSVG(xml, w, h);
    cache.set(xml, url);
  }
  _svgRenderCache = cache;
}

function buildShotXML(shot, w, h) {
  const svg = el('svg', { xmlns: SVG_NS, width: w, height: h, viewBox: `0 0 ${CANVAS_W} ${CANVAS_H}` });
  svg.appendChild(el('rect', { x: 0, y: 0, width: CANVAS_W, height: CANVAS_H, fill: '#fff' }));
  const defs = el('defs');
  defs.innerHTML = `
    <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#1f2937" /></marker>
    <marker id="ahm" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#0d6efd" /></marker>
  `;
  svg.appendChild(defs);
  const style = el('style');
  style.textContent = `
    .actor circle { stroke: rgba(0,0,0,0.4); stroke-width: 1.5; }
    .actor .ini { font: 600 14px sans-serif; text-anchor: middle; dominant-baseline: middle; fill: #fff; }
    .actor .lab { font: 500 12px sans-serif; text-anchor: middle; dominant-baseline: middle; fill: #1f2937; }
    .camera-body { fill: #1f2937; }
    .camera-cone { fill: #1f2937; fill-opacity: 0.15; stroke: #1f2937; stroke-width: 1.5; }
    .camera-lens { fill: #fff; }
    .camera-label { font: 600 12px sans-serif; text-anchor: middle; fill: #1f2937; }
    .wall { stroke: #1f2937; stroke-width: 6; stroke-linecap: square; }
    .door { stroke: #1f2937; stroke-width: 2; fill: none; }
    .object-rect { fill: #fafbfc; stroke: #1f2937; stroke-width: 1.5; }
    .object-text { font: 500 11px sans-serif; text-anchor: middle; dominant-baseline: middle; fill: #1f2937; }
    .label-text { font: 500 13px sans-serif; fill: #1f2937; }
    .shot-arrow { stroke: #1f2937; stroke-width: 2; fill: none; }
    .shot-move { stroke: #0d6efd; stroke-width: 2; stroke-dasharray: 6 4; fill: none; }
  `;
  svg.appendChild(style);

  shot.elements.forEach(e => svg.appendChild(buildExportElement(e)));

  return new XMLSerializer().serializeToString(svg);
}

function buildExportElement(e) {
  switch (e.type) {
    case 'actor': {
      const actor = state.actors.find(a => a.id === e.actorId);
      const color = actor ? actor.color : '#666';
      const label = e.label || (actor ? actor.name : 'Actor');
      const initials = label.split(/\s+/).map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || '?';
      const g = el('g', { class: 'actor', transform: `translate(${e.x}, ${e.y})` });
      g.appendChild(el('circle', { r: 22, fill: color }));
      g.appendChild(el('text', { class: 'ini' }, [initials]));
      g.appendChild(el('text', { class: 'lab', y: 38 }, [label]));
      return g;
    }
    case 'camera': {
      const r = e.rotation || 0;
      const g = el('g', { transform: `translate(${e.x}, ${e.y}) rotate(${r})` });
      g.appendChild(el('rect', { class: 'camera-body', x: -14, y: -10, width: 22, height: 20, rx: 3 }));
      g.appendChild(el('path', { class: 'camera-cone', d: 'M 8 -8 L 28 -22 L 28 22 L 8 8 Z' }));
      g.appendChild(el('circle', { class: 'camera-lens', cx: 0, cy: 0, r: 4 }));
      if (e.label) g.appendChild(el('text', { class: 'camera-label', x: 0, y: 28, transform: `rotate(${-r})` }, [e.label]));
      return g;
    }
    case 'arrow':
    case 'movement': {
      const isMove = e.type === 'movement';
      const g = el('g');
      g.appendChild(el('line', {
        x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2,
        class: isMove ? 'shot-move' : 'shot-arrow',
        'marker-end': isMove ? 'url(#ahm)' : 'url(#ah)'
      }));
      if (e.label) g.appendChild(el('text', {
        x: (e.x1 + e.x2) / 2, y: (e.y1 + e.y2) / 2 - 6, class: 'label-text', 'text-anchor': 'middle'
      }, [e.label]));
      return g;
    }
    case 'wall':
      return el('line', { x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, class: 'wall' });
    case 'door': {
      const w = e.width || 50;
      const g = el('g', { transform: `translate(${e.x}, ${e.y}) rotate(${e.rotation || 0})` });
      g.appendChild(el('path', { class: 'door', d: `M ${w} 0 A ${w} ${w} 0 0 0 0 -${w}` }));
      g.appendChild(el('line', { x1: 0, y1: 0, x2: 0, y2: -w, class: 'door' }));
      return g;
    }
    case 'object': {
      const g = el('g');
      g.appendChild(el('rect', { x: e.x, y: e.y, width: e.w || 80, height: e.h || 50, rx: 3, class: 'object-rect' }));
      g.appendChild(el('text', { x: e.x + (e.w || 80) / 2, y: e.y + (e.h || 50) / 2, class: 'object-text' }, [e.label || 'Object']));
      return g;
    }
    case 'text':
      return el('text', { x: e.x, y: e.y, class: 'label-text' }, [e.text || 'Label']);
  }
  return el('g');
}

function rasterizeSVG(xml, w, h) {
  return new Promise((resolve) => {
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

/* One shot per landscape A4 page — clarity over density.
   Layout: header strip, big aspect-correct drawing centred on the page,
   description below, then dialogue filling the rest of the page. */
async function exportPDFAsync() {
  showToast('Preparing PDF…');
  const rasterW = 1400, rasterH = 980; // larger raster for crisper output
  const cache = new Map();
  for (const shot of state.shots) {
    const xml = buildShotXML(shot, rasterW, rasterH);
    cache.set(shot.id, await rasterizeSVG(xml, rasterW, rasterH));
  }

  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = 297, pageH = 210;
  const margin = 14;

  for (let i = 0; i < state.shots.length; i++) {
    if (i > 0) pdf.addPage();
    drawShotPage(pdf, state.shots[i], i + 1, cache.get(state.shots[i].id), pageW, pageH, margin);
  }
  pdf.save(((state.projectName || 'shots').replace(/[^\w\-]+/g, '_')) + '.pdf');
  showToast('PDF exported');
}

function drawShotPage(pdf, shot, num, dataUrl, pageW, pageH, margin) {
  const innerW = pageW - margin * 2;

  // ---- Header strip ----
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12);
  pdf.text(state.projectName || 'Shot Designer', margin, margin + 5);

  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13);
  const shotLabel = `Shot ${num}` + (shot.title ? ' — ' + shot.title : '');
  pdf.text(shotLabel, pageW / 2, margin + 5, { align: 'center' });

  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
  pdf.text(`${num} of ${state.shots.length}`, pageW - margin, margin + 5, { align: 'right' });
  pdf.setDrawColor(210); pdf.line(margin, margin + 8, pageW - margin, margin + 8);

  // ---- Drawing area ----
  // 200 × 140 mm, aspect-matched to the canvas (1000:700). Centred horizontally,
  // sits just below the header.
  const dW = 200;
  const dH = dW / (CANVAS_W / CANVAS_H); // = 140
  const dX = margin + (innerW - dW) / 2;
  const dY = margin + 12;

  pdf.setDrawColor(210);
  pdf.rect(dX, dY, dW, dH, 'S');
  if (dataUrl) pdf.addImage(dataUrl, 'PNG', dX, dY, dW, dH);

  // ---- Description ----
  const descY = dY + dH + 6;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10);
  pdf.text('Description', margin, descY);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10);
  const descLines = pdf.splitTextToSize(shot.description || '—', innerW);
  pdf.text(descLines.slice(0, 2), margin, descY + 5);
  const descUsed = Math.min(descLines.length, 2) * 4.5;

  // ---- Dialogue (fills remaining page) ----
  const dlgY = descY + 5 + descUsed + 3;
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10);
  pdf.text('Dialogue', margin, dlgY);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
  const lines = shot.dialogueLineIds.map(id => state.script.lines.find(l => l.id === id)).filter(Boolean);
  let cy = dlgY + 5;
  const maxY = pageH - margin;
  if (!lines.length) {
    pdf.setTextColor(140);
    pdf.text('—', margin, cy);
    pdf.setTextColor(0);
  } else {
    for (const ln of lines) {
      if (cy >= maxY - 4) { pdf.text('…', margin, cy); break; }
      pdf.setFont('helvetica', 'bold');
      const who = ln.character + (ln.parenthetical ? ` (${ln.parenthetical})` : '') + ':';
      pdf.text(who, margin, cy); cy += 4;
      pdf.setFont('helvetica', 'normal');
      const what = pdf.splitTextToSize(ln.text, innerW - 4);
      pdf.text(what, margin + 4, cy); cy += what.length * 4 + 1.5;
    }
  }
}

/* ============================================
   Initialization
   ============================================ */

function bindUI() {
  $('#project-name').addEventListener('input', (e) => { state.projectName = e.target.value; save(); });

  $('#btn-new').addEventListener('click', () => {
    if (!confirm('Start a new project? Your current work will stay saved in your browser if you don\'t download it first.')) return;
    state.projectName = 'Untitled project';
    state.actors = [newActor('Actor 1', DEFAULT_ACTOR_COLORS[0])];
    state.shots = [newShot()];
    state.script = { lines: [] };
    state.ui.activeShotId = state.shots[0].id;
    state.ui.selectedElementId = null;
    save(); renderAll();
  });

  $('#btn-open').addEventListener('click', () => $('#file-open').click());
  $('#file-open').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    loadFromFile(f); e.target.value = '';
  });
  $('#btn-save').addEventListener('click', downloadJSON);

  $('#btn-import-script').addEventListener('click', () => $('#file-script').click());
  $('#file-script').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    importScriptPDF(f).catch(() => showToast('Could not import that PDF'));
    e.target.value = '';
  });

  $('#btn-export-pdf').addEventListener('click', () => exportPDFAsync().catch((err) => {
    console.error(err); showToast('PDF export failed: ' + (err.message || 'unknown'));
  }));

  $('#btn-add-shot').addEventListener('click', addShot);
  $('#btn-add-actor').addEventListener('click', addActor);

  $('#shot-title').addEventListener('input', (e) => {
    activeShot().title = e.target.value; save(); renderShotList();
  });
  $('#shot-description').addEventListener('input', (e) => {
    activeShot().description = e.target.value; save();
  });

  $('#btn-pick-dialogue').addEventListener('click', openDialoguePicker);
  $('#btn-add-selected-dialogue').addEventListener('click', applySelectedDialogue);
  $$('[data-close]').forEach(b => b.addEventListener('click', (e) => {
    const id = e.currentTarget.getAttribute('data-close');
    $('#' + id).classList.add('hidden');
  }));
  $('#dialogue-modal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.target.classList.add('hidden');
  });

  $('#btn-delete').addEventListener('click', deleteSelected);

  $$('.tool[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
}

function init() {
  if (!load()) seedIfEmpty();
  if (!state.shots.length) seedIfEmpty();
  state.ui.activeShotId = state.ui.activeShotId || state.shots[0].id;
  bindUI();
  bindCanvasEvents();
  renderAll();
}

document.addEventListener('DOMContentLoaded', init);

})();
