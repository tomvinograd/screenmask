// Keeps the app's own files on the phone, so it opens and works with no network. It never sees or stores pictures.
// A change to the app = a new number in APP; a new text reader = a new number in ENGINE.
const APP = 'screenmask-app-9', ENGINE = 'screenmask-engine-2';
const APP_FILES = ['./', 'app.js', 'style.css', 'detect.js', 'ocr-worker.js', 'reader.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const ENGINE_FILES = ['engine/ort.wasm.min.js', 'engine/ort-wasm-simd-threaded.mjs', 'engine/ort-wasm-simd-threaded.wasm', 'engine/det2.onnx', 'engine/rec2.onnx', 'engine/dict.json'];
const RULE = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:; style-src 'self'; manifest-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const a = await caches.open(APP), g = await caches.open(ENGINE);
  await Promise.all([...APP_FILES.map((f) => a.add(new Request(f, { cache: 'reload' }))),
    ...ENGINE_FILES.map(async (f) => { if (!(await g.match(f))) await g.add(f); })]);
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('screenmask-') && k !== APP && k !== ENGINE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) { e.respondWith(Response.error()); return; }
  e.respondWith((async () => {
    const want = e.request.mode === 'navigate' ? './' : e.request, o = { ignoreSearch: true };
    const r = (await (await caches.open(APP)).match(want, o)) || (await (await caches.open(ENGINE)).match(want, o)) || (await fetch(e.request));
    if (/\.(wasm|onnx)$/.test(url.pathname)) return r;   // as is: the browser can then start the engine while reading it, and keep it prepared
    // these headers also let the text reader use several processor cores (faster)
    const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Content-Security-Policy', RULE); h.set('Referrer-Policy', 'no-referrer');
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  })());
});
