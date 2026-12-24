// A model's page: the viewer, the version and color choices, and the address.
// It runs in this site's model page (root = document), or through embed.js in
// a shadow root of another page, where it leaves that page's address alone.
import { Viewer } from './viewer.js';

export function initModel(root, data) {
const own = root === document;
const el = root.getElementById('viewer');
const stage = root.getElementById('stage');
const custom = root.getElementById('custom');

const params = new URLSearchParams(own ? location.search : '');
let version = data.versions.find(v => v.key === params.get('v')) || data.versions.find(v => v.key === data.default) || data.versions[0];
let color = params.get('c');  // 'original' | hex without '#', or null for the default
if (color && color !== 'original' && !/^[0-9a-f]{6}$/i.test(color)) color = null;

let viewer;
try {
  viewer = new Viewer(el);
  viewer.view = data.view;
} catch (err) {
  el.querySelector('.error').hidden = false;
  throw err;
}

function defaultColor(v) { return v.colored ? 'original' : data.color; }

function currentColor() {
  if (!color) return defaultColor(version);
  if (color === 'original' && !version.colored) return data.color;
  if (color === 'original') return color;
  return '#' + color;
}

function writeAddress() {
  if (!own) return;
  const url = new URL(location.href);
  url.searchParams.delete('v');
  url.searchParams.delete('c');
  if (version.key !== data.default) url.searchParams.set('v', version.key);
  if (color) url.searchParams.set('c', color);
  // keep ?lang= where the language switch put it, and put it first
  const lang = url.searchParams.get('lang');
  if (lang) { url.searchParams.delete('lang'); const rest = url.searchParams.toString(); url.search = 'lang=' + lang + (rest ? '&' + rest : ''); }
  history.replaceState(null, '', url);
}

function paint() {
  const c = currentColor();
  if (c === 'original') viewer.setColor(c);
  else viewer.setColor('solid', c);
  root.querySelectorAll('[data-color]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.color === c));
  });
  if (c.startsWith('#')) custom.value = c;
  custom.parentElement.classList.toggle('active', c.startsWith('#') && !root.querySelector(`[data-color="${c}"]`));
  const orig = root.querySelector('[data-color="original"]');
  if (orig) orig.hidden = !version.colored;
}

// A model with several choices (data.options): each version has a value for each choice that
// applies to it; a choice it has no value for is inactive while it is shown. The last value
// chosen for every choice is kept, so it comes back when the choice is active again.
const chosen = Object.assign({}, version.opts);
function pick(opt, val) {
  chosen[opt] = val;
  const fits = v => data.options.every(o => !(o in v.opts) || v.opts[o] === chosen[o]);
  return data.versions.find(v => v.opts[opt] === val && fits(v))
      || data.versions.find(v => v.opts[opt] === val) || version;
}

const turn = root.getElementById('turn');
const turnval = root.getElementById('turnval');
const ease = x => x * x * (3 - 2 * x);
// where each part is at p (0 to 1): out along liftdir (first half), then apart (second half)
function explode({ lift, liftdir = [0, 1, 0], spread, parts }, p) {
  const up = lift * ease(Math.min(1, p * 2)), out = spread * ease(Math.max(0, p * 2 - 1));
  return parts.map(d => [0, 1, 2].map(i => liftdir[i] * up + d[i] * out));
}
// the parts go out one step after another: in step k (of n) a group of parts moves dist along dir
function sequence({ steps }, p) {
  // steps with the same phase move at the same time; a step either moves its parts along dir, or
  // turns them about an axis (after every move before it)
  const phase = s => (s.phase ?? steps.indexOf(s)), span = s => (s.span ?? 1);
  const n = Math.max(...steps.map(s => phase(s) + span(s))), off = [];
  steps.forEach(s => {
    const e = ease(Math.min(1, Math.max(0, (p * n - phase(s)) / span(s))));
    for (const i of s.parts) {
      off[i] = off[i] || { t: [0, 0, 0] };
      if (s.turn) off[i].turn = { ...s.turn, angle: s.turn.angle * e };
      else for (let c = 0; c < 3; c++) off[i].t[c] += s.dir[c] * s.dist * e;
    }
  });
  return off;
}
function setTurn() {
  if (!turn || !version.turn) return;
  const { step, mode } = version.turn;
  const p = +turn.value / 1000;
  if (mode === 'sequence') {
    viewer.setOffsets(sequence(version.turn, p));
    viewer.follow();
    return;
  }
  if (mode === 'explode') {          // up out of the open top (first half), then apart (second half)
    viewer.setOffsets(explode(version.turn, p));
    if (version.turn.follow) viewer.follow();   // the camera moves back as the parts go out
    return;
  }
  let deg = step * p, lift = 0;
  if (mode === 'lift') {            // lift (first quarter), turn (middle half), put back (last quarter)
    lift = 22 * (p < 0.25 ? ease(p / 0.25) : p > 0.75 ? ease((1 - p) / 0.25) : 1);
    deg = step * (p <= 0.25 ? 0 : p >= 0.75 ? 1 : ease((p - 0.25) / 0.5));
  }
  turnval.textContent = (Math.round(deg * 10) / 10) + '°';
  viewer.setTurn(deg, lift);
}
if (turn) turn.addEventListener('input', setTurn);

