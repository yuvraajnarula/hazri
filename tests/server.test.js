const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

let mock; let mockPort; let app; let base;
const calls = [];

test.before(async () => {
  mock = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      calls.push({ url: req.url, auth: req.headers.authorization, ct: req.headers['content-type'], body: Buffer.concat(chunks) });
      res.setHeader('Content-Type', 'application/json');
      if (req.url.endsWith('/audio/transcriptions')) {
        const silent = Buffer.concat(chunks).toString('latin1').includes('SILENT');
        return res.end(JSON.stringify({ text: silent ? 'Thank you.' : 'umm 15 mason nahi nahi 12 mason aaye hain', language: 'hi', duration: 3.2, segments: [{ no_speech_prob: silent ? 0.95 : 0.01 }] }));
      }
      const msg = JSON.parse(Buffer.concat(chunks).toString()).messages[1].content;
      if (msg.includes('DRIFT')) return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ clean: 'x'.repeat(5000) }) } }] }));
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ clean: '12 mason aaye hain', changes: ['removed filler', 'applied correction'] }) } }] }));
    });
  });
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  mockPort = mock.address().port;
  process.env.GROQ_BASE_URL = 'http://127.0.0.1:' + mockPort;
  process.env.HAZRI_RATE_LIMIT = '1000';
  app = require('../server.js').createServer();
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + app.address().port;
});

test.after(() => { app.close(); mock.close(); });

test('starts and serves the app with no key; status says groq is off', async () => {
  delete process.env.GROQ_API_KEY;
  const page = await fetch(base + '/');
  assert.strictEqual(page.status, 200);
  assert.match(await page.text(), /Hazri/);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  const status = await (await fetch(base + '/api/status')).json();
  assert.strictEqual(status.groq, false);
});

test('API answers 503 key_not_set without a key', async () => {
  const r = await fetch(base + '/api/transcribe', { method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: Buffer.alloc(4000) });
  assert.strictEqual(r.status, 503);
  assert.strictEqual((await r.json()).error, 'key_not_set');
});

test('transcribe forwards audio with the server-side key and returns text', async () => {
  process.env.GROQ_API_KEY = 'test-key';
  const r = await fetch(base + '/api/transcribe?lang=hi&prompt=Shekhar', { method: 'POST', headers: { 'Content-Type': 'audio/webm;codecs=opus' }, body: Buffer.alloc(4000, 1) });
  assert.strictEqual(r.status, 200);
  const j = await r.json();
  assert.match(j.text, /15 mason/);
  const call = calls.find((c) => c.url.endsWith('/audio/transcriptions'));
  assert.strictEqual(call.auth, 'Bearer test-key');
  assert.match(call.ct, /multipart\/form-data/);
  assert.ok(call.body.includes('whisper-large-v3-turbo'));
  assert.ok(call.body.includes('Shekhar'));
});

test('status never leaks the key', async () => {
  const text = await (await fetch(base + '/api/status')).text();
  assert.ok(!text.includes('test-key'));
  assert.strictEqual(JSON.parse(text).groq, true);
});

test('silence hallucinations are dropped; tiny audio is rejected', async () => {
  const silent = Buffer.concat([Buffer.from('SILENT'), Buffer.alloc(4000)]);
  const r = await fetch(base + '/api/transcribe', { method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: silent });
  assert.strictEqual((await r.json()).text, '');
  const tiny = await fetch(base + '/api/transcribe', { method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: Buffer.alloc(10) });
  assert.strictEqual(tiny.status, 400);
});

test('refine returns cleaned text and notes; drifting model output is rejected', async () => {
  const ok = await fetch(base + '/api/refine', { method: 'POST', body: JSON.stringify({ transcript: 'umm 15 mason nahi nahi 12 mason aaye hain', names: ['Shekhar'] }) });
  const j = await ok.json();
  assert.strictEqual(j.clean, '12 mason aaye hain');
  assert.strictEqual(j.changes.length, 2);
  const bad = await fetch(base + '/api/refine', { method: 'POST', body: JSON.stringify({ transcript: 'DRIFT' }) });
  assert.strictEqual(bad.status, 502);
});

test('server source and traversal paths are never served', async () => {
  for (const p of ['/server.js', '/package.json', '/.env', '/tests/server.test.js', '/..%2fserver.js', '/assets/../server.js']) {
    const r = await fetch(base + p);
    assert.strictEqual(r.status, 404, p);
  }
  assert.strictEqual((await fetch(base + '/assets/icon-192.png')).status, 200);
});
