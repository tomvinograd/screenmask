// Reads the text in a picture, on the phone (PaddleOCR PP-OCRv5 through onnxruntime-web). Runs as a worker started from
// a blob, so it is under the page's own security rule: it can reach this site's files only.
/* global findSecrets, BASE */
importScripts(BASE + 'detect.js');
let dict;
const DET_LONG = 1600;   // always this much detail: a lighter first look missed small text next to big text

// ---------- the team of readers (reader.js): each takes the next piece as soon as it is free, so slow cores do not hold up fast ones ----------
const team = [], jobs = [];
let files = 0;
function hire(det, rec) {
  return new Promise((ok, no) => {
    const w = new Worker(URL.createObjectURL(new Blob([`const BASE = ${JSON.stringify(BASE)}; importScripts(BASE + 'reader.js');`], { type: 'text/javascript' }))), me = { w, job: null };
    const gone = (why) => { const i = team.indexOf(me); if (i < 0) { no(new Error(why)); return; } team.splice(i, 1); w.terminate(); if (me.job) { if (team.length && !me.job.again) { me.job.again = true; jobs.unshift(me.job); } else me.job.no(new Error(why)); } hand(); };
    w.onerror = (e) => { e.preventDefault && e.preventDefault(); gone(e.message || 'a reader stopped'); };
    w.onmessage = ({ data: m }) => {
      if (m.ready) { team.push(me); ok(); hand(); return; }
      if (m.error) { gone(m.error); return; }
      const j = me.job; me.job = null; hand(); j.ok(m.out);
    };
    w.postMessage({ init: true, det, rec });
  });
}
function hand() {
  if (!team.length) { while (jobs.length) jobs.shift().no(new Error('no reader left')); return; }
  for (const r of team) if (!r.job && jobs.length) { const j = r.job = jobs.shift(), x = j.make(); r.w.postMessage({ what: j.what, x, dims: j.dims }, [x.buffer]); }
}
const run = (what, dims, make) => new Promise((ok, no) => { jobs.push({ what, dims, make, ok, no }); hand(); });

async function init(readers, first) {
  const t0 = performance.now();
  const get = async (f) => { const r = await fetch(BASE + 'engine/' + f); if (!r.ok) throw new Error(f + ' ' + r.status); return r; };
  const bytes = (f) => get(f).then((x) => x.arrayBuffer());
  // first opening: the engine downloads side by side with the models, not after them
  const [d, r, j] = await Promise.all([bytes('det2.onnx'), bytes('rec2.onnx'), get('dict.json').then((x) => x.json()), first && bytes('ort-wasm-simd-threaded.wasm')]);
  files = performance.now() - t0; dict = ['', ...j, ' '];
  // det2 / rec2 = the PP-OCRv5 files already optimized (tools/prepare-models.md). One reader is enough to start; the others join when they are ready
  await hire(d, r); (async () => { for (let i = 1; i < readers; i++) await hire(d, r).catch(() => {}); })();
}

// a w x h piece of the picture, read along direction (ux, uy) from corner (x0, y0); step = picture pixels per output pixel
function sample(img, x0, y0, ux, uy, sx, sy, w, h, W, mean, std) {
  const { data, width: iw, height: ih } = img, n = W * h, out = new Float32Array(3 * n);
  const k = Math.min(4, Math.max(1, Math.round(Math.max(sx, sy)))), kk = k * k;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    if (k > 2) {   // made smaller: plain picture points are enough (4 times less work)
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
        const a = (x + (i + 0.5) / k) * sx, c = (y + (j + 0.5) / k) * sy;
        const ix = Math.min(iw - 1, Math.max(0, (x0 + a * ux - c * uy) | 0)), iy = Math.min(ih - 1, Math.max(0, (y0 + a * uy + c * ux) | 0)), p = (iy * iw + ix) * 4;
        r += data[p]; g += data[p + 1]; b += data[p + 2];
      }
    } else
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

