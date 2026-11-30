/* Hazri — transcript cleanup (deterministic, offline, tested).
 * Flow-style behaviour without a model: strips fillers and stutters, resolves spoken
 * self-corrections ("15 mason, nahi nahi, 12 mason"), and understands short voice
 * commands ("sahi hai", "save kar do", "galat"). A Groq LLM pass can refine further,
 * but this module is the always-on safety net and the no-key fallback.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HazriCleanup = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const NUMBER_WORDS = 'ek|do|teen|char|chaar|paanch|panch|chhe|chhah|saat|aath|nau|das|gyarah|barah|terah|chaudah|pandrah|solah|satrah|atharah|unnis|bees|ikkis|pachees|tees|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty';
  const NUM = '(?:\\d+|' + NUMBER_WORDS + ')';

  const MARKERS = [
    'nahi\\s+nahi', 'nahin\\s+nahin', 'nahi\\s+nahin', 'no\\s+no', 'नहीं\\s+नहीं',
    'sorry', 'maaf\\s+kijiye', 'i\\s+mean', 'oops', 'rather', 'actually', 'matlab', 'मेरा\\s+मतलब', 'मतलब'
  ].join('|');
  const MARKER_RE = new RegExp('(?:[,;]|\\.{3}|…)?\\s*(?:' + MARKERS + ')\\s*(?:[,;]|\\.{3}|…)?\\s+', 'i');

  const STATUS_WORDS = /^(present|absent|aaya|aayi|aaye|chhutti|leave|late|pending|hai|nahi|nahin|आया|आए|छुट्टी|उपस्थित|अनुपस्थित|है)$/i;

  const PHRASE_FILLERS = [/\byou know\b/gi, /\bbasically\b/gi, /\bek minute\b/gi, /\bhaan toh\b/gi, /\bmatlab ki\b/gi];
  const TOKEN_FILLER = /^(?:u+m+|u+h+|h+m+|e+r+m*|अ+म्*म+|उ+म्*म+|हम्+म)$/i;

  const norm = (w) => String(w || '').toLowerCase().replace(/[.,;!?…"']/g, '');
  const tidy = (s) => s.replace(/\s+([,.;!?])/g, '$1').replace(/([,;])\s*([,;])/g, '$1').replace(/\s{2,}/g, ' ').replace(/^[\s,;]+/, '').trim();
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function removeFillers(text, changes) {
    let out = text;
    PHRASE_FILLERS.forEach((re) => {
      out = out.replace(re, (m) => { changes.push({ type: 'filler', detail: m.toLowerCase() }); return ''; });
    });
    out = out
      .split(/(\s+)/)
      .map((tok) => {
        const bare = tok.replace(/[.,;!?…]+$/g, '');
        if (bare && TOKEN_FILLER.test(bare)) { changes.push({ type: 'filler', detail: bare.toLowerCase() }); return ''; }
        return tok;
      })
      .join('');
    return tidy(out);
  }

  function removeRepeats(text, changes) {
    // "aur aur", "the the" — never touch numbers ("15 15" may be a real count) or "nahi nahi" (a correction marker).
    return text.replace(/(^|\s)([^\s\d.,;!?…\[\]]{2,})(\s+)\2(?=[\s,.;!?…]|$)/gi, (m, pre, word) => {
      if (/^(nahi|nahin|no|नहीं)$/i.test(word)) return m;
      changes.push({ type: 'repeat', detail: word.toLowerCase() });
      return pre + word;
    });
  }

  function lastMatch(re, text) {
    let found = null;
    let m;
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    while ((m = g.exec(text))) { found = m; if (m.index === g.lastIndex) g.lastIndex += 1; }
    return found;
  }

  /** Resolve one spoken correction. Returns { text, change } or null if it cannot be resolved safely. */
  function resolveCorrection(before, after) {
    // 1) count correction: "15 mason … 12 mason"
    const head = after.match(new RegExp('^\\s*(' + NUM + ')\\s+([^\\s,.;]+)', 'i'));
    if (head) {
      const key = norm(head[2]).slice(0, 4);
      const prior = lastMatch(new RegExp('\\b' + NUM + '\\s+(' + escapeRe(key) + '[^\\s,.;]*)', 'i'), before);
      if (prior && key.length >= 3) {
        const text = tidy(before.slice(0, prior.index) + ' ' + before.slice(prior.index + prior[0].length)) + ' ' + after.trimStart();
        return { text: tidy(text), change: { type: 'self-correction', detail: prior[0].trim() + ' → ' + head[1] + ' ' + head[2] } };
      }
    }
    // 2) person status correction: "Shekhar absent … Shekhar present hai"
    const tokens = after.trim().split(/\s+/);
    const name = tokens[0] ? tokens[0].replace(/[.,;!?…]/g, '') : '';
    const statusFollows = tokens.slice(1, 5).some((t) => STATUS_WORDS.test(t.replace(/[.,;!?…]/g, '')));
    if (name.length >= 3 && !/^\d+$/.test(name) && statusFollows) {
      const prior = lastMatch(new RegExp('\\b' + escapeRe(name) + '\\b[^,.;]*', 'i'), before);
      if (prior) {
        const text = tidy(before.slice(0, prior.index) + ' ' + before.slice(prior.index + prior[0].length)) + ' ' + after.trimStart();
        return { text: tidy(text), change: { type: 'self-correction', detail: prior[0].trim() + ' → ' + name } };
      }
    }
    return null;
  }

  function resolveSelfCorrections(text, changes) {
    let out = text;
    for (let guard = 0; guard < 4; guard += 1) {
      const m = MARKER_RE.exec(out);
      if (!m) break;
      const before = out.slice(0, m.index);
      const after = out.slice(m.index + m[0].length);
      const res = resolveCorrection(before, after);
      if (!res) break; // leave unresolved markers alone — better to show them than to guess
      changes.push(res.change);
      out = res.text;
    }
    return out;
  }

  /** Main entry: { raw, clean, changes[] } */
  function clean(raw) {
    const input = String(raw == null ? '' : raw);
    const changes = [];
    let text = removeFillers(input, changes);
    text = removeRepeats(text, changes);
    text = resolveSelfCorrections(text, changes);
    // Keep the original string byte-for-byte when nothing changed (preserves "..." and [noise] markers).
    if (!changes.length) text = input.trim();
    return { raw: input, clean: text, changes };
  }

  /** Word-level diff for the raw → clean view. ops: {t:'same'|'del'|'add', w} */
  function diffWords(a, b) {
    const x = String(a || '').split(/\s+/).filter(Boolean);
    const y = String(b || '').split(/\s+/).filter(Boolean);
    const dp = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
    for (let i = x.length - 1; i >= 0; i -= 1) {
      for (let j = y.length - 1; j >= 0; j -= 1) {
        dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const ops = [];
    let i = 0; let j = 0;
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) { ops.push({ t: 'same', w: x[i] }); i += 1; j += 1; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ t: 'del', w: x[i] }); i += 1; }
      else { ops.push({ t: 'add', w: y[j] }); j += 1; }
    }
    while (i < x.length) { ops.push({ t: 'del', w: x[i] }); i += 1; }
    while (j < y.length) { ops.push({ t: 'add', w: y[j] }); j += 1; }
    return ops;
  }

  const CONFIRM_KEYS = new Set(['sahi', 'theek', 'thik', 'ok', 'okay', 'haan', 'ha', 'yes', 'save', 'confirm', 'done', 'bilkul', 'perfect', 'correct', 'right', 'सही', 'ठीक', 'हाँ', 'हां', 'सेव', 'कन्फर्म']);
  const CONFIRM_GLUE = new Set(['hai', 'kar', 'do', 'karo', 'it', 'this', 'bhai', 'ji', 'toh', 'है', 'कर', 'दो', 'करो', 'जी']);
  const CANCEL_KEYS = new Set(['nahi', 'nahin', 'no', 'cancel', 'galat', 'wrong', 'ruko', 'stop', 'discard', 'नहीं', 'गलत', 'रुको']);

  /** 'confirm' | 'cancel' | null — only for short, number-free utterances so corrections are never swallowed. */
  function intent(text) {
    const tokens = String(text || '').split(/[\s,.;!?…।]+/).map(norm).filter(Boolean);
    if (!tokens.length || tokens.length > 6 || tokens.some((t) => /\d/.test(t))) return null;
    if (tokens.length <= 4 && tokens.some((t) => CANCEL_KEYS.has(t)) && tokens.every((t) => CANCEL_KEYS.has(t) || CONFIRM_GLUE.has(t) || t === 'karo')) return 'cancel';
    if (tokens.some((t) => CONFIRM_KEYS.has(t)) && tokens.every((t) => CONFIRM_KEYS.has(t) || CONFIRM_GLUE.has(t))) return 'confirm';
    return null;
  }

  return { clean, diffWords, intent, removeFillers, removeRepeats, resolveSelfCorrections };
});
