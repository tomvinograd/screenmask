// Reads the text in a picture, on the phone (PaddleOCR PP-OCRv5 through onnxruntime-web). Runs as a worker started from
// a blob, so it is under the page's own security rule: it can reach this site's files only.
/* global ort, findSecrets, BASE */
importScripts(BASE + 'engine/ort.wasm.min.js', BASE + 'detect.js');
let det, rec, dict;
const DET_LONG = 1600;

let files = 0;
async function init(threads, first) {
  const t0 = performance.now();
  ort.env.wasm.wasmPaths = BASE + 'engine/';
  ort.env.wasm.numThreads = threads; ort.env.logLevel = 'error';
  const get = async (f) => { const r = await fetch(BASE + 'engine/' + f); if (!r.ok) throw new Error(f + ' ' + r.status); return r; };
  const bytes = (f) => get(f).then((x) => x.arrayBuffer());
  // first opening: the engine downloads side by side with the models, not after them
  const [d, r, j] = await Promise.all([bytes('det2.onnx'), bytes('rec2.onnx'), get('dict.json').then((x) => x.json()), first && bytes('ort-wasm-simd-threaded.wasm')]);
  files = performance.now() - t0;
  // det2 / rec2 = the PP-OCRv5 files already optimized (tools/prepare-models.md): the phone does not repeat that work
  const o = { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled', logSeverityLevel: 3 };
  det = await ort.InferenceSession.create(new Uint8Array(d), o);
  rec = await ort.InferenceSession.create(new Uint8Array(r), o);
  dict = ['', ...j, ' '];
}

// a w x h piece of the picture, read along direction (ux, uy) from corner (x0, y0); step = picture pixels per output pixel
function sample(img, x0, y0, ux, uy, sx, sy, w, h, W, mean, std) {
  const { data, width: iw, height: ih } = img, n = W * h, out = new Float32Array(3 * n);
  const k = Math.min(4, Math.max(1, Math.round(Math.max(sx, sy)))), kk = k * k;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
      const a = (x + (i + 0.5) / k) * sx, c = (y + (j + 0.5) / k) * sy;
      const px = Math.min(iw - 1.001, Math.max(0, x0 + a * ux - c * uy - 0.5)), py = Math.min(ih - 1.001, Math.max(0, y0 + a * uy + c * ux - 0.5));
      const ix = px | 0, iy = py | 0, fx = px - ix, fy = py - iy, p = (iy * iw + ix) * 4, q = p + iw * 4;
      const w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
      r += data[p] * w0 + data[p + 4] * w1 + data[q] * w2 + data[q + 4] * w3;
      g += data[p + 1] * w0 + data[p + 5] * w1 + data[q + 1] * w2 + data[q + 5] * w3;
      b += data[p + 2] * w0 + data[p + 6] * w1 + data[q + 2] * w2 + data[q + 6] * w3;
    }
    const o = y * W + x;   // the models want blue, green, red
    out[o] = (b / kk / 255 - mean[0]) / std[0]; out[n + o] = (g / kk / 255 - mean[1]) / std[1]; out[2 * n + o] = (r / kk / 255 - mean[2]) / std[2];
  }
  return out;
}

function minRect(pts) {   // smallest turned rectangle around the points
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (ps) => { const h = []; for (const p of ps) { while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const hull = [...half(pts), ...half([...pts].reverse())];
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!l) continue;
    const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const p of hull) { const u = p[0] * ux + p[1] * uy, v = -p[0] * uy + p[1] * ux; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) { const u = (u0 + u1) / 2, v = (v0 + v1) / 2; best = { area, cx: u * ux - v * uy, cy: u * uy + v * ux, w: u1 - u0, h: v1 - v0, t: Math.atan2(uy, ux) }; }
  }
  if (!best) return null;
  while (best.t > Math.PI / 4) { best.t -= Math.PI / 2; [best.w, best.h] = [best.h, best.w]; }
  while (best.t <= -Math.PI / 4) { best.t += Math.PI / 2; [best.w, best.h] = [best.h, best.w]; }
  return best;
}

