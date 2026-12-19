// A model's page: the viewer, the version and color choices, and the address.
import { Viewer } from './viewer.js';

const data = JSON.parse(document.getElementById('model-data').textContent);
const el = document.getElementById('viewer');
const stage = document.getElementById('stage');
const custom = document.getElementById('custom');

const params = new URLSearchParams(location.search);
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
  document.querySelectorAll('[data-color]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.color === c));
  });
  if (c.startsWith('#')) custom.value = c;
  custom.parentElement.classList.toggle('active', c.startsWith('#') && !document.querySelector(`[data-color="${c}"]`));
  const orig = document.querySelector('[data-color="original"]');
  if (orig) orig.hidden = !version.colored;
}

async function show(v) {
  version = v;
  document.querySelectorAll('[data-version]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.version === v.key));
  });
  paint();
  try {
    await viewer.load(v.glb, { flip: v.flip });
    el.classList.add('ready');
    el.querySelector('.error').hidden = true;
  } catch (err) {
    el.querySelector('.error').hidden = false;
    console.error(err);
  }
  paint();
}

document.addEventListener('click', e => {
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

document.getElementById('reset').addEventListener('click', () => viewer.frame());

const rotate = document.getElementById('rotate');
rotate.addEventListener('click', () => {
  viewer.autoRotate = !viewer.autoRotate;
  rotate.setAttribute('aria-pressed', String(viewer.autoRotate));
});

const fs = document.getElementById('fullscreen');
if (!stage.requestFullscreen) fs.hidden = true;
fs.addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else stage.requestFullscreen();
});

show(version);
