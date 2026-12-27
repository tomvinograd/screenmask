// Taking pictures without waiting: a tap before the camera is on, and the next picture. node tests/instant.js <folder with cam.mjpeg from privacy.js>
const { serve, launch, phone } = require('./lib'), path = require('path');
(async () => {
  const [srv, b] = await Promise.all([serve(), launch(['--use-file-for-fake-video-capture=' + path.join(process.argv[2], 'cam.mjpeg')])]), c = await b.newContext(phone); let bad = 0;
  const check = (t, ok, x = '') => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + t + '  ' + x); };
  await c.addInitScript(() => { const m = navigator.mediaDevices, g = m.getUserMedia.bind(m); window.opened = 0; m.getUserMedia = async (x) => { window.opened++; await new Promise((z) => setTimeout(z, 1500)); return g(x); }; });   // a slow camera
  const p = await c.newPage(), read = () => p.waitForFunction(() => pic && cur.state === 'done' && cur.seen, null, { timeout: 30000 }), $ = (f) => p.evaluate(f);
  await p.goto(srv.url); const on = await $(() => { const r = !document.getElementById('shot').disabled && !stream; document.getElementById('shot').click(); return r; });
  check('the button works before the camera is on', on); await p.waitForFunction(() => shots.length === 1); 
  const ms = await $(async () => { const t = performance.now(); for (let i = 2; i < 5; i++) { document.getElementById('shot').click(); while (shots.length < i) await new Promise((z) => setTimeout(z, 5)); } return Math.round(performance.now() - t); });
  check('three more in a row without waiting', ms < 2500 && await $(() => shots.length === 4 && document.body.dataset.screen === 'camera'), ms + ' ms'); await p.screenshot({ path: path.join(process.argv[2], 'ui-many.png') });
  await p.click('#check'); await p.waitForTimeout(100); await p.screenshot({ path: path.join(process.argv[2], 'ui-wait.png') }); await read(); check('the first one is covered', await $(() => covers.length === 5 && cur === shots[0]));
  check('while reading: shown with every unread line covered, nothing can be saved', await $(async () => {
    await new Promise((z) => { const f = () => (busy ? setTimeout(f, 20) : z()); f(); });
    document.getElementById('again').click(); while (!live) await new Promise((z) => setTimeout(z, 20)); const k = shots.length; document.getElementById('shot').click(); while (shots.length === k) await new Promise((z) => setTimeout(z, 5)); look(shots[k]);
    while (!(cur.early && pic)) { if (cur.state === 'done') return false; await new Promise((z) => setTimeout(z, 2)); }
    drawEarly(); const g = document.getElementById('view').getContext('2d'); let ok = !cur.made && !cur.seen && cur.early.length >= 5; const spread = (b) => { const d = g.getImageData(b.cx - b.w * 0.3, b.cy - 4, b.w * 0.6, 8).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); } return hi - lo; };
    for (const b of cur.early) if (!b.safe && spread(b) > 8) ok = false;
    while (cur.state !== 'done') await new Promise((z) => setTimeout(z, 20)); const s = cur; cur = null; close(); shots.splice(shots.indexOf(s), 1); badge(); look(shots[0]); return ok; }));
  await read(); let got = 0; p.on('download', () => got++);
  await p.click('#save'); await read(); check('Save all before looking at all: goes to the next one, saves nothing', got === 0 && await $(() => cur === shots[1] && !document.getElementById('warn').hidden)); await p.screenshot({ path: path.join(process.argv[2], 'ui-first.png') });
  await p.click('#remove'); await p.click('#remove'); await read(); check('Delete removes just this one', await $(() => shots.length === 3 && cur === shots[1]));
  const k = await $(() => { covers.splice(0, 1); draw(); return cur.covers.length; }); await p.click('#next'); await read(); await p.click('#prev'); await read(); check('changes stay when moving between pictures', k === 4 && await $(() => covers.length === 4 && shots[2].covers.length === 5));
  await p.click('#save'); await p.waitForTimeout(1800); check('all looked at: 3 covered copies saved', got === 3, got + '');
  await p.click('#again'); check('More pictures: the camera is on at once, the pictures stay', await $(() => opened === 1 && shots.length === 3 && !!stream)); await p.click('#check');
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  check('leaving the app turns the camera off, also on the check screen', await p.evaluate(() => stream === null && !document.getElementById('video').srcObject));
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); document.getElementById('again').click(); });
  await p.waitForFunction(() => live, null, { timeout: 8000 }); check('back in the app the camera opens again', await p.evaluate(() => opened === 2 && !wanted));
  check('a picture after the camera rested is not black', await $(async () => { const n = shots.length; document.getElementById('shot').click(); while (shots.length === n) await new Promise((z) => setTimeout(z, 20)); document.getElementById('check').click(); await new Promise((z) => setTimeout(z, 200)); document.getElementById('again').click(); document.getElementById('shot').click(); while (shots.length < n + 2) await new Promise((z) => setTimeout(z, 20)); const c = await load(shots[n + 1]), d = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data; return d[0] > 100; }));
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
