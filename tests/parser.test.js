const test = require('node:test');
const assert = require('node:assert/strict');
const parser = require('../parser.js');

const context = { site: 'Aria Heights', block: 'B', floor: '3' };

const samples = {
  clean: 'Block B, third floor pe 15 mason aur 8 helper aaye hain, Shekhar chhutti pe hai, aur electrical wale ka aana abhi baaki hai. East side pe wiring aur scaffolding check iske baad hoga.',
  noisy: 'Block B, third floor pe 15 mason aur 8 helper aaye hain... [machinery noise] ... Shekhar chhutti pe hai... electrical wale ka aana baaki hai. East side wiring aur scaffolding check baad mein.',
  ambiguous: 'Block B, third floor pe 15 mason aur 8 helper aaye hain, Shekhar... chhutti pe hai, electrical pending hai. East side wiring aur scaffolding check baad mein.',
  mixed: 'Block B third floor mein pandrah mason, aath helper present hain. Shekhar aaj chhutti pe hai. Electrical team abhi pending. East side ka wiring kaam scaffold check ke baad hoga.',
  hindi: 'ब्लॉक बी, तीसरी मंज़िल पर पंद्रह मिस्त्री और आठ हेल्पर आए हैं, शेखर छुट्टी पर है, और इलेक्ट्रिकल वालों का आना अभी बाकी है। पूर्वी तरफ वायरिंग और स्कैफोल्डिंग चेक इसके बाद होगा।'
};

test('clean Hinglish update becomes structured attendance and safety', () => {
  const draft = parser.parseTranscript(samples.clean, { context });
  assert.equal(draft.fields.location, 'Block B · Floor 3');
  assert.equal(draft.fields.crew, '15 masons · 8 helpers');
  assert.equal(draft.fields.people, 'Shekhar — absent');
  assert.equal(draft.fields.pending, 'Electrical crew');
  assert.match(draft.fields.work, /East side wiring/);
  assert.match(draft.fields.safety, /Scaffolding tie-off/);
  assert.match(draft.fields.safety, /Temporary wiring/);
  assert.equal(draft.confidence, 'high');
  assert.equal(draft.uncertain.length, 0);
  assert.match(draft.readback, /Sahi hai\?/);
});

test('noisy audio flags the work note without wiping parsed fields', () => {
  const draft = parser.parseTranscript(samples.noisy, { context });
  assert.equal(draft.fields.crew, '15 masons · 8 helpers');
  assert.equal(draft.fields.people, 'Shekhar — absent');
  assert.ok(draft.uncertain.some((item) => item.field === 'work'));
  assert.notEqual(draft.confidence, 'high');
});

test('ambiguous name is preserved but marked for review', () => {
  const draft = parser.parseTranscript(samples.ambiguous, { context });
  assert.equal(draft.people.length, 1);
  assert.equal(draft.people[0].name, 'Shekhar');
  assert.equal(draft.people[0].status, 'absent');
  assert.equal(draft.people[0].uncertain, true);
  assert.ok(draft.uncertain.some((item) => item.field === 'people'));
  assert.equal(draft.fields.crew, '15 masons · 8 helpers');
});

test('mixed-language number words and present status are parsed', () => {
  const draft = parser.parseTranscript(samples.mixed, { context });
  assert.equal(draft.crew[0].count, 15);
  assert.equal(draft.crew[1].count, 8);
  assert.equal(draft.people[0].name, 'Shekhar');
  assert.equal(draft.people[0].status, 'absent');
  assert.equal(draft.pending[0].label, 'Electrical crew');
});

test('Devanagari update is parsed and read back in Hindi', () => {
  const draft = parser.parseTranscript(samples.hindi, { context });
  assert.equal(draft.language, 'hi');
  assert.equal(draft.crew[0].count, 15);
  assert.equal(draft.crew[1].count, 8);
  assert.equal(draft.people[0].name, 'शेखर');
  assert.equal(draft.people[0].status, 'absent');
  assert.equal(draft.pending[0].role, 'electrician');
  assert.match(draft.readback, /ब्लॉक बी/);
  assert.match(draft.readback, /सही है/);
});