async function findLines(img) {
  const s = Math.min(1.5, DET_LONG / Math.max(img.width, img.height));
  const w = Math.max(32, Math.round(img.width * s / 32) * 32), h = Math.max(32, Math.round(img.height * s / 32) * 32);
  const sx = img.width / w, sy = img.height / h;
  const x = sample(img, 0, 0, 1, 0, sx, sy, w, h, w, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
  const res = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, w]) });
  const p = res[det.outputNames[0]].data, seen = new Uint8Array(w * h), stack = [], boxes = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || p[i] < 0.3) continue;
    let sum = 0, n = 0; const edge = []; stack.push(i); seen[i] = 1;
    while (stack.length) {
      const q = stack.pop(), qx = q % w, qy = (q / w) | 0; sum += p[q]; n++;
      let inside = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = qx + dx, ny = qy + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) { inside = false; continue; }
        const m = ny * w + nx; if (p[m] < 0.3) { inside = false; continue; }
        if (!seen[m]) { seen[m] = 1; stack.push(m); }
      }
      if (!inside) edge.push([qx * sx, qy * sy], [(qx + 1) * sx, qy * sy], [qx * sx, (qy + 1) * sy], [(qx + 1) * sx, (qy + 1) * sy]);
    }
    if (n < 12 || sum / n < 0.45) continue;
    const r = minRect(edge); if (!r) continue;
    const grow = r.w * r.h * 1.5 / (2 * (r.w + r.h)); r.w += 2 * grow; r.h += 2 * grow;
    boxes.push(r);
  }
  return join(boxes);
}

// pieces of one line that touch become one line again, so a name is never cut between two boxes
function join(boxes) {
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j], h = Math.min(a.h, b.h), A = a.w >= b.w ? a : b;
      if (a.w < a.h * 0.8 && b.w < b.h * 0.8) continue;
      if (Math.max(a.h, b.h) > 1.5 * h || (Math.min(a.w, b.w) > 2.5 * h && Math.abs(a.t - b.t) > 0.08)) continue;
      const c = Math.cos(A.t), s = Math.sin(A.t), dx = b.cx - a.cx, dy = b.cy - a.cy, along = Math.abs(dx * c + dy * s), off = Math.abs(-dx * s + dy * c);
      // measured at the touching ends, so a slightly wrong tilt on a long line does not matter
      if (along - (a.w + b.w) / 2 > 0.1 * h || along < Math.max(a.w, b.w) / 2 || off > 0.35 * h) continue;
      const pts = [a, b].flatMap((q) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const x = u * q.w / 2, y = v * q.h / 2; return [q.cx + x * Math.cos(q.t) - y * Math.sin(q.t), q.cy + x * Math.sin(q.t) + y * Math.cos(q.t)]; }));
      const r = minRect(pts); if (!r || r.h > 1.45 * h) continue;
      r.parts = [...(a.parts || [a]), ...(b.parts || [b])];
      boxes[i] = r; boxes.splice(j, 1); again = true; j--;
    }
  }
  return boxes;
}
const turnBox = (b, q, w, h) => { const [cx, cy] = q === 1 ? [h - b.cy, b.cx] : q === 2 ? [w - b.cx, h - b.cy] : [b.cy, w - b.cx]; return q === 2 ? { ...b, parts: undefined, cx, cy } : { cx, cy, w: b.h, h: b.w, t: b.t }; };

async function readLine(img, b) {
  const H = 48, w = Math.max(16, Math.round(b.w * H / b.h)), W = Math.ceil((w + 8) / 32) * 32, c = Math.cos(b.t), s = Math.sin(b.t);
  const x0 = b.cx - b.w / 2 * c + b.h / 2 * s, y0 = b.cy - b.w / 2 * s - b.h / 2 * c;
  const x = sample(img, x0, y0, c, s, b.w / w, b.h / H, w, H, W, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
  const o = (await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, H, W]) }))[rec.outputNames[0]];
  const [, T, C] = o.dims, d = o.data; let text = '', last = 0, sum = 0; const at = [], conf = [];
  for (let t = 0; t < T; t++) {
    let k = 0, v = -1; for (let j = 0; j < C; j++) if (d[t * C + j] > v) { v = d[t * C + j]; k = j; }
    if (k && k !== last) { const ch = dict[k] || '?'; for (const u of ch) { text += u; at.push((t + 0.5) / T * W / w); conf.push(v); } sum += v; } 
    last = k;
  }
  return { text, at, conf, score: conf.length ? sum / conf.length : 0 };
}

function turn(img, q) {   // q quarter turns clockwise
  if (!q) return img;
  const { width: w, height: h } = img, a = new Uint32Array(img.data.buffer, img.data.byteOffset, w * h), W = q % 2 ? h : w, H = q % 2 ? w : h, o = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = q === 1 ? h - 1 - y : q === 2 ? w - 1 - x : y, ny = q === 1 ? x : q === 2 ? h - 1 - y : w - 1 - x;
    o[ny * W + nx] = a[y * w + x];
  }
  return { data: new Uint8ClampedArray(o.buffer), width: W, height: H };
}

async function quality(img, boxes) {
  const top = [...boxes].sort((a, b) => b.w / b.h - a.w / a.h).slice(0, 6); let s = 0;
  for (const b of top) { const r = await readLine(img, b); s += r.text.length > 2 ? r.score : 0; }
  return top.length ? s / top.length : 0;
}

