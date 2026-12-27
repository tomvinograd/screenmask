# ScreenMask
Take a picture of a screen; server names, URLs and IPs are covered on the phone, and only the covered copy can be saved or shared. `docs/` is the whole app (static files, installable, works offline).

- **Nothing leaves the phone:** no server, no upload code; a Content-Security-Policy blocks every address but the site's own files. The original stays in memory only.
- `docs/detect.js` what counts as a secret · `docs/ocr-worker.js` reads the text · `docs/app.js` camera, review, saving · `docs/sw.js` offline copy (raise the number in `APP` with every change)
- `node tests/stretch.js`: the reader stops too early, the box must still reach the end of the address
- **Tests** (need `playwright-core` + Chrome; `PW` = its folder): `node --test tests/detect.test.js` · `node tests/privacy.js` · `node tests/instant.js <folder with cam.mjpeg>` (several pictures in a row) · `node tests/accuracy.js -` (about a minute; a second word, e.g. `sideways`, runs only those)
- **Made with** PaddleOCR PP-OCRv5 models (Apache-2.0) and onnxruntime-web (MIT).

With every change raise both `VERSION` in `docs/app.js` and `APP` in `docs/sw.js` (a test compares them); `node tests/update.js` checks that phones get it by themselves.