test('floor and block words resolve to a structured location', () => {
  const draft = parser.parseTranscript('C block, ground floor pe 4 plumber aaye hain', {
    context: { site: 'Metro Depot', block: 'A', floor: '2' }
  });
  assert.equal(draft.location.block, 'C');
  assert.equal(draft.location.floor, '0');
  assert.equal(draft.fields.location, 'Block C · Ground');
  assert.equal(draft.crew[0].role, 'plumber');
  assert.equal(draft.crew[0].count, 4);
});

test('unknown trade can still be counted in the editable crew field', () => {
  const fields = {
    location: 'Block B · Floor 3',
    crew: '10 stone cutters',
    people: '',
    pending: '',
    work: '',
    safety: ''
  };
  const draft = parser.parseFields(fields, context);
  assert.equal(draft.crew.length, 1);
  assert.equal(draft.crew[0].count, 10);
  assert.match(draft.crew[0].label, /Stone cutter/i);
});

test('material quantities are not confused with mason counts', () => {
  const draft = parser.parseTranscript('Block B floor 3 pe 15 mason aaye, 50 bag cement aaya', { context });
  assert.equal(draft.crew[0].count, 15);
  assert.match(draft.work, /Cement 50 bag/);
  assert.doesNotMatch(draft.work, /15 m/);
});

test('correction updates only the requested field and clears its warning', () => {
  const base = parser.parseTranscript(samples.ambiguous, { context });
  assert.ok(base.uncertain.some((item) => item.field === 'people'));
  const result = parser.mergeCorrection(base, 'Shekhar present', context);
  assert.equal(result.changed, true);
  assert.deepEqual(result.appliedFields, ['people']);
  assert.equal(result.draft.fields.people, 'Shekhar — present');
  assert.equal(result.draft.fields.crew, base.fields.crew);
  assert.equal(result.draft.fields.pending, base.fields.pending);
  assert.equal(result.draft.fields.safety, base.fields.safety);
  assert.equal(result.draft.uncertain.some((item) => item.field === 'people'), false);
});

test('correction can resolve a pending crew without touching other fields', () => {
  const base = parser.parseTranscript(samples.clean, { context });
  const result = parser.mergeCorrection(base, 'electrical 6 aaye', context);
  assert.equal(result.changed, true);
  assert.equal(result.draft.fields.pending, '');
  assert.equal(result.draft.fields.crew, '6 electrical');
  assert.match(result.draft.fields.work, /East side wiring/);
});

test('free-text correction does not invent pending or safety fields', () => {
  const base = parser.parseTranscript(samples.clean, { context });
  const result = parser.mergeCorrection(base, 'Shekhar present', context);
  assert.equal(result.draft.fields.pending, 'Electrical crew');
  assert.match(result.draft.fields.safety, /Scaffolding tie-off/);
});

test('edited fields round-trip through the structured parser', () => {
  const fields = {
    location: 'Block B · Floor 3',
    crew: '15 masons · 8 helpers',
    people: 'Shekhar — absent; Ramesh — present',
    pending: 'Electrical crew (2)',
    work: 'East side wiring after scaffold check',
    safety: 'Scaffolding tie-off · Temporary wiring'
  };
  const draft = parser.parseFields(fields, context, '');
  assert.equal(draft.crew.length, 2);
  assert.equal(draft.people.length, 2);
  assert.equal(draft.people[1].status, 'present');
  assert.equal(draft.pending[0].role, 'electrician');
  assert.equal(draft.pending[0].count, 2);
  assert.equal(draft.safety.length, 2);
  assert.equal(draft.uncertain.length, 0);
});

test('readback is regenerated from edited fields', () => {
  const fields = {
    location: 'Block C · Floor 2',
    crew: '12 masons',
    people: 'Ramesh — present',
    pending: '',
    work: 'North side plastering',
    safety: 'PPE spot check'
  };
  const readback = parser.generateReadback(fields, 'hinglish');
  assert.match(readback, /Block C · Floor 2/);
  assert.match(readback, /12 masons present/);
  assert.match(readback, /Ramesh present/);
  assert.match(readback, /Sahi hai\?/);
});

test('empty or noise-only input returns low confidence instead of guessing', () => {
  const draft = parser.parseTranscript('[noise]', { context });
  assert.equal(draft.confidence, 'low');
  assert.ok(draft.uncertain.some((item) => item.field === 'general'));
});
