// One reader of the team: runs the two models on one processor core, on the pieces ocr-worker.js hands out.
/* global ort, BASE */
importScripts(BASE + 'engine/ort.wasm.min.js');
const model = {};
onmessage = async ({ data: m }) => {
  try {
    if (m.init) {
      ort.env.wasm.wasmPaths = BASE + 'engine/'; ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
      const o = { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled', logSeverityLevel: 3 };
      model.det = await ort.InferenceSession.create(new Uint8Array(m.det), o); model.rec = await ort.InferenceSession.create(new Uint8Array(m.rec), o);
      postMessage({ ready: true }); return;
    }
    const s = model[m.what], r = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', m.x, m.dims) }))[s.outputNames[0]];
    if (m.what === 'det') { const p = new Float32Array(r.data); postMessage({ out: p }, [p.buffer]); return; }
    // the best letter at each place along the line
    const [, T, C] = r.dims, d = r.data, k = new Uint16Array(T), v = new Float32Array(T);
    for (let t = 0; t < T; t++) { let b = -1; for (let j = 0; j < C; j++) { const x = d[t * C + j]; if (x > b) { b = x; k[t] = j; } } v[t] = b; }
    postMessage({ out: { k, v } }, [k.buffer, v.buffer]);
  } catch (x) { postMessage({ error: String(x && x.message || x) }); }
};
