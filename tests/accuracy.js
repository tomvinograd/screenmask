// Fake screens with known secrets, "photographed" (tilt, blur, noise, moire, JPEG), read by the real app code.
// Reports each secret that was not fully covered. node tests/accuracy.js [folder for pictures]
const { serve, launch, phone } = require('./lib'); const fs = require('fs'), path = require('path');
const out = process.argv[2] === '-' ? '' : process.argv[2];   // - = no pictures (faster) if (out) fs.mkdirSync(out, { recursive: true });
const S = (t) => `<b>${t.replace(/&/g, '&amp;')}</b>`, pick = (a, r) => a[Math.floor(r() * a.length)];
const rng = (s) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const name = (r) => { const l = () => String.fromCharCode(97 + Math.floor(r() * 26)); return l() + l() + l() + (1000 + Math.floor(r() * 9000)) + pick(['', 'test', 'bob', 'mocktest', 'prod', 'db'], r); };
const ip = (r) => [10, 172, 192][Math.floor(r() * 3)] + '.' + [0, 0, 0].map(() => Math.floor(r() * 255)).join('.');
const url = (r) => pick(['https://portal.mocktrack.com/login', 'http://' + name(r) + ':8080/api/v1', 'https://git.mock.local/ops/repo', 'grafana.mocktrack.io', 'https://mock-sight.co.il/a?id=42'], r);
const words = 'service running stopped healthy backup finished user login failed memory usage high restart pending update installed disk space warning'.split(' ');
const w = (r, n) => Array.from({ length: n }, () => pick(words, r)).join(' ');
const PAGES = {
  terminal: (r) => `<body style="background:#0c0c0c;color:#ccc;font:16px/1.35 Consolas,monospace;padding:14px;white-space:pre">` + Array.from({ length: 28 }, (_, i) => [() => `[admin@${S(name(r))} ~]$ ping ${S(ip(r))}`, () => `64 bytes from ${S(ip(r))}: icmp_seq=${i} ttl=64 time=0.${i} ms`, () => `2026-12-28 10:${10 + i}:02 INFO ${w(r, 4)}`, () => `curl ${S(url(r))}`, () => `${S(name(r))}   Ready    ${w(r, 2)}   ${i}d`][i % 5]()).join('\n'),
  table: (r) => `<body style="background:#fff;color:#222;font:15px 'Segoe UI';padding:20px"><h2>Server inventory</h2><table cellpadding=7 style="border-collapse:collapse" border=1><tr><th>Name<th>Address<th>Status<th>Link<th>Notes</tr>` + Array.from({ length: 16 }, () => `<tr><td>${S(name(r))}<td>${S(ip(r))}<td>${pick(['Running', 'Stopped'], r)}<td>${S(url(r))}<td>${w(r, 2)}</tr>`).join('') + '</table>',
  dark: (r) => `<body style="background:#1e2430;color:#d6deeb;font:15px/1.7 'Segoe UI';padding:20px"><h2>Alerts</h2>` + Array.from({ length: 16 }, (_, i) => `<div style="background:${i % 2 ? '#273042' : '#1e2430'}">⚠ ${w(r, 3)} on ${S(name(r))} (${S(ip(r))}) see ${S(url(r))} for details</div>`).join(''),
};
const SHOTS = { straight: [0, 0, 0.3, 1], tilted: [4, 0.00006, 0.7, 1], hard: [-7, 0.00012, 1.1, 1], sideways: [90, 0, 0.6, 1], far: [2, 0.00004, 0.7, 0.6] };

