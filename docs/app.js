'use strict';
// ScreenMask: take pictures inside the app, cover server names / addresses, check each one, then save or share the covered copies.
// The originals live in memory only (shots, pic). They are never written to storage and never sent anywhere.
const VERSION = 9;   // the same number as APP in sw.js
const $ = (id) => document.getElementById(id), BASE = new URL('./', location.href).href;
const show = (s) => { document.body.dataset.screen = s; };
let worker, isReady = false, broken = false, stream = null, job = 0;
let shots = [];   // {url: the original, state: wait / reading / done / failed, turn, lines, covers, small, ms, seen, made: the covered copy}
let cur = null, pic = null, covers = [], lines = [];   // the picture on the check screen
let busy = null;   // the picture being read

// ---------- version and how long things took on this phone (shown at the bottom of the camera screen) ----------
const took = {}, sec = (ms) => (ms / 1000).toFixed(1) + ' s';
function times() { $('ver').textContent = ['Version ' + VERSION, took.camera && 'camera ' + sec(took.camera), took.reader && 'reader ' + sec(took.reader) + ` (files ${sec(took.files)})`, took.picture && 'last picture ' + sec(took.picture)].filter(Boolean).join(' · '); }
times();

// ---------- text reader ----------
function threads() { return localStorage.getItem('oneThread') ? 1 : Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) + (navigator.hardwareConcurrency >= 8 && navigator.deviceMemory >= 6 ? 2 : 0); }   // how many readers work side by side
function startWorker(n = threads()) {
  const src = URL.createObjectURL(new Blob([`const BASE = ${JSON.stringify(BASE)}; importScripts(BASE + 'ocr-worker.js');`], { type: 'text/javascript' }));
  worker = self.phoneReader ? phoneReader() : new Worker(src); isReady = false;
  const failed = (why) => {
    worker.terminate(); if (n === 1) broken = true;
    if (n > 1) { localStorage.setItem('oneThread', '1'); startWorker(1); return; }
    $('ready').textContent = navigator.onLine ? 'Could not start. Close and open the app.' : 'Go online once to finish setting up.'; console.error(why); tell();
    keepOffline();
  };
  worker.onerror = (e) => { if (!isReady) { failed(e.message); return; } console.error(e.message); worker.terminate(); const s = busy; startWorker(n); if (s) finished(s, null); };
  worker.onmessage = ({ data: m }) => {
    if (m.ready) { isReady = true; took.reader = performance.now(); took.files = m.files; times(); $('ready').textContent = 'Ready'; keepOffline(); next(); return; }
    if (!isReady) { failed(m.error); return; }
    if (m.id !== job || !busy) return;
    if (m.first) { busy.turn = m.first.turn; busy.early = m.first.lines; busy.shown = performance.now() - busy.from; if (busy === cur) look(busy); }
    else if (m.prog) { busy.prog = m.prog; if (m.safe >= 0 && busy.early) busy.early[m.safe].safe = true; if (busy === cur) { $('bar').value = m.prog; drawEarly(); } } else { if (m.error) console.error(m.error); finished(busy, m.result || null); }
  };
  worker.postMessage({ init: n, first: !(navigator.serviceWorker && navigator.serviceWorker.controller) });
}
const ready = () => { $('shot').disabled = noCamera || broken; };   // no need to wait for the text reader: the picture waits for it