async function findLines(img) { return join(await look(img, { x: 0, y: 0, w: img.width, h: img.height }, Math.min(1.5, DET_LONG / Math.max(img.width, img.height)))); }
async function look(img, part, s) {
  const w = Math.max(32, Math.round(part.w * s / 32) * 32), h = Math.max(32, Math.round(part.h * s / 32) * 32);
  const sx = part.w / w, sy = part.h / h, p = new Float32Array(w * h);
  // in tiles that overlap, side by side
  const cols = Math.ceil(w / 832), rows = Math.ceil(h / 832), M = 96, cw = Math.ceil(w / cols / 32) * 32, ch = Math.ceil(h / rows / 32) * 32, tiles = [];
  for (let y = 0; y < h; y += ch) for (let x = 0; x < w; x += cw) tiles.push([x, y]);
  await Promise.all(tiles.map(async ([x, y]) => {
    const x0 = Math.max(0, x - M), y0 = Math.max(0, y - M), x1 = Math.min(w, x + cw + M), y1 = Math.min(h, y + ch + M), W = x1 - x0, H = y1 - y0;
    const o = await run('det', [1, 3, H, W], () => sample(img, part.x + x0 * sx, part.y + y0 * sy, 1, 0, sx, sy, W, H, W, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]));
    // where tiles overlap the stronger one counts; the outermost 16 points of a tile are not reliable
    const l = x0 ? 16 : 0, t = y0 ? 16 : 0, e = x1 < w ? 16 : 0, f = y1 < h ? 16 : 0;
    for (let v = t; v < H - f; v++) for (let u = l, i = v * W + l, k = (v + y0) * w + x0 + l; u < W - e; u++, i++, k++) if (o[i] > p[k]) p[k] = o[i];
  }));
  const seen = new Uint8Array(w * h), stack = [], boxes = [];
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
    const grow = r.w * r.h * 1.5 / (2 * (r.w + r.h)); r.w += 2 * grow; r.h += 2 * grow; r.cx += part.x; r.cy += part.y;
    boxes.push(r);
  }
  return boxes;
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