async function show(v) {
  version = v;
  root.querySelectorAll('[data-version]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.version === v.key));
  });
  if (v.opts) Object.assign(chosen, v.opts);
  root.querySelectorAll('[data-opt]').forEach(b => {
    const active = !!v.opts && b.dataset.opt in v.opts;
    b.disabled = !active;
    b.setAttribute('aria-pressed', String(chosen[b.dataset.opt] === b.dataset.val));
  });
  root.querySelectorAll('[data-optgroup]').forEach(g => {
    g.classList.toggle('inactive', !(v.opts && g.dataset.optgroup in v.opts));
  });
  root.querySelectorAll('[data-versions]').forEach(li => {
    li.hidden = !li.dataset.versions.split(' ').includes(v.key);
  });
  if (turn) {
    turn.value = 0; turnval.textContent = v.turn && !['explode', 'sequence'].includes(v.turn.mode) ? '0°' : '';
    // the slider and its line, only for a version that moves
    const box = turn.closest('.turn');
    box.style.display = v.turn ? '' : 'none';
    if (box.nextElementSibling && box.nextElementSibling.classList.contains('hint')) box.nextElementSibling.style.display = v.turn ? '' : 'none';
  }
  paint();
  try {
    viewer.reach = v.turn && v.turn.mode === 'explode' && !v.turn.follow ? explode(v.turn, 1) : null;   // keep the parts in view
    await viewer.load(v.glb, { flip: v.flip });
    setTurn();
    el.classList.add('ready');
    el.querySelector('.error').hidden = true;
  } catch (err) {
    el.querySelector('.error').hidden = false;
    console.error(err);
  }
  paint();
}

root.addEventListener('click', e => {
  const ob = e.target.closest('[data-opt]');
  if (ob) {
    show(pick(ob.dataset.opt, ob.dataset.val));
    writeAddress();
    return;
  }
  const vb = e.target.closest('[data-version]');
  if (vb) {
    show(data.versions.find(v => v.key === vb.dataset.version));
    writeAddress();
    return;
  }
  const cb = e.target.closest('[data-color]');
  if (cb) {
    const c = cb.dataset.color;
    color = c.startsWith('#') ? c.slice(1) : c;
    paint();
    writeAddress();
  }
});

custom.addEventListener('input', () => {
  color = custom.value.slice(1);
  paint();
  writeAddress();
});

root.getElementById('reset').addEventListener('click', () => viewer.frame());

const rotate = root.getElementById('rotate');
rotate.addEventListener('click', () => {
  viewer.autoRotate = !viewer.autoRotate;
  rotate.setAttribute('aria-pressed', String(viewer.autoRotate));
});

const fs = root.getElementById('fullscreen');
if (!stage.requestFullscreen) fs.hidden = true;
fs.addEventListener('click', () => {
  if (root.fullscreenElement) document.exitFullscreen();
  else stage.requestFullscreen();
});

show(version);
}

const ownData = document.getElementById('model-data');
if (ownData) initModel(document, JSON.parse(ownData.textContent));