// ---------- camera ----------
// The button works from the first moment: a tap before the camera shows is kept (wanted) and taken at the first clear image.
let live = false, wanted = false, turn = 0, noCamera = false, rest = 0;
const LENS = 350;   // ms after the first image for the camera to set light and focus; a blurry picture hides names from the reader
async function openCamera() {
  clearTimeout(rest); $('camMsg').hidden = true; noCamera = false; ready();
  const n = ++turn, v = $('video');
  if (stream && stream.getTracks().every((t) => t.readyState === 'live')) { live = false; lens(true); await v.play().catch(() => {}); await frame(v); await frame(v); if (n === turn) go(); return; }
  closeCamera(); turn = n;
  let s;
  try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } }); } catch (e) {
    if (n !== turn) return;
    noCamera = true; want(false); $('camMsg').hidden = false; ready();
    $('camText').textContent = e.name === 'NotAllowedError' ? 'The app needs the camera. Allow it in the browser or phone settings, then tap below.' : 'No camera could be opened.'; return;
  }
  if (n !== turn || document.hidden) { s.getTracks().forEach((t) => t.stop()); return; }
  stream = s; v.srcObject = s; await v.play().catch(() => {}); await frame(v); if (n !== turn) return;
  if (!took.camera) { took.camera = performance.now(); times(); }
  if (!isReady && !broken) $('ready').textContent = 'You can take a picture';
  await new Promise((ok) => setTimeout(ok, LENS)); if (n === turn) go();
}
const frame = (v) => new Promise((ok) => { setTimeout(ok, 1500); if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(ok); else setTimeout(ok, 200); });   // a new image has arrived
const lens = (on) => { if (stream) stream.getTracks().forEach((t) => { t.enabled = on; }); };   // off = the camera rests, so it does not slow the reading
function go() { live = true; if (wanted) shoot(); }
function want(on) { wanted = on; $('shot').classList.toggle('wanted', on); }
function closeCamera() { turn++; live = false; if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; $('video').srcObject = null; }

function shoot() {
  const v = $('video'); if (!live || !v.videoWidth) { want(true); return; }
  want(false);
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0);
  v.classList.add('flash'); setTimeout(() => v.classList.remove('flash'), 120);
  setTimeout(() => add(c), 30);
}

// ---------- the pictures ----------
function add(c) {   // kept as a small text in memory (not a file or a blob, which the browser may put on the disk)
  const s = { url: c.toDataURL('image/jpeg', 0.95), state: 'wait', lines: [], covers: [] }; c.width = c.height = 0;
  shots.push(s); badge(); next(); return s;
}
const badge = () => { $('check').hidden = !shots.length; $('check').textContent = 'Check ' + shots.length; };
async function load(s) {   // the original, turned upright
  const im = new Image(); im.src = s.url; await im.decode();
  const odd = (s.turn || 0) % 2, o = document.createElement('canvas'); o.width = odd ? im.height : im.width; o.height = odd ? im.width : im.height;
  const g = o.getContext('2d', { willReadFrequently: true }); g.translate(o.width / 2, o.height / 2); g.rotate((s.turn || 0) * Math.PI / 2); g.drawImage(im, -im.width / 2, -im.height / 2); g.setTransform(1, 0, 0, 1, 0, 0);
  im.src = ''; return o;
}
async function next() {   // read the pictures one after the other
  if (!isReady || busy) return;
  const s = (cur && cur.state === 'wait' && cur) || shots.find((x) => x.state === 'wait'); if (!s) return;
  busy = s; s.state = 'reading'; s.from = performance.now(); const id = ++job; if (s === cur) tell();
  if (worker.phone) { worker.postMessage({ id, url: s.url, extra: myNames() }); return; }   // the Android app: the phone's own reader
  try {
    const c = await load(s), d = c.getContext('2d').getImageData(0, 0, c.width, c.height); c.width = c.height = 0;
    if (id === job && isReady) worker.postMessage({ id, buf: d.data.buffer, width: d.width, height: d.height, extra: myNames() }, [d.data.buffer]);
  } catch (e) { console.error(e); if (id === job) finished(s, null); }
}
function finished(s, r) {
  busy = null; s.state = r ? 'done' : 'failed';
  if (r) { Object.assign(s, { turn: r.turn, lines: r.lines, covers: r.covers, small: r.small, ms: performance.now() - s.from, early: null, how: r.how || `shown ${sec(s.shown || 0)}, find ${sec(r.find)}, way up ${sec(r.way)}, read ${sec(r.read)}, ${r.cores} reader${r.cores > 1 ? 's' : ''}` }); took.picture = s.ms; times(); }
  if (s === cur) look(s); next();
}
function close() { keep(); if (pic) pic.width = pic.height = 0; pic = null; cur = null; covers = []; lines = []; $('view').width = $('view').height = 0; }
function wipe() { cur = null; close(); for (const s of shots) s.url = ''; shots = []; busy = null; job++; saved = false; badge(); }   // forget the originals and everything made from them

