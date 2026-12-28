// Which parts of a line of text must be covered. Every rule leans to covering too much: a wrong box is one tap
// to remove, a missed server name is a leak. Returns [{a, b, kind, sure}] with character positions a..b (b not included).
(function (root) {
  // what the text reader mixes up, letter <-> digit
  const D = '[0-9oOlI|sSbBgGzZqQ]', L = '[a-zA-Z015826|]';
  const HEX = '[0-9a-fA-FoOlI]';
  const TLD = 'com|net|org|io|il|co|gov|edu|mil|int|info|biz|dev|app|cloud|ai|me|tv|us|uk|eu|de|fr|nl|ru|cn|in|jp|ca|au|ch|it|es|se|no|fi|pl|br|online|site|tech|xyz|local|localdomain|lan|corp|internal|intranet|intra|home|priv|private|domain|ad|test|example|prod|dmz';
  const FILE = /\.(txt|log|csv|json|xml|ya?ml|ini|conf|cfg|py|js|ts|jsx|tsx|java|cs|cpp|c|h|sh|bat|ps1|exe|dll|so|zip|gz|tar|rar|7z|pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|svg|webp|mp4|html?|css|md|sql|db|bak|tmp|lnk|msi|iso|rpm|deb|jar|war|service|lock|toml)$/i;
  const count = (s, re) => (s.match(re) || []).length;

  const RULES = [
    // server names: 3 letters + 4 digits + anything (mkx2573mocktest)
    { kind: 'server', re: new RegExp(`(?<![a-zA-Z0-9])${L}{3}${D}{4}[a-zA-Z0-9_-]*`, 'g'),
      ok: (m) => count(m.slice(0, 3), /[a-zA-Z]/g) >= 2 && count(m.slice(3, 7), /\d/g) >= 2,
      sure: (m) => /^[a-z]{3}\d{4}/i.test(m) },
    // the same with letters stuck in front (the reader drops spaces: "ongba4711prod"), or cut at the edge of the picture ("r4336test")
    { kind: 'server', re: new RegExp(`[a-zA-Z]{3,}${D}{4}[a-zA-Z0-9_-]*`, 'g'), sure: () => false, ok: (m) => /[a-zA-Z]{2}[a-zA-Z0-9]\d{2,}/.test(m) && count(m, /\d/g) >= 3 },
    { kind: 'server', re: /(?<![a-zA-Z0-9.:-])[a-zA-Z]{0,2}\d{2,6}[a-zA-Z]{3,}[a-zA-Z0-9_-]*/g, sure: () => false },
    // a name with wrong characters in it ("dlf432@bob", "d|f43Z0b0b"): starts like letters, digits soon after
    { kind: 'server', re: /(?<![^\s"'(\[<>=,;@\/\\])[^\s"'(\[<>=,;:\/\\.]{7,}/g, sure: () => false,
      ok: (m) => /^[a-zA-Z|!018$]{2,4}[^\s]/.test(m) && count(m.slice(0, 4), /[a-zA-Z]/g) >= 2 && count(m.slice(2, 8), /\d/g) >= 2 },
    // one digit was lost ("pbf666prod")
    { kind: 'server', re: /(?<![a-zA-Z0-9.-])[a-zA-Z]{3}\d{3}[a-zA-Z]{2,}[a-zA-Z0-9_-]*/g, sure: () => false },
    // \\server\share and user@server:
    { kind: 'server', re: /(?<=\\\\)[\w.-]+/g },
    { kind: 'server', re: /(?<=[\w.-]@)[\w.-]+/g },
    // web addresses with a beginning
    { kind: 'url', re: /\b[a-z][a-z0-9+.-]{1,11}\s?[:;]\s?[\/\\|]{1,2}\s?\S+/gi },
    { kind: 'url', re: /\b(?:https?|http5|nttps?|ftps?)[:;.\/]*[\w-]\S*/gi, sure: () => false },
    { kind: 'url', re: /(?:https?|ftps?)\s?[:;]\s?[\/\\|]{1,2}\s?\S+/gi },   // also right after a digit or a letter
    { kind: 'url', re: /\bwww[.,\d]\S+/gi },
    // names with dots: portal.company.com, db.prod.local:8080/x
    { kind: 'url', re: new RegExp(`[a-z0-9_-]+(?:\\.[a-z0-9_-]+)*\\.(?:${TLD})(?![a-z0-9_-])\\.?(?::\\d+)?(?:[/?#]\\S*)?`, 'gi') },
    { kind: 'url', re: /[a-z0-9_-]{3,}\.(?:com|net|org|io|local|corp|internal|co)[a-z]*/gi, sure: () => false, ok: (m) => !FILE.test(m) && !/\.(config|command|comment|common|compute|component|count|content|connect|core|color|column)s?$/i.test(m) },
    { kind: 'url', re: /[a-z0-9_-]{2,}\.[a-z0-9_-]{3,}\.(?=\s|$)/gi, sure: () => false, ok: (m) => /[a-z]{3}/i.test(m) },   // its ending was not read
    { kind: 'url', re: /[a-z0-9_-]+(?:\.[a-z0-9_-]+){2,}(?::\d+)?(?:[/?#]\S*)?/gi,
      ok: (m) => /[a-z]{2}/i.test(m) && !FILE.test(m), sure: () => false },
    // IPv4, also with misread digits, commas for dots, a port or /24
    { kind: 'ip', re: new RegExp(`(?<![a-zA-Z0-9])${D}{1,3}(?:\\s?[.,-]\\s?${D}{1,3}){3}(?:\\s?[:/]\\s?\\d{1,5})?`, 'g'),
      ok: (m) => count(m, /\d/g) >= 3 && m.includes('.'), sure: (m) => /^\d+(\.\d+){3}/.test(m) },
    // IPv4 with a lost dot, or cut at the edge
    { kind: 'ip', re: /(?<![\w.])\d[\d.]*\.[\d.]*\d(?![\w])/g, sure: () => false,
      ok: (m) => count(m, /\./g) >= 2 && count(m, /\d/g) >= 7 && !/^\d{1,2}\.\d{1,2}\.(19|20)\d\d$/.test(m) },
    { kind: 'ip', re: /(?<![\w.])(?:192\.168|172\.(?:1[6-9]|2\d|3[01])|10\.\d{1,3}\.)[\d.]*/g, sure: () => false },
    // IPv6 (and hardware addresses)
    { kind: 'ip', re: new RegExp(`(?<![\\w:])(?:${HEX}{0,4}:){2,7}${HEX}{0,4}(?:%\\w+)?(?:/\\d{1,3})?(?![\\w:])`, 'g'),
      ok: (m) => /[0-9a-f]/i.test(m) && (m.includes('::') || count(m, /:/g) >= 4) },
    { kind: 'ip', re: /(?<![\w-])[0-9a-f]{2}(?:-[0-9a-f]{2}){5}(?![\w-])/gi },
  ];

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // the user's own names: also found with misread letters, and as the start of a longer name
  const LOOK = { o: '[o0]', 0: '[o0]', l: '[l1i|]', 1: '[l1i|]', i: '[l1i|]', s: '[s5]', 5: '[s5]', b: '[b8]', 8: '[b8]', g: '[g69q]', z: '[z2]', 2: '[z2]' };
  const own = (w) => new RegExp([...w.trim().toLowerCase()].map((c) => LOOK[c] || (c === ' ' ? '\\s*' : esc(c))).join('') + '[\\w-]*', 'gi');

  root.findSecrets = function (text, extra) {
    const out = [];
    const add = (a, b, kind, sure) => { while (b > a && /[\s,;)\]}>"']/.test(text[b - 1])) b--; if (b > a) out.push({ a, b, kind, sure }); };
    for (const r of RULES) for (let m, i = 0; (r.re.lastIndex = i, m = r.re.exec(text)); ) {
      if (!m[0] || (r.ok && !r.ok(m[0]))) { i = m.index + 1; continue; }   // not it: look again from the next letter
      i = m.index + m[0].length;
      const glued = r.kind === 'url' ? Math.max(0, m[0].search(/(?:https?|ftps?|wss?|ldaps?|ssh|rdp)\s?[:;]/i)) : 0;   // "placehttps://": the word before it stays
      add(m.index + glued, m.index + m[0].length, r.kind, r.sure ? r.sure(m[0]) : true);
    }
    for (const w of extra || []) if (w.trim().length > 1) for (const m of text.matchAll(own(w))) add(m.index, m.index + m[0].length, 'own', true);
    out.sort((x, y) => x.a - y.a);
    const res = [];
    for (const s of out) {
      const p = res[res.length - 1];
      if (p && s.a <= p.b) { p.b = Math.max(p.b, s.b); p.sure = p.sure || s.sure; } else res.push({ ...s });
    }
    return res;
  };
})(typeof self !== 'undefined' ? self : globalThis);
