// A new version is published while the app is installed: it must arrive by itself, but not while a picture is open.
const { serve, launch, phone } = require('./lib');
(async () => {
  let n = 0; const srv = await serve((p, d) => (n && /(app|sw)\.js$/.test(p) && !/worker/.test(p) ? String(d).replace(/const VERSION = \d+/, 'const VERSION = ' + (900 + n)).replace(/screenmask-app-\d+/, 'screenmask-app-' + (900 + n)) : d));
  const b = await launch(), p = await (await b.newContext(phone)).newPage(); let bad = 0;
  const ver = (v) => p.waitForFunction((v) => document.getElementById('ver').textContent.startsWith('Version ' + v + ' '), v, { timeout: 20000 }).then(() => true, () => false);
  const check = (t, ok) => { if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + t); };
  await p.goto(srv.url); await p.waitForFunction(() => document.getElementById('ready').textContent.includes('offline'), null, { timeout: 40000 });
  n = 1; await p.reload(); check('opened once: the new version starts by itself', await ver(901));
  await p.waitForFunction(() => isReady && stream); n = 2;
  await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 300; add(c); look(shots[0]); return navigator.serviceWorker.getRegistration().then((r) => r.update()); });
  await p.waitForFunction(() => newer, null, { timeout: 20000 }); await p.waitForTimeout(500);
  check('a picture is open: it waits', await p.evaluate(() => VERSION === 901 && document.body.dataset.screen === 'review'));
  await p.click('#finish'); await p.click('#finish'); check('Finish: then it starts', await ver(902));
  console.log(await p.textContent('#ver')); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
