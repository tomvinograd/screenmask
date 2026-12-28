const test = require('node:test'), assert = require('node:assert');
require('../docs/detect.js');
const got = (t, x) => globalThis.findSecrets(t, x).map((s) => t.slice(s.a, s.b));
const HIT = [
  ['ssh to mkx2573mocktest now', 'mkx2573mocktest'], ['tlk7493mock', 'tlk7493mock'], ['(dqa6383test)', 'dqa6383test'], ['TLK7493', 'TLK7493'],
  ['mkx2573mocktest', 'mkx2573mocktest'], ['t1k7493mock', 't1k7493mock'], ['tlk74g3mock up', 'tlk74g3mock'], ['mkxZ573mocktest', 'mkxZ573mocktest'],
  ['\\\\zeus\\share', 'zeus'], ['root@zeus:~#', 'zeus'], ['ip 10.0.12.7 ok', '10.0.12.7'], ['10.0.12.7:8443', '10.0.12.7:8443'], ['10.1.0.0/16', '10.1.0.0/16'],
  ['192.168.l.20', '192.168.l.20'], ['10,0.12.7', '10,0.12.7'], ['192.16810.25', '192.16810.25'], ['fe80::1ff:fe23:4567:890a', 'fe80::1ff:fe23:4567:890a'],
  ['2001:db8:0:0:8:800:200c:417a', '2001:db8:0:0:8:800:200c:417a'], ['::1', '::1'], ['open https://portal.mock.com/a?b=1 now', 'https://portal.mock.com/a?b=1'],
  ['portal.mock.com', 'portal.mock.com'], ['db.mock.local:1433', 'db.mock.local:1433'], ['http://zeus/admin', 'http://zeus/admin'], ['www.mock.co.il', 'www.mock.co.il'],
  ['web.prd.mockbank', 'web.prd.mockbank'], ['mkx2573mocktest.mock.corp', 'mkx2573mocktest.mock.corp'],
];
for (const [t, w] of HIT) test('covers ' + t, () => assert.deepEqual(got(t), [w]));
for (const t of ['Total 1024 files', '28.12.2026', '12:30:45', 'report.txt', 'CPU 95.5%', 'Hello world', 'version 1.2.3', '1,234,567', 'archive.tar.gz', 'Status: Running', '2026-12-28 10:15:02', 'std::string'])
  test('leaves ' + t, () => assert.deepEqual(got(t), []));
test('own names, also misread', () => { assert.deepEqual(got('on zeus01 and 0rion', ['zeus', 'orion']), ['zeus01', '0rion']); });
for (const [t, w] of [['ongba4711prod', 'ongba4711prod'], ['r4336test Ready', 'r4336test'], ['c17812test', 'c17812test'], ['see grafana.mocktrack. details', 'grafana.mocktrack.'], ['mocktrack.iofor details', 'mocktrack.iofor']])
  test('cut or glued: ' + t, () => assert.deepEqual(got(t), [w]));
test('the version shown = the version saved offline', () => {
  const rd = (f) => require('fs').readFileSync(require('path').join(__dirname, '../docs', f), 'utf8');
  assert.equal(rd('app.js').match(/const VERSION = (\d+)/)[1], rd('sw.js').match(/screenmask-app-(\d+)/)[1]);
});
test('one lost digit', () => assert.deepEqual(got('memory on pbf666prod ok'), ['pbf666prod']));
test('a dash for a dot', () => assert.deepEqual(got('at 192.47-12.242 ok'), ['192.47-12.242']));
test('a word stuck to an address', () => assert.deepEqual(got('placehttps://dsfa.mock.com'), ['https://dsfa.mock.com']));
test('a date is not an address', () => assert.deepEqual(got('2026-12-28 10:15:02.123'), []));
test('a digit stuck to an address', () => assert.deepEqual(got('1https://portal.mock.com/login'), ['https://portal.mock.com/login']));
for (const w of ['dlf432@bob', 'd|f43Z0b0b', 'dlf4e20bob', 'dl1432Øbob']) test('a garbled name: ' + w, () => assert.deepEqual(got('1 ' + w + ' is the right place'), [w]));
for (const t of ['Windows Terminal', 'dfgdfsfgsdfgsdfgsd hi bye wow', 'icmp_seq=12 ttl=64', '2026-12-28T10:15', 'localized12 text', '12345678']) test('ordinary: ' + t, () => assert.deepEqual(got(t), []));