async function scan(img, extra, say) {
  let q = 0, pic = img, boxes = await findLines(img); const flat = boxes.flatMap((b) => b.parts || [b]);
  const long = boxes.filter((b) => Math.max(b.w, b.h) > 2 * Math.min(b.w, b.h)), tall = long.filter((b) => b.h > b.w).length > long.length / 2;
  let best = tall ? 0 : await quality(img, boxes);
  if (boxes.length && best < 0.8) for (const k of tall ? [1, 3] : [2]) {   // the phone was held sideways or upside down
    const im = turn(img, k), bs = join(flat.map((b) => turnBox(b, k, img.width, img.height))), s = await quality(im, bs);
    if (s > best + 0.05) { best = s; q = k; pic = im; boxes = bs; }
  }
  const lines = [], covers = [], todo = boxes.flatMap((b) => [b, ...(b.parts || []).filter((p) => p.w > 2 * p.h).map((p) => ({ ...p, part: true }))]); let small = 0;
  const put = (b, f0, f1, kind, sure) => { const mid = ((f0 + f1) / 2 - 0.5) * b.w; covers.push({ cx: b.cx + mid * Math.cos(b.t), cy: b.cy + mid * Math.sin(b.t), w: (f1 - f0) * b.w, h: b.h, t: b.t, kind, sure }); };
  const read = [], open = [];
  for (let i = 0; i < todo.length; i++) {
    const b = todo[i], r = await readLine(pic, b); say(i + 1, todo.length);
    const line = { cx: b.cx, cy: b.cy, w: b.w, h: b.h, t: b.t };
    if (!b.part) { lines.push(line); if (b.h < 16) small++; }   // a joined line is read whole and also piece by piece: what either finds is covered
    const n = r.text.length;
    if (!n || r.score < 0.6) { if (b.w > 2 * b.h && !b.part) covers.push({ ...line, kind: 'unread', sure: false }); continue; }   // could not read it: cover it all
    line.text = r.text; line.score = r.score; if (!b.part) read.push({ b, r });
    const cw = n > 1 ? (r.at[n - 1] - r.at[0]) / (n - 1) : 1, more = b.part ? 0 : 0.3 * b.h / b.w;
    for (const m of findSecrets(r.text, extra)) {
      // half way to the neighbour letter on each side, a little more for safety; past the end of the line for the last letters
      // an address that does not start with 10 / 172 / 192 may have lost its first digit: cover more before it
      const cut = m.kind === 'ip' && !/^(10|172|192)\D/.test(r.text.slice(m.a));
      const f0 = m.a <= 1 ? -more : Math.min((r.at[m.a - 1] + r.at[m.a]) / 2, r.at[m.a] - cw * (cut ? 2.6 : 1.2));
      const f1 = m.b === n ? 1 + more : Math.max((r.at[m.b - 1] + r.at[m.b]) / 2, r.at[m.b - 1] + cw * 1.2);
      put(b, f0, f1, m.kind, m.sure);
      if (!b.part && m.a === 0) open.push({ b, dir: -1 }); if (!b.part && m.b === n) open.push({ b, dir: 1 });
    }
  }
  // a name at the very end of its box may go on in the next box: cover that one's first word too
  for (const { b, dir } of open) {
    const c = Math.cos(b.t), s = Math.sin(b.t), ex = b.cx + dir * b.w / 2 * c, ey = b.cy + dir * b.w / 2 * s;
    for (const { b: o, r } of read) {
      if (o === b || Math.max(o.h, b.h) > 2.2 * Math.min(o.h, b.h)) continue;
      const ox = o.cx - dir * o.w / 2 * Math.cos(o.t) - ex, oy = o.cy - dir * o.w / 2 * Math.sin(o.t) - ey, h = Math.min(b.h, o.h), gap = dir * (ox * c + oy * s);
      if (gap > 0.15 * h || gap < -1.2 * h || Math.abs(-ox * s + oy * c) > 0.5 * h) continue;
      const sp = dir > 0 ? r.text.search(/\s/) : r.text.search(/\s\S*$/);
      if (sp < 0) put(o, 0, 1, 'server', false); else if (dir > 0) put(o, 0, r.at[sp], 'server', false); else put(o, r.at[sp], 1, 'server', false);
    }
  }
  return { turn: q, lines, covers, small: boxes.length > 0 && small > boxes.length / 3 };
}

onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.init) { await init(m.init, m.first); postMessage({ ready: true, files }); return; }
    const r = await scan({ data: new Uint8ClampedArray(m.buf), width: m.width, height: m.height }, m.extra, (i, n) => postMessage({ id: m.id, prog: i / n }));
    if (!m.debug) for (const l of r.lines) delete l.text;   // the page needs only the places, not the words
    postMessage({ id: m.id, result: r });
  } catch (x) { postMessage({ id: m.id, error: String(x && x.message || x) }); }
};