// The reader skips letters in very long lines, so those are read in pieces that overlap, and joined at a space
const wider = (h) => (h < 90 ? 1.35 : 1.1);   // small letters a little wider than they are: the reader then keeps double ones (666)
const LONGEST = 13, OVER = 3;   // in line heights
async function readLine(img, b) {
  if (b.w <= LONGEST * 1.25 * b.h) return readPiece(img, b);
  const n = Math.ceil((b.w / b.h - OVER) / (LONGEST - OVER)), w = (b.w + (n - 1) * OVER * b.h) / n, hop = w - OVER * b.h, c = Math.cos(b.t), s = Math.sin(b.t);
  const pieces = await Promise.all(Array.from({ length: n }, (_, i) => { const mid = i * hop + w / 2 - b.w / 2; return readPiece(img, { cx: b.cx + mid * c, cy: b.cy + mid * s, w, h: b.h, t: b.t }); }));
  let text = '', at = [], conf = [];
  for (let i = 0; i < n; i++) {
    const x0 = i * hop, r = pieces[i], pos = r.at.map((a) => (x0 + a * w) / b.w);
    let from = 0;
    if (i) {
      const z = (x0 + OVER * b.h / 2) / b.w, half = OVER * b.h * 0.36 / b.w; let cut = z, best = half;
      for (let k = 0; k < text.length; k++) if (text[k] === ' ' && Math.abs(at[k] - z) < best) { best = Math.abs(at[k] - z); cut = at[k]; }
      let k = at.findIndex((a) => a > cut); if (k < 0) k = at.length; text = text.slice(0, k); at.length = conf.length = k;
      from = pos.findIndex((a) => a > cut); if (from < 0) from = pos.length;
      // the same letter seen by both pieces right at the cut
      if (from < pos.length && k && r.text[from] === text[k - 1] && text[k - 1] !== ' ' && (pos[from] - at[k - 1]) * b.w < 0.12 * b.h) from++;
    }
    text += r.text.slice(from); at = at.concat(pos.slice(from)); conf = conf.concat(r.conf.slice(from));
  }
  return { text, at, conf, score: conf.length ? conf.reduce((x, y) => x + y) / conf.length : 0 };
}
async function readPiece(img, b) {
  const H = 48, w = Math.max(16, Math.round(b.w * H / b.h * wider(b.h))), W = Math.ceil((w + 8) / 32) * 32, c = Math.cos(b.t), s = Math.sin(b.t);
  const x0 = b.cx - b.w / 2 * c + b.h / 2 * s, y0 = b.cy - b.w / 2 * s - b.h / 2 * c;
  const o = await run('rec', [1, 3, H, W], () => sample(img, x0, y0, c, s, b.w / w, b.h / H, w, H, W, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]));
  const T = o.k.length; let text = '', last = 0, sum = 0; const at = [], conf = [];
  for (let t = 0; t < T; t++) {
    const k = o.k[t], v = o.v[t];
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

const kept = new Map();   // each line is read once
const once = (img, b) => { if (!kept.has(b)) kept.set(b, readLine(img, b)); return kept.get(b); };
async function quality(img, boxes) {
  // four lines of a handy length say enough; the two best count, as stripes and specks look like bad lines
  const top = boxes.filter((b) => b.w > 3 * b.h).sort((a, b) => Math.abs(a.w / a.h - 8) - Math.abs(b.w / b.h - 8)).slice(0, 4);
  const got = (await Promise.all((top.length ? top : boxes.slice(0, 4)).map((b) => once(img, b)))).map((r) => (r.text.length > 2 ? r.score : 0)).sort((x, y) => y - x).slice(0, 2);
  return got.length ? got.reduce((x, y) => x + y) / got.length : 0;
}

// The reader may stop in the middle of a name or an address. Look at the picture itself: while there is still writing (or an
// underline) next to the box, make the box longer, until an empty gap.
function stretch(img, o, dir, kind, own, read) {
  const { data, width: W, height: H } = img, c = Math.cos(o.t), s = Math.sin(o.t), step = Math.max(1, o.h / 24), N = 16;
  const col = (d) => {   // how much light and dark there is in one thin column, at distance d from the middle of the box
    let sum = 0, sq = 0;
    for (let i = 0; i < N; i++) {
      let v = 0; const y = ((i + 0.5) / N - 0.5) * o.h * 0.72;
      for (let k = 0; k < 9; k++) { const u = d + ((k % 3) - 1) * step * 0.8, y2 = y + (((k / 3) | 0) - 1) * step * 0.8, px = (o.cx + u * c - y2 * s) | 0, py = (o.cy + u * s + y2 * c) | 0; if (px < 0 || py < 0 || px >= W || py >= H) return -1; const p = (py * W + px) * 4; v += data[p] * 0.3 + data[p + 1] * 0.6 + data[p + 2] * 0.1; }
      v /= 9; sum += v;   // small patches: the fine stripes of a photographed screen even out
      sq += v * v;
    }
    return Math.sqrt(Math.max(0, sq / N - (sum / N) ** 2));
  };
  const inside = []; for (let d = -o.w / 2 + o.h * 0.4; d < o.w / 2 - o.h * 0.4; d += step) inside.push(col(d));
  if (inside.length < 8) return; inside.sort((a, b) => a - b);
  const low = inside[Math.floor(inside.length * 0.08)], line = Math.max(6, low + (inside[Math.floor(inside.length * 0.6)] - low) * 0.4, low * 1.25), gap = o.h * (kind === 'line' ? 1.1 : kind === 'url' || kind === 'ip' ? 0.42 : 0.3), from = o.w / 2 - o.h * 0.25;
  // where the next line that was read by itself begins: not further than that
  let stop = Infinity;
  for (const { b: q, r } of read) {
    if (q === own || !r.text) continue;
    const dx = q.cx - o.cx, dy = q.cy - o.cy, near = dir * (dx * c + dy * s) - q.w / 2 + q.h * 0.25;
    if (near > o.w / 2 - o.h * 0.6 && Math.abs(-dx * s + dy * c) < (o.h + q.h) * 0.3) stop = Math.min(stop, near);
  }
  let end = from, d = from, ink = 0, n = 0;
  for (; d - end < gap && d < stop; d += step) { const v = col(dir * d); if (v < 0) { end = d; break; } n++; if (v > line) { end = d; ink++; } }
  o.ink = ink / Math.max(1, n - gap / step);
  const add = Math.min(end + o.h * 0.15, stop) - o.w / 2; if (add <= 0) return;
  o.w += add; o.cx += dir * add / 2 * c; o.cy += dir * add / 2 * s;
}

async function scan(img, extra, say, cut, early) {
  kept.clear(); const t0 = performance.now();
  let q = 0, pic = img, boxes = await findLines(img); const flat = boxes.flatMap((b) => b.parts || [b]);
  const long = boxes.filter((b) => Math.max(b.w, b.h) > 2 * Math.min(b.w, b.h)), tall = long.filter((b) => b.h > b.w).length > long.length / 2;
  const tell = () => { if (early) early({ turn: q, lines: boxes.map((b) => ({ cx: b.cx, cy: b.cy, w: b.w, h: b.h, t: b.t })) }); }, tDet = performance.now() - t0;
  if (!tall) tell();   // the page shows the picture now, every line covered
  let best = tall ? 0 : await quality(img, boxes);
  if (boxes.length && best < 0.85) for (const k of tall ? [1, 3] : [2]) {   // the phone was held sideways or upside down
    const im = turn(img, k), bs = join(flat.map((b) => turnBox(b, k, img.width, img.height))), s = await quality(im, bs);
    if (s > best + 0.05) { best = s; q = k; pic = im; boxes = bs; }
  }
  if (q % 2) { kept.clear(); boxes = await findLines(pic); }   // text is found better when it is upright: look again
  const t1 = performance.now(); if (cut < 0) for (const b of boxes) { b.cx += b.w * -cut / 2 * Math.cos(b.t); b.cy += b.w * -cut / 2 * Math.sin(b.t); b.w *= 1 + cut; b.parts = undefined; kept.clear(); }
  else if (cut) for (const b of boxes) { b.cx -= b.w * (1 - cut) / 2 * Math.cos(b.t); b.cy -= b.w * (1 - cut) / 2 * Math.sin(b.t); b.w *= cut; b.parts = undefined; kept.clear(); }   // for the tests: the reader stops too early
  if (cut) for (const b of boxes) kept.delete(b);
  const lines = [], covers = [], todo = boxes.flatMap((b) => [b, ...(b.parts || []).filter((p) => p.w > 2 * p.h).map((p) => ({ ...p, part: true }))]); let small = 0;
  const put = (b, f0, f1, kind, sure) => { const mid = ((f0 + f1) / 2 - 0.5) * b.w; const o = { cx: b.cx + mid * Math.cos(b.t), cy: b.cy + mid * Math.sin(b.t), w: (f1 - f0) * b.w, h: b.h, t: b.t, kind, sure }; covers.push(o); return o; };
  if (tall || q) tell();
  const read = [], open = [], later = [], got = new Map(); let whole = null, ready = 0;
  await Promise.all(boxes.map(async (b) => {
    const r = await once(pic, b), i = todo.indexOf(b); got.set(b, r); say(++ready, boxes.length, r.score >= 0.8 && !findSecrets(r.text, extra).length && !/\d{3}|[.:\/\\@]\w/.test(r.text) ? boxes.indexOf(b) : -1);
    if (r.score > 0.9 && !/[\d.,:;\/\\@_|-]/.test(r.text) && !(extra && extra.length)) return;   // only ordinary words, read well: no need to read its pieces again
    const parts = []; for (let k = i + 1; k < todo.length && todo[k].part; k++) parts.push(todo[k]);
    await Promise.all(parts.map(async (p) => got.set(p, await once(pic, p))));
  }));
  for (let i = 0; i < todo.length; i++) {
    const b = todo[i], r = got.get(b); if (!r) continue; if (!b.part) whole = b;
    const line = { cx: b.cx, cy: b.cy, w: b.w, h: b.h, t: b.t };
    if (!b.part) { lines.push(line); if (b.h < 16) small++; }   // a joined line is read whole and also piece by piece: what either finds is covered
    const n = r.text.length;
    if (!n || r.score < 0.6) { if (b.w > 2 * b.h && !b.part) covers.push({ ...line, kind: 'unread', sure: false }); if (!b.part) read.push({ b, r: { text: '', at: [] } }); continue; }   // could not read it: cover it all
    line.text = r.text; line.score = r.score; if (!b.part) read.push({ b, r });
    const cw = n > 1 ? (r.at[n - 1] - r.at[0]) / (n - 1) : 1, more = b.part ? 0 : 0.3 * b.h / b.w;
    for (const m of findSecrets(r.text, extra)) {
      // half way to the neighbour letter on each side, a little more for safety; past the end of the line for the last letters
      // an address that does not start with 10 / 172 / 192 may have lost its first digit: cover more before it
      const cut = m.kind === 'ip' && !/^(10|172|192)\D/.test(r.text.slice(m.a));
      const f0 = m.a <= 1 ? -more : Math.min((r.at[m.a - 1] + r.at[m.a]) / 2, r.at[m.a] - cw * (cut ? 2.6 : 1.2));
      const f1 = m.b === n ? 1 + more : Math.max((r.at[m.b - 1] + r.at[m.b]) / 2, r.at[m.b - 1] + cw * 1.2);
      // a space that is not really there, or the rest of an address after a misread space: go on to the next word
      let e = m.b, f2 = f1;
      while (e < n) {
        const rest = /^(\s+)(\S+)/.exec(r.text.slice(e)); if (!rest) break;
        const gap = r.at[e + rest[1].length] - r.at[e - 1], more2 = m.kind !== 'server' && m.kind !== 'own' && /^[\w-]*[.\/:][\w\/-]/.test(rest[2]);
        if (m.kind === 'server' || m.kind === 'own' || gap > cw * (more2 ? 2.4 : 0.95)) break;
        e += rest[0].length; f2 = e >= n ? 1 + more : Math.max((r.at[e - 1] + r.at[e]) / 2, r.at[e - 1] + cw * 1.2);
      }
      if (m.kind === 'url' && r.text[e - 1] === '.') f2 += 3 * cw;   // "grafana.mocktrack." - the ending was not read
      const o = put(b, f0, f2, m.kind, m.sure);
      // a piece of a line that was read whole does not need it: its neighbour pieces are ordinary words
      if (b.part && got.get(whole).score >= 0.6) continue;
      if (e >= n - 1) later.push([o, 1, m.kind, whole]); if (m.a <= 1) later.push([o, -1, m.kind, whole]);
      if (!b.part && m.a === 0) open.push({ b, dir: -1 }); if (!b.part && e >= n) open.push({ b, dir: 1 });
    }
  }
  for (const [o, dir, kind, b] of later) stretch(pic, o, dir, kind, b, read);
  // the reader stopped inside the last word of a line (writing goes on after it, and no other line was read there): cover that word
  for (const { b, r } of read) {
    const n = r.text.length; if (n < 2 || open.some((o) => o.b === b && o.dir > 0)) continue;
    const a = r.text.search(/\S+\s*$/); if (!/[a-z]*\d.*\d|[.:\/\\@]/i.test(r.text.slice(a)) || n - a < 3) continue;   // ordinary words stay
    const o = { cx: 0, cy: 0, w: Math.max(b.h, (1 - Math.max(0, r.at[a] - (r.at[1] - r.at[0]))) * b.w), h: b.h, t: b.t, kind: 'unread', sure: false }, c = Math.cos(b.t), s = Math.sin(b.t), w0 = o.w;
    o.cx = b.cx + (b.w - o.w) / 2 * c; o.cy = b.cy + (b.w - o.w) / 2 * s; stretch(pic, o, 1, 'server', b, read);
    if (o.w - w0 < 0.7 * b.h || o.ink < 0.45) continue;   // (a table border is not writing)
    const ex = b.cx + (b.w / 2 + 0.4 * b.h) * c, ey = b.cy + (b.w / 2 + 0.4 * b.h) * s;
    if (!read.some(({ b: q }) => q !== b && Math.abs((ex - q.cx) * Math.cos(q.t) + (ey - q.cy) * Math.sin(q.t)) < q.w / 2 && Math.abs(-(ex - q.cx) * Math.sin(q.t) + (ey - q.cy) * Math.cos(q.t)) < q.h / 2)) covers.push(o);
  }
  // writing right before or after a line that no reader saw at all: cover it
  for (const { b, r } of read) for (const dir of [-1, 1]) {
    if (!r.text || b.w < 2 * b.h || open.some((o) => o.b === b && o.dir === dir)) continue;
    const o = { cx: b.cx, cy: b.cy, w: b.w, h: b.h, t: b.t, kind: 'unread', sure: false }, c = Math.cos(b.t), s = Math.sin(b.t);
    stretch(pic, o, dir, 'line', b, read); const more = o.w - b.w; if (more < 1.2 * b.h || o.ink < 0.45) continue;
    const d = dir * (b.w / 2 + more / 2 - 0.15 * b.h); covers.push({ ...o, cx: b.cx + d * c, cy: b.cy + d * s, w: more + 0.3 * b.h });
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
  return { find: tDet, way: t1 - t0 - tDet, read: performance.now() - t1, cores: team.length, turn: q, lines, covers, small: boxes.length > 0 && small > boxes.length / 3 };
}

onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.init) { await init(m.init, m.first); postMessage({ ready: true, files }); return; }
    kept.clear();
    const r = await scan({ data: new Uint8ClampedArray(m.buf), width: m.width, height: m.height }, m.extra, (i, n, safe) => postMessage({ id: m.id, prog: i / n, safe }), m.cut, (first) => postMessage({ id: m.id, first }));
    if (!m.debug) for (const l of r.lines) delete l.text;   // the page needs only the places, not the words
    postMessage({ id: m.id, result: r });
  } catch (x) { postMessage({ id: m.id, error: String(x && x.message || x) }); }
};
