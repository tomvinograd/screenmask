'use strict';
// ScreenMask: take a picture inside the app, cover server names / addresses, then save or share the covered copy.
// The original lives in memory only (var pic). It is never written to storage and never sent anywhere.
const VERSION = 5;   // the same number as APP in sw.js
const $ = (id) => document.getElementById(id), BASE = new URL('./', location.href).href;
const show = (s) => { document.body.dataset.screen = s; };
let worker, isReady = false, waiting = null, broken = false, stream = null, pic = null, covers = [], lines = [], job = 0, made = null;

// ---------- version and how long things took on this phone (shown at the bottom of the camera screen) ----------
const took = {}, sec = (ms) => (ms / 1000).toFixed(1) + ' s';
function times() { $('ver').textContent = ['Version ' + VERSION, took.camera && 'camera ' + sec(took.camera), took.reader && 'reader ' + sec(took.reader), took.picture && 'last picture ' + sec(took.picture)].filter(Boolean).join(' · '); }
times();

// ---------- text reader ----------
function threads() { return self.crossOriginIsolated && !localStorage.getItem('oneThread') ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) : 1; }
function startWorker(n = threads()) {
  const src = URL.createObjectURL(new Blob([`const BASE = ${JSON.stringify(BASE)}; importScripts(BASE + 'ocr-worker.js');`], { type: 'text/javascript' }));
  worker = new Worker(src); isReady = false;
  const failed = (why) => {
    worker.terminate(); if (n === 1) broken = true;
    if (n > 1) { localStorage.setItem('oneThread', '1'); startWorker(1); return; }
    $('ready').textContent = navigator.onLine ? 'Could not start. Close and open the app.' : 'Go online once to finish setting up.'; console.error(why);
    if (waiting) { wipe(); show('camera'); openCamera(); }
    keepOffline();
  };
  worker.onerror = (e) => { if (!isReady) failed(e.message); else fail(); };
  worker.onmessage = ({ data: m }) => {
    if (m.ready) { isReady = true; took.reader = performance.now(); times(); $('ready').textContent = 'Ready'; if (waiting) send(); keepOffline(); return; }
    if (!isReady) { failed(m.error); return; }
    if (m.id !== job) return;
    if (m.prog) $('bar').value = m.prog; else if (m.error) fail(m.error); else done(m.result);
  };
  worker.postMessage({ init: n, first: !(navigator.serviceWorker && navigator.serviceWorker.controller) });
}
const ready = () => { $('shot').disabled = noCamera || broken; };   // no need to wait for the text reader: the picture waits for it
function fail(why) { console.error(why); wipe(); show('camera'); openCamera(); $('ready').textContent = 'That did not work. Try again.'; }

// ---------- camera ----------
// The button works from the first moment: a tap before the camera shows is kept (wanted) and taken at the first clear image.
let live = false, wanted = false, turn = 0, noCamera = false, rest = 0;
const LENS = 350;   // ms after the first image for the camera to set light and focus; a blurry picture hides names from the reader
async function openCamera() {
  clearTimeout(rest); $('camMsg').hidden = true; noCamera = false; ready();
  const n = ++turn, v = $('video');
  if (stream && stream.getTracks().every((t) => t.readyState === 'live')) { live = false; await v.play().catch(() => {}); await frame(v); if (n === turn) go(); return; }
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
function go() { live = true; if (wanted) shoot(); }
function want(on) { wanted = on; $('shot').classList.toggle('wanted', on); }
function closeCamera() { turn++; live = false; if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; $('video').srcObject = null; }

function shoot() {
  const v = $('video'); if (!live || !v.videoWidth) { want(true); return; }
  want(false); live = false;
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0);
  rest = setTimeout(closeCamera, 60000);   // the camera stays on for the next picture, a minute at most
  read(c);
}
function read(c) {
  took.from = performance.now(); pic = waiting = c; $('bar').value = 0; $('workText').textContent = isReady ? 'Reading the text…' : 'Getting the text reader ready…'; show('work');
  if (isReady) send();
}
function send() {
  const c = waiting; waiting = null; $('workText').textContent = 'Reading the text…';
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  worker.postMessage({ id: ++job, buf: d.data.buffer, width: c.width, height: c.height, extra: myNames() }, [d.data.buffer]);
}
function wipe() {   // forget the original and everything made from it
  job++; if (pic) { pic.width = pic.height = 0; } pic = waiting = null; covers = []; lines = []; made = null; $('view').width = $('view').height = 0;
}

// ---------- covering ----------
function done(r) {
  if (r.turn) {
    const o = document.createElement('canvas'), odd = r.turn % 2; o.width = odd ? pic.height : pic.width; o.height = odd ? pic.width : pic.height;
    const g = o.getContext('2d', { willReadFrequently: true }); g.translate(o.width / 2, o.height / 2); g.rotate(r.turn * Math.PI / 2); g.drawImage(pic, -pic.width / 2, -pic.height / 2);
    pic.width = pic.height = 0; pic = o;
  }
  took.picture = performance.now() - took.from; times();
  lines = r.lines; covers = r.covers.map((c) => ({ ...c, color: colorAround(c) }));
  $('warn').hidden = lines.length > 0 && !r.small;
  $('warn').textContent = lines.length ? 'The text is small, so some may be missed. Move closer and take it again.' : 'No text was found. Check the picture yourself before sharing.';
  show('review'); $('view').width = pic.width; $('view').height = pic.height; fit(); draw();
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
function draw() {
  if (!pic) return; paint($('view').getContext('2d'), true); made = null;
  const n = covers.length, u = covers.filter((c) => !c.sure).length;
  $('info').textContent = `${n} covered${u ? ` · ${u} not sure (orange)` : ''}. Check the picture before you share it. (${sec(took.picture)})`;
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
  if (fingers.size === 1) { start = at(e); moved = false; drag = null; } else if (fingers.size === 2) { drag = null; start = null; pinch = { ...two(), vx: view.x, vy: view.y, s: view.s }; draw(); }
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
function file() {   // a new picture made from pixels only: no location, no phone details, nothing under the boxes
  return made = made || new Promise((ok, no) => {
    const c = document.createElement('canvas'); c.width = pic.width; c.height = pic.height; paint(c.getContext('2d'), false);
    c.toBlob((b) => { c.width = c.height = 0; b ? ok(new File([b], `masked-${Date.now()}.jpg`, { type: 'image/jpeg' })) : no(new Error('no picture')); }, 'image/jpeg', 0.9);
  });
}
$('save').onclick = async () => { const f = await file(), a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
$('share').onclick = async () => { const f = await file(); if (navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f] }).catch(() => {}); else $('save').click(); };
$('again').onclick = () => { wipe(); if (newer) { location.reload(); return; } show('camera'); openCamera(); };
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
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.ready.then(() => { if (isReady) $('ready').textContent = 'Ready · works offline'; });   // only once everything is saved
}
// a new version is fetched in the background and starts by itself, never while a picture is open
let newer = false; const sw = navigator.serviceWorker, had = !!(sw && sw.controller);
if (had) {
  sw.addEventListener('controllerchange', () => { newer = true; if (document.body.dataset.screen === 'camera' && !pic && !$('names').open) location.reload(); });
  keepOffline();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sw.getRegistration().then((r) => r && r.update()).catch(() => {}); });
}
// the camera goes first; the text reader starts when it is on (or after 1.5 s)
openCamera(); let begun = false; const begin = () => { if (!begun) { begun = true; startWorker(); } };
$('video').addEventListener('playing', begin, { once: true }); setTimeout(begin, 1500);
