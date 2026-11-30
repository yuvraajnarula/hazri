/* Hazri — presentation + resilience layer.
 * Keeps app.js untouched: IST clock, ticker, scroll reveal, online/offline chip,
 * ₹ labour-cost estimate (derived from the rendered crew list) and PWA registration.
 * The pure helpers are exported for Node tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => api.boot(document, root));
    else api.boot(document, root);
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // Illustrative daily wages in ₹ — NOT market data. Order matters: first keyword match wins.
  const RATES = [
    { key: 'bar', name: 'Bar-bender', rate: 900, match: /bar|bender|सरिया/i },
    { key: 'electric', name: 'Electrician', rate: 950, match: /electric|इलेक्ट्रि/i },
    { key: 'plumb', name: 'Plumber', rate: 900, match: /plumb|प्लंबर/i },
    { key: 'mason', name: 'Mason', rate: 1000, match: /mason|mistri|mistry|मिस्त्री|राज/i },
    { key: 'helper', name: 'Helper', rate: 650, match: /helper|labou?r|बेलदार|हेल्पर/i }
  ];
  const FALLBACK_RATE = 700;

  function rateFor(label) {
    const hit = RATES.find((r) => r.match.test(String(label || '')));
    return hit ? hit.rate : FALLBACK_RATE;
  }

  /** rows: [{ label, count }] → { total, lines:[{label,count,rate,amount}] } */
  function estimateLabourCost(rows) {
    const lines = (rows || [])
      .map((r) => ({ label: String(r.label || '').trim(), count: Math.max(0, parseInt(r.count, 10) || 0) }))
      .filter((r) => r.label && r.count > 0)
      .map((r) => {
        const rate = rateFor(r.label);
        return { label: r.label, count: r.count, rate, amount: rate * r.count };
      });
    return { total: lines.reduce((sum, l) => sum + l.amount, 0), lines };
  }

  /** Indian digit grouping: 1234567 → 12,34,567 */
  function formatINR(n) {
    return Math.round(Number(n) || 0).toLocaleString('en-IN');
  }

  function istParts(date) {
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
    return fmt.format(date || new Date());
  }

  function boot(doc, win) {
    const $ = (id) => doc.getElementById(id);

    // IST clock
    const clock = $('istClock');
    const tick = () => { if (clock) clock.innerHTML = 'IST <b>' + istParts() + '</b>'; };
    tick();
    setInterval(tick, 20000);

    // Seamless ticker: duplicate the track content once
    const track = $('tickerTrack');
    if (track && !track.dataset.cloned) {
      track.innerHTML += track.innerHTML;
      track.dataset.cloned = '1';
    }

    // Online / offline chip
    const net = $('netChip');
    const paintNet = () => {
      if (!net) return;
      const on = win.navigator.onLine !== false;
      net.textContent = on ? 'ONLINE' : 'OFFLINE · SAVED LOCALLY';
      net.classList.toggle('offline', !on);
    };
    paintNet();
    win.addEventListener('online', paintNet);
    win.addEventListener('offline', paintNet);

    // Scroll reveal
    const items = Array.from(doc.querySelectorAll('.reveal'));
    if ('IntersectionObserver' in win) {
      const io = new win.IntersectionObserver((entries) => {
        entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
      }, { threshold: 0.12 });
      items.forEach((el) => io.observe(el));
    } else items.forEach((el) => el.classList.add('in'));

    // ₹ labour cost from the rendered crew list
    const list = $('roleList');
    const paintCost = () => {
      if (!list) return;
      const rows = Array.from(list.querySelectorAll('.role-row')).map((row) => ({
        label: (row.querySelector('.role-name') || {}).textContent,
        count: (row.querySelector('strong') || {}).textContent
      }));
      const est = estimateLabourCost(rows);
      const fig = $('costFigure');
      if (fig) fig.innerHTML = '<small>₹</small>' + formatINR(est.total);
      const rates = $('costRates');
      if (rates) {
        rates.innerHTML = est.lines.length
          ? est.lines.map((l) => '<b>' + l.count + '</b> ' + l.label + ' × ₹' + formatINR(l.rate)).join(' &nbsp;·&nbsp; ')
          : 'Log a crew update to see today’s estimate.';
      }
    };
    if (list) {
      paintCost();
      new win.MutationObserver(paintCost).observe(list, { childList: true, subtree: true });
    }

    // PWA: only on secure contexts (https / localhost)
    if ('serviceWorker' in win.navigator && (win.location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(win.location.hostname))) {
      win.addEventListener('load', () => win.navigator.serviceWorker.register('sw.js').catch(() => {}));
    }
  }

  return { RATES, FALLBACK_RATE, rateFor, estimateLabourCost, formatINR, istParts, boot };
});
