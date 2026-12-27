// Shared by the browser tests: a plain file server (like GitHub Pages: no special headers) and Chrome.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PW || 'playwright-core');
const SITE = path.join(__dirname, '..', 'docs');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
exports.serve = (edit = (p, d) => d) => new Promise((ok) => {
  const log = [], s = http.createServer((q, r) => {
    log.push(q.method + ' ' + q.url); let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    fs.readFile(path.join(SITE, p), (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPE[path.extname(p)] || 'application/octet-stream' }); r.end(e ? '' : edit(p, d)); });
  }).listen(0, () => ok({ url: `http://localhost:${s.address().port}/`, log, close: () => s.close() }));
});
exports.launch = (args = []) => chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...args] });
exports.phone = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, hasTouch: true, permissions: ['camera'] };
