const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { clean, diffWords, intent } = require('../cleanup.js');

test('self-correction: the corrected count wins, other counts survive', () => {
  const r = clean('Block B third floor pe 15 mason nahi nahi 12 mason aur 8 helper aaye hain');
  assert.strictEqual(r.clean, 'Block B third floor pe 12 mason aur 8 helper aaye hain');
  assert.ok(r.changes.some((c) => c.type === 'self-correction'));
});

test('self-correction works with "I mean" and sorry', () => {
  assert.strictEqual(clean('15 mason, I mean 12 mason aaye hain').clean, '12 mason aaye hain');
  assert.strictEqual(clean('8 helper sorry 9 helper aaye hain').clean, '9 helper aaye hain');
});

test('self-correction for a named worker status', () => {
  const r = clean('Shekhar absent hai, nahi nahi Shekhar present hai aur electrical pending hai');
  assert.ok(/Shekhar present hai/.test(r.clean));
  assert.ok(!/absent/.test(r.clean));
});

test('unresolved markers are left alone, never guessed', () => {
  const t = 'Block B pe kaam chal raha hai, actually baad mein dekhte hain';
  assert.strictEqual(clean(t).clean, t);
});

test('fillers and stutters are removed, numbers are never de-duplicated', () => {
  const r = clean('umm Block B pe basically 15 15 mason aur aur 8 helper aaye hain');
  assert.strictEqual(r.clean, 'Block B pe 15 15 mason aur 8 helper aaye hain');
});

test('noise markers and hesitations pass through untouched', () => {
  const t = 'Block B third floor pe 15 mason aur 8 helper aaye hain... [machinery noise] ... Shekhar chhutti pe hai.';
  assert.strictEqual(clean(t).clean, t);
  assert.deepStrictEqual(clean(t).changes, []);
});

test('every built-in demo preset passes through cleanup unchanged', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  const transcripts = [...src.matchAll(/transcript: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(transcripts.length >= 5);
  transcripts.forEach((t) => assert.strictEqual(clean(t).clean, t, t));
});

test('diffWords marks removed and added words', () => {
  const ops = diffWords('15 mason nahi nahi 12 mason', '12 mason');
  assert.ok(ops.some((o) => o.t === 'del' && o.w === '15'));
  assert.deepStrictEqual(ops.filter((o) => o.t === 'same').map((o) => o.w), ['12', 'mason']);
});

test('voice intents: confirm, cancel, and corrections are not swallowed', () => {
  assert.strictEqual(intent('sahi hai'), 'confirm');
  assert.strictEqual(intent('Save kar do.'), 'confirm');
  assert.strictEqual(intent('हाँ सही है'), 'confirm');
  assert.strictEqual(intent('galat'), 'cancel');
  assert.strictEqual(intent('nahi'), 'cancel');
  assert.strictEqual(intent('12 mason'), null);
  assert.strictEqual(intent('Shekhar present hai'), null);
  assert.strictEqual(intent(''), null);
});