(async () => {
  const [srv, b] = await Promise.all([serve(), launch()]); const ctx = await b.newContext(phone); const t0 = Date.now(), all = [];
  const only = process.argv[3];   // e.g. sideways: just these shots
  let jobs = Object.keys(PAGES).flatMap((p, i) => Object.keys(SHOTS).map((s, j) => ({ p, s, seed: i * 100 + j * 7 + 5 })));
  if (only) jobs = jobs.filter((j) => (j.p + '/' + j.s).includes(only));
  const run = async () => {
    const app = await ctx.newPage(); await app.goto(srv.url); await app.evaluate(() => { const p = worker.postMessage.bind(worker); worker.postMessage = (m, t) => p({ ...m, debug: 1 }, t); }); await app.waitForFunction(() => isReady, null, { timeout: 50000 });
    for (let j; (j = jobs.shift());) {
      const scr = await b.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 2 }); await scr.setContent(PAGES[j.p](rng(j.seed)));
      const png = (await scr.screenshot()).toString('base64');
      const truth = await scr.$$eval('b', (e) => e.flatMap((x) => [...x.getClientRects()].map((q) => ({ t: x.textContent, x: q.x * 2, y: q.y * 2, w: q.width * 2, h: q.height * 2 }))).filter((q) => q.x + q.w < 2190 && q.y + q.h < 1390)); await scr.close();
      const r = await app.evaluate(async ({ png, truth, shot, keep }) => {
        const [deg, persp, blur, size] = shot, im = new Image(); im.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))])); await im.decode();
        const side = deg === 90, W = side ? 2160 : 2880, H = side ? 2880 : 2160, a = deg * Math.PI / 180, k = size * 1.15, c = Math.cos(a) * k, s = Math.sin(a) * k;
        const fwd = (x, y) => { x -= 1100; y -= 700; const X = x * c - y * s, Y = x * s + y * c, d = 1 + persp * X; return [X / d + W / 2, Y / d + H / 2]; };
        const src = document.createElement('canvas'); src.width = 2200; src.height = 1400; const sg = src.getContext('2d'); sg.filter = `blur(${blur}px)`; sg.drawImage(im, 0, 0); const sd = sg.getImageData(0, 0, 2200, 1400).data;
        const o = document.createElement('canvas'); o.width = W; o.height = H; const og = o.getContext('2d', { willReadFrequently: true }), od = og.createImageData(W, H), n = k * k;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const px = x - W / 2, d = 1 / (1 - persp * px), X = px * d, Y = (y - H / 2) * d, u = ((X * c + Y * s) / n + 1100) | 0, v = ((-X * s + Y * c) / n + 700) | 0, q = (y * W + x) * 4, on = u >= 0 && v >= 0 && u < 2200 && v < 1400, m = 1 + 0.07 * Math.sin(x * 0.9 + y * 0.13), g = (Math.random() - 0.5) * 26;
          for (let j = 0; j < 3; j++) od.data[q + j] = (on ? sd[(v * 2200 + u) * 4 + j] * 0.88 * m + 14 : 45) + g; od.data[q + 3] = 255;
        }
        og.putImageData(od, 0, 0); const jpg = await new Promise((z) => o.toBlob(z, 'image/jpeg', 0.85)), bm = await createImageBitmap(jpg); og.drawImage(bm, 0, 0);
        const t = performance.now(); wipe(); look(add(o)); await new Promise((z) => { const f = () => (pic && cur.state === 'done' && cur.seen ? z() : setTimeout(f, 20)); f(); }); const ms = performance.now() - t;
        const tw = pic.width !== W || side; const missed = [];
        for (const q of truth) {   // the middle of each letter's place, across the whole secret
          let hit = 0, N = 60, bad = []; for (let i = 0; i < N; i++) { let [x, y] = fwd(q.x + q.w * (i + 0.5) / N, q.y + q.h * 0.55); if (side && pic.width !== W) [x, y] = [y, W - x]; if (x < 0 || y < 0 || x >= pic.width || y >= pic.height || covers.some((z) => inside(z, x, y))) hit++; else bad.push(i); }
          if (hit < N) { const [x, y] = fwd(q.x + q.w / 2, q.y + q.h / 2), l = lines.filter((z) => inside(z, x, y)).map((z) => z.text).join(' // '); missed.push(`${q.t} ${Math.round(hit / N * 100)}% ${bad[0] === 0 ? 'start' : bad.at(-1) === N - 1 ? 'end' : 'middle'} [read: ${l}]`); };
        }
        let img = ''; if (keep) { const p = document.createElement('canvas'); p.width = pic.width; p.height = pic.height; paint(p.getContext('2d'), true); img = p.toDataURL('image/jpeg', 0.8).split(',')[1]; }
        const extra = covers.filter((z) => !truth.some((q) => { let [x, y] = fwd(q.x + q.w / 2, q.y + q.h / 2); if (side && pic.width !== W) [x, y] = [y, W - x]; return inside(z, x, y) || Math.hypot(z.cx - x, z.cy - y) < z.w / 2; })).length;
        return { ms, missed, n: truth.length, covers: covers.length, extra, img, warn: !$('warn').hidden };
      }, { png, truth, shot: SHOTS[j.s], keep: !!out });
      all.push({ ...j, ...r }); if (out) fs.writeFileSync(path.join(out, `${j.p}-${j.s}.jpg`), Buffer.from(r.img, 'base64'));
      console.log(`${j.p}/${j.s}: ${r.n - r.missed.length}/${r.n} fully covered, ${r.extra} extra boxes, ${(r.ms / 1000).toFixed(1)} s${r.warn ? ', small-text warning' : ''}${r.missed.length ? '\n    missed: ' + r.missed.join(' | ') : ''}`);
    }
  };
  await Promise.all([run(), run()]);   // each page has its own team of readers
  const n = all.reduce((a, x) => a + x.n, 0), m = all.reduce((a, x) => a + x.missed.length, 0);
  console.log(`TOTAL ${n - m}/${n} secrets fully covered, ${all.reduce((a, x) => a + x.extra, 0)} extra boxes, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  await b.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
