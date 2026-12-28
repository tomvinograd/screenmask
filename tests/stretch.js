// The reader stops too early (its boxes are cut to 60-85%): the covers must still reach the end of each name and address,
// and must not swallow the words around them. Tilted, striped, noisy, underlined links, large text like a close photo.
const { serve, launch, phone } = require('./lib'), fs = require('fs');
(async () => {
  const [srv, b] = await Promise.all([serve(), launch()]), c = await b.newContext(phone), p = await c.newPage(); await p.goto(srv.url); await p.waitForFunction(() => isReady, null, { timeout: 50000 }); let bad = 0;
  const q = await b.newPage({ viewport: { width: 760, height: 430 }, deviceScaleFactor: 3 });
  for (const [font, deg] of [['19px Consolas', 2], ['bold 19px Consolas', -3], ['20px Segoe UI', 3]]) for (const [cut, last] of [[1, 'https://dsfa.mocka.com'], [0.85, 'https://dsfa.mocka.com'], [0.8, 'mkx2573mocktest'], [0.85, '172.16.204.119'], [-0.24, 'https://dsfa.mocka.com']]) {
    await q.setContent(`<body style="background:#4a3540;color:#eee;font:${font};padding:70px 20px"><b style="font-weight:inherit">mkx4320bob</b> is the right place <b style="font-weight:inherit;${last[0] === 'h' ? 'text-decoration:underline' : ''}">${last}</b><br>hello bye wow`);
    const tr = await q.$$eval('b', (e) => e.map((x) => { const r = x.getBoundingClientRect(); return [r.x * 3, r.y * 3, r.width * 3, r.height * 3]; })), png = (await q.screenshot()).toString('base64');
    const r = await p.evaluate(async ({ png, deg, tr, cut }) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + png; await im.decode(); const o = document.createElement('canvas'); o.width = 2280; o.height = 1290; const g = o.getContext('2d'), a = deg * Math.PI / 180;
      g.fillStyle = '#4a3540'; g.fillRect(0, 0, 2280, 1290); g.translate(1140, 645); g.rotate(a); g.filter = 'blur(1.6px)'; g.drawImage(im, -1140, -645); const d = g.getImageData(0, 0, 2280, 1290);
      for (let i = 0; i < d.data.length; i += 4) { const x = (i / 4) % 2280, y = (i / 4 / 2280) | 0, m = 1 + 0.1 * Math.sin(x * 0.7 + y * 0.2), n = (Math.random() - 0.5) * 24; for (let j = 0; j < 3; j++) d.data[i + j] = d.data[i + j] * m + n; }
      const res = await new Promise((z) => { const h = worker.onmessage; worker.onmessage = (e) => { if (e.data.result || e.data.error) { worker.onmessage = h; z(e.data.result || { covers: [], lines: [] }); } }; worker.postMessage({ id: -7, debug: 1, cut: cut === 1 ? 0 : cut, buf: d.data.buffer, width: 2280, height: 1290 }); });
      const at = (x, y) => { x -= 1140; y -= 645; return [x * Math.cos(a) - y * Math.sin(a) + 1140, x * Math.sin(a) + y * Math.cos(a) + 645]; };
      const part = ([x, y, w, h]) => { let k = 0; for (let i = 0; i < 80; i++) { const z = at(x + w * (i + 0.5) / 80, y + h * 0.55); if (res.covers.some((v) => inside(v, z[0], z[1]))) k++; } return Math.round(k / 0.8); };
      const [n, u] = tr; return { got: [part(n), part(u)], between: part([n[0] + n[2] + 60, n[1], u[0] - n[0] - n[2] - 120, n[3]]), text: res.lines.map((l) => l.text).join(' / '), ms: Math.round(res.find + res.read) };
    }, { png, deg, tr, cut });
    const ok = r.got.every((x) => x === 100) && r.between < 15; if (!ok) bad++;
    console.log((ok ? 'PASS ' : 'FAIL ') + font + ', cut ' + cut + ': covered ' + r.got.join('% ') + '%, words between ' + r.between + '%, ' + r.ms + ' ms  read: ' + r.text);
  }
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