// ---------- the check screen ----------
let saved = false, looking = 0, hint = null;
async function look(s) {
  const n = ++looking, same = s === cur && pic && pic.turned === s.turn; if (hint !== s) hint = null; if (!same) close(); cur = s; show('review'); tell(); if (s.state === 'wait') next();
  if (s.state !== 'done' && !s.early) return;
  if (!same) {
    const c = await load(s); if (n !== looking || cur !== s) { c.width = c.height = 0; return; }
    pic = c; pic.turned = s.turn; $('view').width = pic.width; $('view').height = pic.height; fit();
  }
  if (s.state !== 'done') { tell(); drawEarly(); return; }
  lines = s.lines; covers = s.covers; for (const b of covers) b.color = b.color || colorAround(b);
  s.seen = true; draw(); tell();
}
function drawEarly() {   // still reading: every line is covered until it was read and has nothing to hide
  if (!cur || !pic || !cur.early) return; const g = $('view').getContext('2d'); g.drawImage(pic, 0, 0);
  for (const b of cur.early) if (!b.safe) { g.fillStyle = b.color = b.color || colorAround(b); g.beginPath(); corners(b, 2 + b.h * 0.05).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.lineWidth = Math.max(1.5, 1 / view.s); g.strokeStyle = '#8a99a8'; g.stroke(); }
  $('info').textContent = `Reading… ${Math.round((cur.prog || 0) * 100)}%. Each line stays covered until it was checked.`;
}
function tell() {
  if (!cur) return; const i = shots.indexOf(cur), many = shots.length > 1, done = cur.state === 'done';
  $('count').textContent = i + 1 + ' of ' + shots.length; $('prev').disabled = i < 1; $('next').disabled = i >= shots.length - 1;
  $('save').textContent = many ? 'Save all' : 'Save'; $('share').textContent = many ? 'Share all' : 'Share'; $('save').disabled = $('share').disabled = !many && !done;
  $('wait').hidden = done || !!(cur.early && pic); $('bar').hidden = cur.state === 'failed'; $('bar').value = cur.prog || 0;
  $('workText').textContent = cur.state === 'failed' ? 'This picture could not be read. Delete it and take it again.' : broken ? 'The text reader did not start. Close the app and open it with internet.' : isReady ? 'Reading the text…' : 'Getting the text reader ready…';
  $('warn').hidden = !done || (cur.lines.length > 0 && !cur.small);
  $('warn').textContent = cur.lines.length ? 'The text is small, so some may be missed. Move closer and take it again.' : 'No text was found. Check the picture yourself before sharing.';
  if (hint === cur) { $('warn').hidden = false; $('warn').textContent = 'Check this picture first. Then save or share them all.'; }
  if (!done) $('info').textContent = '';
  for (const b of ['finish', 'remove']) ask(b, false);
}
const inside = (b, x, y, pad = 0) => { const dx = x - b.cx, dy = y - b.cy, c = Math.cos(b.t), s = Math.sin(b.t); return Math.abs(dx * c + dy * s) <= b.w / 2 + pad && Math.abs(-dx * s + dy * c) <= b.h / 2 + pad; };
function corners(b, pad) { const c = Math.cos(b.t), s = Math.sin(b.t), w = b.w / 2 + pad, h = b.h / 2 + pad; return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [b.cx + x * c - y * s, b.cy + x * s + y * c]); }
function colorAround(b) {   // the usual color just outside the box, so it blends in
  const g = pic.getContext('2d'), ch = [[], [], []], p = corners(b, b.h * 0.12);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 10; k++) {
    const q = p[(i + 1) % 4], x = Math.round(p[i][0] + (q[0] - p[i][0]) * k / 10), y = Math.round(p[i][1] + (q[1] - p[i][1]) * k / 10);
    if (x < 0 || y < 0 || x >= pic.width || y >= pic.height) continue;
    const d = g.getImageData(x, y, 1, 1).data; for (let j = 0; j < 3; j++) ch[j].push(d[j]);
  }
  return ch[0].length ? `rgb(${ch.map((a) => a.sort((m, n) => m - n)[a.length >> 1]).join()})` : '#000';
}
function paint(g, outlines) {
  g.drawImage(pic, 0, 0);
  const poly = (b, pad) => { g.beginPath(); corners(b, pad).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  for (const b of covers) { g.fillStyle = b.color; poly(b, 2 + b.h * 0.05); g.fill(); }
  if (outlines) { g.lineWidth = Math.max(2, 1.6 / view.s); for (const b of [...covers, ...(drag ? [drag] : [])]) { g.strokeStyle = b.sure ? '#3fb6a8' : '#ff9d1e'; poly(b, 2 + b.h * 0.05); g.stroke(); } }
}
let later = 0;
function draw() {
  if (!pic || cur.state !== 'done') return; paint($('view').getContext('2d'), true); cur.made = null; saved = false; clearTimeout(later); if (!drag) later = setTimeout(keep, 400);
  const n = covers.length, u = covers.filter((c) => !c.sure).length;
  $('info').textContent = `${n} covered${u ? ` · ${u} not sure (orange)` : ''}. Check the picture before you share it. (${sec(cur.ms)}: ${cur.how})`;
}

// ---------- touch: tap, draw a box, pinch ----------
const view = { x: 0, y: 0, s: 1, min: 1 }, fingers = new Map(); let drag = null, start = null, pinch = null, moved = false;
const place = () => { $('view').style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`; };
function fit() { const r = $('stage').getBoundingClientRect(); if (!pic) return; view.s = view.min = Math.min(r.width / pic.width, r.height / pic.height); view.x = (r.width - pic.width * view.s) / 2; view.y = (r.height - pic.height * view.s) / 2; place(); }
const at = (e) => { const r = $('stage').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const toPic = ([x, y]) => [(x - view.x) / view.s, (y - view.y) / view.s];
const two = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; };
$('stage').addEventListener('pointerdown', (e) => {
  $('stage').setPointerCapture(e.pointerId); fingers.set(e.pointerId, at(e));
  if (fingers.size === 1 && cur && cur.state === 'done') { start = at(e); moved = false; drag = null; } else if (fingers.size === 2) { drag = null; start = null; pinch = { ...two(), vx: view.x, vy: view.y, s: view.s }; draw(); }
});
$('stage').addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, at(e));
  if (fingers.size === 2 && pinch) {
    const t = two(); view.s = Math.min(view.min * 12, Math.max(view.min, pinch.s * t.d / pinch.d));
    view.x = t.x - (pinch.x - pinch.vx) * view.s / pinch.s; view.y = t.y - (pinch.y - pinch.vy) * view.s / pinch.s; place();
  } else if (start) {
    const p = at(e); if (!moved && Math.hypot(p[0] - start[0], p[1] - start[1]) < 10) return; moved = true;
    const [x0, y0] = toPic(start), [x1, y1] = toPic(p);
    drag = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: Math.abs(x1 - x0), h: Math.abs(y1 - y0), t: 0, kind: 'own', sure: true }; draw();
  }
});
const up = (e) => {
  if (!fingers.delete(e.pointerId)) return;
  if (pinch) { if (!fingers.size) pinch = null; return; }
  if (e.type === 'pointerup' && start) {
    if (moved && drag) covers.push({ ...drag, color: colorAround(drag) });
    else {
      const [x, y] = toPic(start), pad = 8 / view.s, hit = covers.findLastIndex((b) => inside(b, x, y, pad));
      if (hit >= 0) covers.splice(hit, 1); else { const l = lines.find((b) => inside(b, x, y, pad)); if (l) covers.push({ ...l, kind: 'own', sure: true, color: colorAround(l) }); }
    }
  }
  start = drag = null; draw();
};
$('stage').addEventListener('pointerup', up); $('stage').addEventListener('pointercancel', up);
addEventListener('resize', fit);

// ---------- the covered copy ----------
function keep() {   // a new picture made from pixels only: no location, no phone details, nothing under the boxes. Made ahead, so sharing is quick
  clearTimeout(later); if (!cur || !pic || cur.state !== 'done' || cur.made) return;
  const c = document.createElement('canvas'), i = shots.indexOf(cur) + 1; c.width = pic.width; c.height = pic.height; paint(c.getContext('2d'), false);
  cur.made = new Promise((ok, no) => c.toBlob((b) => { c.width = c.height = 0; b ? ok(new File([b], `masked-${Date.now()}-${i}.jpg`, { type: 'image/jpeg' })) : no(new Error('no picture')); }, 'image/jpeg', 0.9));
}
function files() {   // the covered copies - only after every picture was looked at
  keep(); const s = shots.find((x) => !x.seen || !x.made); if (!s) return Promise.all(shots.map((x) => x.made));
  hint = s; look(s); return null;
}
function download(fs) { if (self.phoneSave) { phoneSave(fs).then(() => { saved = true; $('info').textContent = 'Saved in the gallery, in the album ScreenMask.'; }, () => { $('info').textContent = 'Could not save.'; }); return; } fs.forEach((f, i) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }, i * 500)); saved = true; }
$('save').onclick = async () => { const fs = await files(); if (fs) download(fs); };
$('share').onclick = async () => { const fs = await files(); if (!fs) return; if (self.phoneShare) phoneShare(fs).then(() => { saved = true; }, () => { $('info').textContent = 'Could not share.'; }); else if (navigator.canShare && navigator.canShare({ files: fs })) navigator.share({ files: fs }).then(() => { saved = true; }, () => {}); else download(fs); };

const step = (d) => { const s = shots[shots.indexOf(cur) + d]; if (s) look(s); };
$('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('check').onclick = () => { want(false); live = false; lens(false); rest = setTimeout(closeCamera, 60000); look(shots.find((s) => !s.seen) || shots[shots.length - 1]); };   // the camera stays on for more pictures, a minute at most
const camera = () => { looking++; close(); show('camera'); badge(); openCamera(); };
$('again').onclick = camera;
// Delete and Finish: the second tap does it
const sure = {}; function ask(b, on) { clearTimeout(sure[b]); sure[b] = 0; if (on) sure[b] = setTimeout(() => ask(b, false), 3000); $(b).textContent = on ? 'Sure?' : b === 'finish' ? 'Finish' : 'Delete'; }
$('remove').onclick = () => {
  if (!sure.remove) { ask('remove', true); return; }
  const i = shots.indexOf(cur), s = cur; cur = null; close(); s.url = ''; shots.splice(i, 1); if (busy === s) { busy = null; job++; next(); }
  if (shots.length) look(shots[Math.min(i, shots.length - 1)]); else { wipe(); leave(); }
};
$('finish').onclick = () => { if (!saved && !sure.finish) { ask('finish', true); return; } wipe(); leave(); };
const leave = () => { if (newer) location.reload(); else camera(); };
$('shot').onclick = shoot; $('camRetry').onclick = openCamera;

// ---------- my names ----------
const myNames = () => (localStorage.getItem('names') || '').split('\n').map((s) => s.trim()).filter((s) => s.length > 1);
$('openNames').onclick = () => { $('namesText').value = myNames().join('\n'); $('names').showModal(); };
$('namesCancel').onclick = () => $('names').close();
$('namesSave').onclick = () => { localStorage.setItem('names', $('namesText').value); $('names').close(); };

// ---------- away from the app: a blank page in the recent apps, camera off ----------
document.addEventListener('visibilitychange', () => {
  document.body.classList.toggle('away', document.hidden);
  if (document.hidden) { want(false); closeCamera(); } else if (document.body.dataset.screen === 'camera') openCamera();
});
addEventListener('pagehide', () => document.body.classList.add('away')); addEventListener('pageshow', () => document.body.classList.remove('away'));

// saving the files for offline use starts after the text reader has loaded, so the first opening downloads them once
function keepOffline() {
  if (self.phoneReader) { $('ready').textContent = 'Ready · no internet access'; return; }
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.ready.then(() => { if (isReady) $('ready').textContent = 'Ready · works offline'; });   // only once everything is saved
}
// a new version is fetched in the background and starts by itself, never while a picture is open
let newer = false; const sw = navigator.serviceWorker, had = !!(sw && sw.controller);
if (had) {
  sw.addEventListener('controllerchange', () => { newer = true; if (document.body.dataset.screen === 'camera' && !shots.length && !$('names').open) location.reload(); });
  keepOffline();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sw.getRegistration().then((r) => r && r.update()).catch(() => {}); });
}
// the text reader starts first, before the camera is busy: started after it, it took 8-10 s instead of 2.3 s on a real phone
startWorker(); openCamera();
