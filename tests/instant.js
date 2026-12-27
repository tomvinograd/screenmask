// Taking pictures without waiting: a tap before the camera is on, and the next picture. node tests/instant.js <folder with cam.mjpeg from privacy.js>
const { serve, launch, phone } = require('./lib'), path = require('path');
(async () => {
  const [srv, b] = await Promise.all([serve(), launch(['--use-file-for-fake-video-capture=' + path.join(process.argv[2], 'cam.mjpeg')])]), c = await b.newContext(phone); let bad = 0;
  const check = (t, ok, x = '') => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + t + '  ' + x); };
  await c.addInitScript(() => { const m = navigator.mediaDevices, g = m.getUserMedia.bind(m); window.opened = 0; m.getUserMedia = async (x) => { window.opened++; await new Promise((z) => setTimeout(z, 1500)); return g(x); }; });   // a slow camera
  const p = await c.newPage(), review = () => p.waitForFunction(() => document.body.dataset.screen === 'review', null, { timeout: 30000 });
  await p.goto(srv.url); const on = await p.evaluate(() => { const r = !document.getElementById('shot').disabled && !stream; document.getElementById('shot').click(); return r; });
  check('the button works before the camera is on', on); await review(); check('that tap became a picture, all 5 covered', (await p.evaluate(() => covers.length)) === 5);
  const ms = await p.evaluate(async () => { const t = performance.now(); document.getElementById('again').click(); document.getElementById('shot').click(); while (document.body.dataset.screen === 'camera') await new Promise((z) => setTimeout(z, 5)); return Math.round(performance.now() - t); });
  await review(); check('the next picture is at once, same camera', ms < 400 && (await p.evaluate(() => opened)) === 1 && (await p.evaluate(() => covers.length)) === 5, ms + ' ms');
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  check('leaving the app turns the camera off, also on the check screen', await p.evaluate(() => stream === null && !document.getElementById('video').srcObject));
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); document.getElementById('again').click(); });
  await p.waitForFunction(() => live, null, { timeout: 8000 }); check('back in the app the camera opens again', await p.evaluate(() => opened === 2 && !wanted));
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
