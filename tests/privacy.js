// The whole path with a (fake) camera, checking that nothing leaves the phone. node tests/privacy.js [folder for pictures]
const { serve, launch, phone } = require('./lib'), fs = require('fs'), os = require('os'), path = require('path');
const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'mask-')); fs.mkdirSync(out, { recursive: true });
const SECRETS = ['mkx2573mocktest', 'tlk7493mock', 'dqa6383test', '10.20.30.40', 'portal.mocktrack.com'];
let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
(async () => {
  const srv = await serve(), cam = path.join(out, 'cam.mjpeg'), b0 = await launch(), s = await b0.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 });
  await s.setContent(`<body style="background:#fff;font:24px/1.7 'Segoe UI';padding:30px"><h3>Server list</h3><div>${SECRETS[0]} is running</div><div>${SECRETS[1]} is stopped</div><div>Backup of ${SECRETS[2]} finished</div><div>Address ${SECRETS[3]} port open</div><div>Open https://${SECRETS[4]}/login</div>`);
  fs.writeFileSync(cam, await s.screenshot({ type: 'jpeg', quality: 92 })); await b0.close();
  const b = await launch(['--use-file-for-fake-video-capture=' + cam]), c = await b.newContext({ ...phone, acceptDownloads: true }), p = await c.newPage(), asked = [];
  c.on('request', (r) => asked.push(r.method() + ' ' + r.url() + (r.postData() ? ' BODY' : '')));
  const ready = () => p.waitForFunction(() => isReady && !document.getElementById('shot').disabled, null, { timeout: 40000 });
  await p.goto(srv.url); await ready(); await p.evaluate(() => navigator.serviceWorker.ready);
  await p.waitForFunction(() => document.getElementById('ready').textContent.includes('offline') && !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  await p.reload(); await ready(); await p.screenshot({ path: path.join(out, 'ui-camera.png') });

  await c.setOffline(true); srv.close(); await p.reload(); await ready(); const before = asked.length, hits = srv.log.length;   // airplane mode
  await p.click('#shot'); await p.click('#check'); await p.waitForFunction(() => pic && cur.state === 'done' && cur.seen, null, { timeout: 40000 });
  await p.screenshot({ path: path.join(out, 'ui-review.png') }); const usual = await p.evaluate(() => covers.length);
  const read = () => p.evaluate(() => new Promise((z) => { const h = worker.onmessage; worker.onmessage = (e) => { if (e.data.result) { worker.onmessage = h; z(e.data.result.lines.map((l) => l.text || '').join('\n')); } }; createImageBitmap(window.testBlob).then((im) => { const o = document.createElement('canvas'); o.width = im.width; o.height = im.height; const g = o.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, o.width, o.height); worker.postMessage({ id: -5, debug: 1, buf: d.data.buffer, width: o.width, height: o.height }); }); }));
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#save')]); const saved = path.join(out, 'saved.jpg'); await dl.saveAs(saved);
  const jpg = fs.readFileSync(saved); check('saved copy has no phone details (EXIF)', jpg[0] === 0xff && !jpg.includes('Exif'));
  await p.evaluate(async () => { window.testBlob = (await files())[0]; }); const t = await read();
  check('works in airplane mode', true); check('normal words still readable', /running/.test(t) && /Backup/i.test(t), JSON.stringify(t));
  for (const x of SECRETS) check('not readable in the saved copy: ' + x, !t.toLowerCase().includes(x.slice(0, 7)));
  // readers that join late load the app's own files, from the copy on the phone: only these exact names, and the server sees nothing
  const own = ['reader.js', 'engine/ort.wasm.min.js', 'engine/ort-wasm-simd-threaded.mjs', 'engine/ort-wasm-simd-threaded.wasm'].map((f) => 'GET ' + srv.url + f);
  check('nothing is sent after the picture', asked.slice(before).every((u) => / blob:/.test(u) || own.includes(u)) && srv.log.length === hits, asked.slice(before).join(' '));
  check('only plain downloads of its own files, ever', asked.every((u) => /^GET (blob:)?http:\/\/localhost/.test(u) && !u.endsWith('BODY')));

  await c.setOffline(false); const evil = await (async () => { const h = require('http'); let n = 0; const e = h.createServer((q, r) => { n++; r.setHeader('access-control-allow-origin', '*'); r.end('x'); }); await new Promise((z) => e.listen(0, z)); return { url: `http://127.0.0.1:${e.address().port}/`, hits: () => n, close: () => e.close() }; })();
  const tries = (u) => p.evaluate(async (u) => { const r = {}; r.fetch = await fetch(u, { method: 'POST', body: 'x' }).then(() => 'SENT', () => 'blocked');
    r.beacon = navigator.sendBeacon(u, 'x'); r.image = await new Promise((z) => { const i = new Image(); i.onload = () => z('SENT'); i.onerror = () => z('blocked'); i.src = u; });
    r.worker = await new Promise((z) => { const w = new Worker(URL.createObjectURL(new Blob([`fetch(${JSON.stringify(u)},{method:'POST',body:'x'}).then(()=>postMessage('SENT'),()=>postMessage('blocked'))`]))); w.onmessage = (e) => z(e.data); }); return r; }, u);
  const r = await tries(evil.url); await p.waitForTimeout(500); check('sending to another address is blocked (page, image, worker)', evil.hits() === 0, JSON.stringify(r) + ' arrived: ' + evil.hits()); evil.close();
  const kept = await p.evaluate(async () => { const k = []; for (const n of await caches.keys()) for (const q of await (await caches.open(n)).keys()) k.push(new URL(q.url).pathname); return { k, ls: Object.keys(localStorage), db: (await indexedDB.databases()).length }; });
  check('no picture in the phone storage', !kept.k.some((x) => /jpg|blob|masked/.test(x)) && !kept.db && kept.ls.every((x) => ['names', 'oneThread'].includes(x)));

  const n0 = await p.evaluate(() => covers.length), box = await p.evaluate(() => { const r = document.getElementById('stage').getBoundingClientRect(), k = covers[0]; return [r.x + view.x + k.cx * view.s, r.y + view.y + k.cy * view.s]; });
  await p.mouse.click(...box); const n1 = await p.evaluate(() => covers.length); await p.mouse.click(...box); const n2 = await p.evaluate(() => covers.length); check('tap removes a box, tap again covers', n1 === n0 - 1 && n2 === n0, [n0, n1, n2].join());
  await p.mouse.move(60, 140); await p.mouse.down(); await p.mouse.move(150, 175, { steps: 3 }); await p.mouse.up(); check('drawing adds a box', (await p.evaluate(() => covers.length)) === n0 + 1);
  await p.click('#finish'); check('Finish asks first', await p.evaluate(() => shots.length === 1)); await p.click('#finish'); check('the original is forgotten on Finish', await p.evaluate(() => pic === null && !shots.length && !cur && !busy && document.getElementById('view').width === 0));
  await p.click('#openNames'); await p.screenshot({ path: path.join(out, 'ui-names.png') });
  // a slow phone: the reader starts 2.5 s late
  const p2 = await c.newPage(); await p2.addInitScript(() => { const W = Worker; window.Worker = class extends W { postMessage(m, t) { m.init ? setTimeout(() => super.postMessage(m), 2500) : super.postMessage(m, t); } }; });
  await p2.goto(srv.url); await p2.waitForFunction(() => !document.getElementById('shot').disabled); const early = await p2.evaluate(() => { const r = isReady; document.getElementById('shot').click(); return !r; }); await p2.waitForFunction(() => shots.length); await p2.click('#check');
  await p2.waitForFunction(() => pic && cur.state === 'done' && cur.seen, null, { timeout: 40000 }); const cv = await p2.evaluate(() => covers.length); check('a picture taken before the reader is ready is read after it', early && cv === usual, [early, cv, usual].join());
  console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
