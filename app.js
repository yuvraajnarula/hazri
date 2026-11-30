/* Hazri v1.0 — voice-first attendance and safety log */
(function () {
  'use strict';

  const Parser = window.HazriParser;
  const Cleanup = window.HazriCleanup;
  const STORAGE_KEY = 'hazri.state.v2';
  const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const synthSupported = 'speechSynthesis' in window;
  const localHostNames = ['localhost', '127.0.0.1', '::1', '[::1]'];
  const micContextAllowed = location.protocol === 'https:' || localHostNames.includes(location.hostname);
  const liveVoiceReady = Boolean(SpeechRecognitionCtor && micContextAllowed);

  // Groq voice path: audio -> /api/transcribe (Whisper) -> /api/refine (LLM) -> same parser + review UI.
  // Only active when the server reports a key; otherwise browser speech + presets work exactly as before.
  const groq = { enabled: false, active: false, mode: 'capture', recorder: null, stream: null, chunks: [], startedAt: 0, stopRequested: false, timer: null };
  const groqCaptureSupported = () => Boolean(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && micContextAllowed);
  const useGroq = () => groq.enabled && groqCaptureSupported();
  const sourceLabel = () => (useGroq() ? 'GROQ' : (liveVoiceReady ? 'LIVE' : 'DEMO'));
  const IDLE_SUBPROMPT = 'Hold the mic or SPACE · Hindi · Hinglish · regional mix';

  // Browser speech (Web Speech API) that listens in parallel while Groq records.
  // It gives a live preview while the key is held and a backup transcript if Groq fails or hears nothing.
  const web = { rec: null, final: '', interim: '', conf: [], keepAlive: false, restarts: 0, ended: true, endWaiter: null };

  const PRESETS = {
    clean: {
      label: 'Clean sample',
      transcript: 'Block B, third floor pe 15 mason aur 8 helper aaye hain, Shekhar chhutti pe hai, aur electrical wale ka aana abhi baaki hai. East side pe wiring aur scaffolding check iske baad hoga.'
    },
    noisy: {
      label: 'Noisy audio',
      transcript: 'Block B, third floor pe 15 mason aur 8 helper aaye hain... [machinery noise] ... Shekhar chhutti pe hai... electrical wale ka aana baaki hai. East side wiring aur scaffolding check baad mein.'
    },
    ambiguous: {
      label: 'Ambiguous name',
      transcript: 'Block B, third floor pe 15 mason aur 8 helper aaye hain, Shekhar... chhutti pe hai, electrical pending hai. East side wiring aur scaffolding check baad mein.'
    },
    mixed: {
      label: 'Mixed language',
      transcript: 'Block B third floor mein pandrah mason, aath helper present hain. Shekhar aaj chhutti pe hai. Electrical team abhi pending. East side ka wiring kaam scaffold check ke baad hoga.'
    },
    hindi: {
      label: 'हिंदी',
      transcript: 'ब्लॉक बी, तीसरी मंज़िल पर पंद्रह मिस्त्री और आठ हेल्पर आए हैं, शेखर छुट्टी पर है, और इलेक्ट्रिकल वालों का आना अभी बाकी है। पूर्वी तरफ वायरिंग और स्कैफोल्डिंग चेक इसके बाद होगा।'
    }
  };

  const AVATAR_CLASSES = {
    mason: 'mason-avatar',
    helper: 'helper-avatar',
    'bar-bender': 'bar-avatar',
    electrician: 'elec-avatar',
    plumber: 'plum-avatar'
  };

  const FILTER_LABELS = {
    all: 'All entries',
    attendance: 'Attendance only',
    safety: 'Safety only',
    open: 'Open checks'
  };

  const LANGUAGE_LABELS = {
    hi: 'HINDI',
    hinglish: 'HINGLISH',
    en: 'ENGLISH',
    mixed: 'MIXED'
  };

  const $ = (id) => document.getElementById(id);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  // Local copy of role definitions for hydrateDraftFromStructured
  const ROLE_DEFS = [
    { key: 'mason', label: 'Masons', singular: 'Mason', aliases: ['masons', 'mason', 'raj mistri', 'rajmistri', 'mistri', 'mistry', 'masonry'] },
    { key: 'helper', label: 'Helpers', singular: 'Helper', aliases: ['helpers', 'helper', 'labourers', 'labourer', 'labour', 'labor', 'mazdoor', 'majdoor', 'mazdur'] },
    { key: 'bar-bender', label: 'Bar-benders', singular: 'Bar-bender', aliases: ['bar benders', 'bar bender', 'bar-benders', 'bar-bender', 'barbenders', 'barbender', 'rebar worker', 'rebar', 'steel fixer', 'saria', 'sariya'] },
    { key: 'electrician', label: 'Electrical', singular: 'Electrician', aliases: ['electricians', 'electrician', 'electrical', 'electric', 'bijli wala', 'bijli wale', 'bijli'] },
    { key: 'plumber', label: 'Plumbing', singular: 'Plumber', aliases: ['plumbers', 'plumber', 'plumbing', 'nal wala'] },
    { key: 'carpenter', label: 'Carpentry', singular: 'Carpenter', aliases: ['carpenters', 'carpenter', 'badhai', 'badhaiya'] },
    { key: 'painter', label: 'Painting', singular: 'Painter', aliases: ['painters', 'painter', 'painting', 'paint'] },
    { key: 'fitter', label: 'Fitters', singular: 'Fitter', aliases: ['fitters', 'fitter'] },
    { key: 'welder', label: 'Welders', singular: 'Welder', aliases: ['welders', 'welder', 'welding'] },
    { key: 'driver', label: 'Drivers', singular: 'Driver', aliases: ['drivers', 'driver'] },
    { key: 'operator', label: 'Operators', singular: 'Operator', aliases: ['operators', 'operator', 'jcb operator'] },
    { key: 'security', label: 'Security', singular: 'Security', aliases: ['security guard', 'security', 'guards', 'guard'] },
    { key: 'supervisor', label: 'Supervisors', singular: 'Supervisor', aliases: ['supervisors', 'supervisor', 'foreman', 'thekedar', 'contractor'] }
  ];

  function formatCrewText(crew) {
    return crew.map((item) => item.count + ' ' + String(item.label || item.role).toLowerCase()).join(' · ');
  }

  function formatPendingText(pending) {
    return pending.map((item) => item.label + (item.count ? ' (' + item.count + ')' : '')).join(' · ');
  }

  function formatSafetyText(safety) {
    return safety.map((item) => item.label).join(' · ');
  }

  let state = null;
  let recognition = null;
  let correctionRecognition = null;
  let recognitionFallbackTimer = null;
  let simulatedTimer = null;
  let presetTimer = null;
  let clockTimer = null;
  let toastTimer = null;
  let speakTimer = null;
  let lastFocused = null;
  let draftCounter = 0;

  // Offline queue for recordings (Task 4)
  let offlineQueue = [];
  let isOnline = navigator.onLine;
  const OFFLINE_QUEUE_KEY = 'hazri.offlineQueue.v1';

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>'"]/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[char]));
  }

  function setText(id, value) {
    const node = $(id);
    if (node) node.textContent = value;
  }

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function uid(prefix) {
    return (prefix || 'id') + '-' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function todayKey(date) {
    const d = date || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function formatTime(date) {
    const d = date || new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function formatDateChip(date) {
    const d = date || new Date();
    const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return days[d.getDay()] + ' · ' + pad(d.getDate()) + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
  }

  function formatShortDate(date) {
    const d = date || new Date();
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    return pad(d.getDate()) + ' ' + months[d.getMonth()];
  }

  function formatLongDate(date) {
    const d = date || new Date();
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return days[d.getDay()] + ', ' + d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
  }

  function floorLabel(floor) {
    return String(floor) === '0' ? 'Ground' : 'Floor ' + floor;
  }

  function logEntry(data) {
    return {
      id: uid('log'),
      day: todayKey(),
      time: data.time || formatTime(),
      code: data.code || (data.type === 'safety' ? 'SA' : 'HZ'),
      type: data.type || 'attendance',
      title: data.title || 'Voice update confirmed',
      detail: data.detail || '',
      tags: data.tags || [],
      status: data.status || 'saved',
      source: data.source || 'DEMO PRESET',
      language: data.language || 'hinglish',
      uncertain: data.uncertain || 0
    };
  }

  function seedLogs(siteKey) {
    if (siteKey === 'metro-a') {
      return [
        logEntry({ time: '08:05', code: 'HZ', type: 'attendance', title: 'Ground floor crew check-in', detail: 'Block A · Ground · 22 workers on site across 4 trades. Painting crew of 3 expected.', tags: ['22 on site', '3 pending'], status: 'saved' }),
        logEntry({ time: '08:40', code: 'SA', type: 'safety', title: 'Excavation shoring inspection', detail: 'North edge shoring check open before material movement. PPE spot check queued.', tags: ['2 checks open', 'north side'], status: 'pending' })
      ];
    }
    return [
      logEntry({ time: '08:32', code: 'HZ', type: 'attendance', title: 'Morning crew check-in', detail: 'Block B · Floor 3 · 44 workers on site across 5 trades. 2 electrical hands expected.', tags: ['44 on site', '2 pending'], status: 'saved' }),
      logEntry({ time: '08:47', code: 'SA', type: 'safety', title: 'East side work sequence noted', detail: 'Wiring to follow scaffolding tie-off check. Pending before the next lift.', tags: ['2 checks queued', 'east side'], status: 'pending' }),
      logEntry({ time: '09:10', code: 'HZ', type: 'attendance', title: 'Bar-bender crew arrived', detail: '12 bar-benders added to Block B · Floor 3. PPE spot check marked open.', tags: ['+12 bar-benders', 'PPE check'], status: 'saved' })
    ];
  }

  function createDefaultState() {
    return {
      version: 2,
      activeSiteId: 'aria-b',
      language: 'hi-IN',
      soundOn: true,
      filter: 'all',
      sites: {
        'aria-b': {
          id: 'aria-b',
          name: 'Aria Heights',
          block: 'B',
          floor: '3',
          shift: { start: '07:42', end: '17:30' },
          roster: [
            { role: 'mason', label: 'Masons', count: 15 },
            { role: 'helper', label: 'Helpers', count: 8 },
            { role: 'bar-bender', label: 'Bar-benders', count: 12 },
            { role: 'electrician', label: 'Electrical', count: 4 },
            { role: 'plumber', label: 'Plumbing', count: 5 }
          ],
          // Detailed worker roster for Task 2: Roster Check
          workers: [
            { id: 'w1', name: 'Ramesh', trade: 'mason', dailyRate: 800, status: 'present' },
            { id: 'w2', name: 'Suresh', trade: 'mason', dailyRate: 800, status: 'present' },
            { id: 'w3', name: 'Mahesh', trade: 'mason', dailyRate: 800, status: 'present' },
            { id: 'w4', name: 'Rajesh', trade: 'mason', dailyRate: 800, status: 'absent' },
            { id: 'w5', name: 'Mukesh', trade: 'helper', dailyRate: 600, status: 'present' },
            { id: 'w6', name: 'Dinesh', trade: 'helper', dailyRate: 600, status: 'present' },
            { id: 'w7', name: 'Rakesh', trade: 'helper', dailyRate: 600, status: 'present' },
            { id: 'w8', name: 'Amit', trade: 'helper', dailyRate: 600, status: 'pending' },
            { id: 'w9', name: 'Sunil', trade: 'bar-bender', dailyRate: 900, status: 'present' },
            { id: 'w10', name: 'Anil', trade: 'bar-bender', dailyRate: 900, status: 'present' },
            { id: 'w11', name: 'Vijay', trade: 'bar-bender', dailyRate: 900, status: 'present' },
            { id: 'w12', name: 'Ajay', trade: 'bar-bender', dailyRate: 900, status: 'absent' },
            { id: 'w13', name: 'Sanjay', trade: 'electrician', dailyRate: 1000, status: 'present' },
            { id: 'w14', name: 'Deepak', trade: 'electrician', dailyRate: 1000, status: 'present' },
            { id: 'w15', name: 'Arun', trade: 'plumber', dailyRate: 950, status: 'present' }
          ],
          named: [
            { name: 'Shekhar', status: 'absent' },
            { name: 'Ramesh', status: 'present' },
            { name: 'Mohan', status: 'pending' }
          ],
          pending: [{ label: 'Electrical crew', role: 'electrician', count: 2 }],
          safety: [
            { id: 'scaffolding', label: 'Scaffolding tie-off', detail: 'East side · after wiring', done: false },
            { id: 'wiring', label: 'Temporary wiring', detail: 'East side · pending', done: false },
            { id: 'ppe', label: 'PPE spot check', detail: 'Floor 3 · before lift', done: false }
          ],
          logs: seedLogs('aria-b')
        },
        'metro-a': {
          id: 'metro-a',
          name: 'Metro Depot',
          block: 'A',
          floor: '0',
          shift: { start: '08:00', end: '18:00' },
          roster: [
            { role: 'mason', label: 'Masons', count: 9 },
            { role: 'helper', label: 'Helpers', count: 6 },
            { role: 'bar-bender', label: 'Bar-benders', count: 4 },
            { role: 'electrician', label: 'Electrical', count: 3 },
            { role: 'plumber', label: 'Plumbing', count: 0 }
          ],
          workers: [
            { id: 'w16', name: 'Ravi', trade: 'mason', dailyRate: 800, status: 'present' },
            { id: 'w17', name: 'Suresh', trade: 'mason', dailyRate: 800, status: 'present' },
            { id: 'w18', name: 'Karan', trade: 'helper', dailyRate: 600, status: 'present' },
            { id: 'w19', name: 'Arjun', trade: 'helper', dailyRate: 600, status: 'pending' },
            { id: 'w20', name: 'Rohit', trade: 'bar-bender', dailyRate: 900, status: 'present' },
            { id: 'w21', name: 'Rahul', trade: 'bar-bender', dailyRate: 900, status: 'present' },
            { id: 'w22', name: 'Vikas', trade: 'electrician', dailyRate: 1000, status: 'present' },
            { id: 'w23', name: 'Vinod', trade: 'electrician', dailyRate: 1000, status: 'present' },
            { id: 'w24', name: 'Ashok', trade: 'electrician', dailyRate: 1000, status: 'pending' }
          ],
          named: [
            { name: 'Ravi', status: 'present' },
            { name: 'Suresh', status: 'pending' }
          ],
          pending: [{ label: 'Painting crew', role: 'painter', count: 3 }],
          safety: [
            { id: 'excavation', label: 'Excavation shoring', detail: 'North edge · before material movement', done: false },
            { id: 'ppe', label: 'PPE spot check', detail: 'Ground floor · before lift', done: false }
          ],
          logs: seedLogs('metro-a')
        }
      }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 2 && parsed.sites && parsed.sites[parsed.activeSiteId]) {
          return parsed;
        }
      }
    } catch (error) {
      // Storage can be unavailable in private browsing or embedded webviews.
    }
    return createDefaultState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      // The prototype still works in memory if storage is blocked.
    }
  }

  function currentSite() {
    return state.sites[state.activeSiteId] || Object.values(state.sites)[0];
  }

  function siteContext(site) {
    return { site: site.name, block: site.block, floor: site.floor };
  }

  function crewTotal(site) {
    return site.roster.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
  }

  function pendingTotal(site) {
    return site.pending.reduce((sum, item) => sum + (item.count == null ? 1 : Number(item.count) || 0), 0);
  }

  function openChecks(site) {
    return site.safety.filter((item) => !item.done).length;
  }

  function tradeCount(site) {
    return site.roster.filter((item) => Number(item.count) > 0).length;
  }

  function firstOpenCheck(site) {
    return site.safety.find((item) => !item.done) || null;
  }

  function computeLabourCost(site) {
    if (!site.workers || !site.workers.length) return 0;
    return site.workers
      .filter((w) => w.status === 'present')
      .reduce((sum, w) => sum + (Number(w.dailyRate) || 0), 0);
  }

  function computeTotalCrewCount(site) {
    if (!site.workers || !site.workers.length) return 0;
    return site.workers.filter((w) => w.status === 'present').length;
  }

  function renderCostStrip() {
    const site = currentSite();
    const cost = computeLabourCost(site);
    const crewCount = computeTotalCrewCount(site);
    setText('costFigure', '<small>₹</small>' + cost.toLocaleString('en-IN'));
    $('costRates').textContent = crewCount + ' present workers × illustrative daily rates';
  }

  /* ---------------------------------------------------------- offline queue */

  function loadOfflineQueue() {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (error) { /* noop */ }
    return [];
  }

  function saveOfflineQueue() {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(offlineQueue));
    } catch (error) { /* noop */ }
  }

  function addToOfflineQueue(audioBlob, meta) {
    const item = {
      id: uid('queue'),
      timestamp: Date.now(),
      audioBlob: audioBlob, // Store as blob URL for demo
      meta: meta || {},
      status: 'queued',
      retries: 0
    };
    offlineQueue.push(item);
    saveOfflineQueue();
    renderOfflineQueueBadge();
    showToast('Queued offline — will transcribe when online');
    return item;
  }

  function renderOfflineQueueBadge() {
    const badge = $('offlineQueueBadge');
    const count = $('offlineQueueCount');
    if (!badge || !count) return;
    
    const queued = offlineQueue.filter(item => item.status === 'queued').length;
    const processing = offlineQueue.filter(item => item.status === 'processing').length;
    const total = queued + processing;
    
    if (total > 0) {
      badge.hidden = false;
      count.textContent = total;
      badge.setAttribute('data-processing', processing > 0 ? 'true' : 'false');
    } else {
      badge.hidden = true;
    }
  }

  async function processOfflineQueue() {
    if (!isOnline) return;
    if (!offlineQueue.length) return;
    
    const queuedItems = offlineQueue.filter(item => item.status === 'queued');
    if (!queuedItems.length) return;

    for (const item of queuedItems) {
      if (!isOnline) break;
      item.status = 'processing';
      item.retries += 1;
      saveOfflineQueue();
      renderOfflineQueueBadge();

      try {
        // Convert blob URL back to blob for upload
        let blob = item.audioBlob;
        if (typeof blob === 'string' && blob.startsWith('blob:')) {
          const response = await fetch(blob);
          blob = await response.blob();
        }
        
        const heard = await groqApi('/api/transcribe?lang=' + encodeURIComponent(groqLang()) + '&prompt=' + encodeURIComponent(vocabPrompt()), {
          method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: blob
        });
        const text = String(heard.text || '').trim();
        
        if (text) {
          // Refine
          let refined = null;
          try {
            refined = await groqApi('/api/refine', { 
              method: 'POST', 
              body: JSON.stringify({ transcript: text, names: knownNames() }) 
            });
          } catch (e) { /* ignore refine errors */ }
          
          // Open draft with the result
          openDraft(refined ? refined.clean : text, {
            source: 'OFFLINE QUEUE',
            raw: text,
            changes: refined ? refined.changes : [],
            refinedBy: refined ? 'groq' : 'local',
            structured: refined ? refined.structured : null
          });
          
          item.status = 'done';
        } else {
          item.status = 'failed';
          item.error = 'No speech detected';
        }
      } catch (error) {
        item.status = 'failed';
        item.error = error.message || 'Upload failed';
        if (item.retries < 3) {
          // Re-queue for retry
          item.status = 'queued';
        }
      }
      
      saveOfflineQueue();
      renderOfflineQueueBadge();
      await sleep(500); // Small delay between items
    }
    
    // Clean up done items older than 1 hour
    const oneHourAgo = Date.now() - 3600000;
    offlineQueue = offlineQueue.filter(item => 
      item.status !== 'done' || item.timestamp > oneHourAgo
    );
    saveOfflineQueue();
    renderOfflineQueueBadge();
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function showToast(message) {
    setText('toastText', message);
    const toast = $('toast');
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  function setPresetActive(name) {
    $$('.preset-button').forEach((button) => button.classList.toggle('active', button.dataset.preset === name));
  }

  function renderContext() {
    const site = currentSite();
    setText('siteName', site.name);
    setText('siteLocation', ' · Block ' + site.block + ' · ' + floorLabel(site.floor));
    setText('shiftLabel', 'Shift started ' + site.shift.start);
    setText('dateChip', formatDateChip());
    setText('logDateLabel', 'TODAY / ' + formatShortDate());
    setText('soundLabel', state.soundOn ? 'AUDIO ON' : 'AUDIO OFF');
    $('soundToggle').setAttribute('aria-pressed', String(state.soundOn));
    $('languageSelect').value = state.language;

    const syncLabel = liveVoiceReady ? 'LIVE VOICE READY' : (SpeechRecognitionCtor ? 'HTTPS NEEDED' : 'DEMO VOICE');
    setText('syncLabel', syncLabel);
    setText('captureBadge', liveVoiceReady ? 'LIVE VOICE' : 'DEMO VOICE');
    setText('transcriptSource', sourceLabel());

    if (liveVoiceReady) {
      setText('modeNote', 'Live browser speech is ready. Hold the mic or try a preset. No API key required.');
      setText('captureFootnote', 'Live voice uses your browser. No API key required.');
    } else if (SpeechRecognitionCtor && !micContextAllowed) {
      setText('modeNote', 'Live mic needs HTTPS or localhost. Use a preset, or type a correction.');
      setText('captureFootnote', 'Open this page on localhost or HTTPS for live voice.');
    } else {
      setText('modeNote', 'This browser does not expose live speech. Use the presets; parsing and the log still work.');
      setText('captureFootnote', 'Demo voice is active. Presets work without a microphone.');
    }

    if (useGroq()) {
      setText('syncLabel', liveVoiceReady ? 'GROQ + BROWSER VOICE' : 'GROQ WHISPER READY');
      setText('captureBadge', 'GROQ VOICE');
      setText('transcriptSource', 'GROQ');
      if (liveVoiceReady) {
        setText('modeNote', 'Groq Whisper is on, with browser speech listening in parallel for a live preview and a backup transcript. Hold the mic or SPACE, release to transcribe.');
        setText('captureFootnote', 'Audio is sent to Groq through this server. Chrome and Edge also stream it to their own speech service for the live preview. Presets send nothing.');
      } else {
        setText('modeNote', 'Groq Whisper is on. Hold the mic or SPACE, release to transcribe. Fillers and spoken corrections are cleaned up before you review.');
        setText('captureFootnote', 'Audio is sent to Groq through this server for transcription. Presets send nothing.');
      }
    }
  }

  function renderSiteMenu() {
    const list = $('siteMenuList');
    list.innerHTML = Object.values(state.sites).map((site) => {
      const active = site.id === state.activeSiteId;
      return `<button class="menu-item site-option ${active ? 'active' : ''}" data-site-id="${escapeHtml(site.id)}" role="menuitem">
        <span class="site-option-copy"><strong>${escapeHtml(site.name)}</strong><small>Block ${escapeHtml(site.block)} · ${escapeHtml(floorLabel(site.floor))} · ${crewTotal(site)} crew</small></span>
        <b class="menu-arrow">${active ? '●' : '→'}</b>
      </button>`;
    }).join('');
  }

  function renderStats() {
    const site = currentSite();
    const crew = crewTotal(site);
    const pending = pendingTotal(site);
    const checks = openChecks(site);

    setText('crewCount', String(crew));
    setText('pendingCount', pad(pending));
    setText('safetyCount', pad(checks));

    $('crewFoot').innerHTML = crew
      ? `<span class="trend-up">${tradeCount(site)} trades</span> confirmed today`
      : 'No crew logged yet';
    $('pendingFoot').innerHTML = site.pending.length
      ? `<span class="trend-neutral">expected</span> ${escapeHtml(site.pending.map((item) => item.label).join(', '))}`
      : '<span class="trend-up">clear</span> no pending arrivals';
    const open = firstOpenCheck(site);
    $('safetyFoot').innerHTML = open
      ? `<span class="trend-warn">needs review</span> ${escapeHtml(open.detail || open.label)}`
      : '<span class="trend-up">all clear</span> checks closed';

    const progress = shiftProgress(site);
    $('progressValue').innerHTML = progress + '<span>%</span>';
    $('progressBar').style.width = progress + '%';
    $('shiftRange').innerHTML = escapeHtml(site.shift.start) + ' <span class="muted-inline">→</span> ' + escapeHtml(site.shift.end);
  }

  function shiftProgress(site) {
    const now = new Date();
    const start = site.shift.start.split(':').map(Number);
    const end = site.shift.end.split(':').map(Number);
    const startMin = start[0] * 60 + start[1];
    let endMin = end[0] * 60 + end[1];
    const nowMin = now.getHours() * 60 + now.getMinutes();
    if (endMin <= startMin) endMin += 24 * 60;
    const adjustedNow = nowMin < startMin && endMin > 24 * 60 ? nowMin + 24 * 60 : nowMin;
    const pct = Math.round(((adjustedNow - startMin) / (endMin - startMin)) * 100);
    return Math.max(0, Math.min(100, pct));
  }

  function roleInitial(label) {
    return String(label || '?').trim().charAt(0).toUpperCase() || '?';
  }

  function renderRoleList() {
    const site = currentSite();
    const list = $('roleList');
    if (!site.roster.length) {
      list.innerHTML = '<div class="log-empty">No crew counts yet. Hold the mic or load a preset.</div>';
      return;
    }
    const max = Math.max(...site.roster.map((item) => Number(item.count) || 0), 1);
    list.innerHTML = site.roster.map((item) => {
      const avatar = AVATAR_CLASSES[item.role] || 'default-avatar';
      const width = Math.round(((Number(item.count) || 0) / max) * 100);
      return `<div class="role-row">
        <span class="role-avatar ${avatar}">${escapeHtml(roleInitial(item.label))}</span>
        <span class="role-name">${escapeHtml(item.label)}</span>
        <strong>${pad(item.count)}</strong>
        <span class="role-bar"><i style="width:${width}%"></i></span>
      </div>`;
    }).join('');
  }

  function renderChecks() {
    const site = currentSite();
    const list = $('checkList');
    if (!site.safety.length) {
      list.innerHTML = '<div class="log-empty">No safety checks queued.</div>';
    } else {
      list.innerHTML = site.safety.map((item) => `<label class="check-row">
        <input type="checkbox" data-check-id="${escapeHtml(item.id)}" ${item.done ? 'checked' : ''}>
        <span class="custom-check"></span>
        <span><strong>${escapeHtml(item.label)}</strong><small>${escapeHtml(item.detail || '')}</small></span>
      </label>`).join('');
    }
    const checks = openChecks(site);
    setText('queueCount', pad(checks));
    const button = $('checkAllButton');
    button.disabled = checks === 0;
    button.innerHTML = checks === 0 ? 'All checks complete <span>✓</span>' : 'Mark all done <span>✓</span>';
  }

  function filteredLogs(site) {
    if (state.filter === 'attendance') return site.logs.filter((entry) => entry.type === 'attendance');
    if (state.filter === 'safety') return site.logs.filter((entry) => entry.type === 'safety');
    if (state.filter === 'open') return site.logs.filter((entry) => entry.status === 'pending');
    return site.logs;
  }

  function renderLogs() {
    const site = currentSite();
    const logs = filteredLogs(site);
    const list = $('logList');
    setText('filterLabel', FILTER_LABELS[state.filter] || FILTER_LABELS.all);
    if (!logs.length) {
      list.innerHTML = `<div class="log-empty"><strong>No entries ${site.logs.length ? 'match this filter' : 'yet'}.</strong>${site.logs.length ? 'Try “All entries” to see the full day.' : 'Hold the mic or load a preset to add the first update.'}</div>`;
      return;
    }
    list.innerHTML = logs.map((entry, index) => {
      const tags = (entry.tags || []).map((tag) => {
        const lower = String(tag).toLowerCase();
        const tone = lower.includes('queued') || lower.includes('check') || lower.includes('safety') ? 'orange' : lower.includes('site') || lower.includes('crew') ? 'green' : '';
        return `<span class="log-tag ${tone}">${escapeHtml(tag)}</span>`;
      }).join('');
      return `<article class="log-item ${entry.id === site.logs[site.logs.length - 1]?.id ? 'log-today' : ''} ${entry.type === 'safety' ? 'log-safety' : ''}" style="animation-delay:${Math.min(index * 70, 240)}ms">
        <time class="log-time">${escapeHtml(entry.time)}${entry.uncertain ? '<small>REVIEWED</small>' : ''}</time>
        <div class="log-type-mark">${escapeHtml(entry.code || 'HZ')}</div>
        <div>
          <h3 class="log-title">${escapeHtml(entry.title)}</h3>
          <div class="log-detail">${escapeHtml(entry.detail)}</div>
          <div class="log-tags">${tags}</div>
        </div>
        <div class="log-status ${entry.status === 'pending' ? 'pending' : ''}">${entry.status === 'pending' ? 'Open' : 'Saved'}</div>
      </article>`;
    }).join('');
  }

  function renderAll() {
    renderContext();
    renderSiteMenu();
    renderStats();
    renderRoleList();
    renderChecks();
    renderLogs();
    renderCostStrip();
  }

  function updateClock() {
    const site = currentSite();
    setText('dateChip', formatDateChip());
    setText('logDateLabel', 'TODAY / ' + formatShortDate());
    const progress = shiftProgress(site);
    $('progressValue').innerHTML = progress + '<span>%</span>';
    $('progressBar').style.width = progress + '%';
  }

  /* ---------------------------------------------------------------- speech */

  function speechLangFor(draft) {
    if (!draft) return state.language;
    if (draft.language === 'en') return 'en-IN';
    if (draft.language === 'hi') return 'hi-IN';
    return state.language && state.language.startsWith('en') ? 'en-IN' : 'hi-IN';
  }

  function speak(text, lang) {
    if (!state.soundOn || !synthSupported || !text) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang || state.language || 'hi-IN';
      utterance.rate = 0.96;
      utterance.pitch = 1;
      const voices = window.speechSynthesis.getVoices();
      const exact = voices.find((voice) => voice.lang === utterance.lang);
      const partial = voices.find((voice) => voice.lang && voice.lang.split('-')[0] === utterance.lang.split('-')[0]);
      if (exact || partial) utterance.voice = exact || partial;
      window.speechSynthesis.speak(utterance);
    } catch (error) {
      // Speech synthesis is best-effort.
    }
  }

  function speakDraft() {
    const draft = state.draft;
    if (!draft) return;
    clearTimeout(speakTimer);
    speakTimer = setTimeout(() => {
      if (state.draft === draft) speak(draft.readback, speechLangFor(draft));
    }, 250);
  }

  function toggleSound() {
    state.soundOn = !state.soundOn;
    saveState();
    renderContext();
    if (!state.soundOn && synthSupported) window.speechSynthesis.cancel();
    showToast(state.soundOn ? 'Spoken readback is on' : 'Spoken readback is muted');
  }

  /* --------------------------------------------------------------- capture */

  function updateListeningUI(listening) {
    $('micButton').classList.toggle('listening', listening);
    $('micButton').setAttribute('aria-pressed', String(listening));
    $('voiceStage').classList.toggle('listening', listening);
    $('capturePanel').classList.toggle('listening', listening);
    if (listening) {
      setText('captureTitle', 'Listening…');
      setText('voicePrompt', 'Release when you’re done');
      setText('voiceSubprompt', 'Capturing a natural site update');
      setText('transcriptLabel', 'LISTENING / LIVE TOKENS');
    } else {
      setText('captureTitle', 'Ready when you are');
      setText('voicePrompt', 'Hold to speak naturally');
      setText('voiceSubprompt', IDLE_SUBPROMPT);
      setText('transcriptLabel', 'INTERIM TRANSCRIPT');
    }
  }

  function startListening() {
    if (state.processing || state.listening || groq.active) return;
    state.recognitionError = null;
    state.liveFinal = '';
    state.liveInterim = '';
    state.liveConfidence = [];
    if (useGroq()) {
      startGroqListening('capture');
      return;
    }
    if (!liveVoiceReady) {
      startSimulatedListening();
      return;
    }

    state.listening = true;
    updateListeningUI(true);
    setText('transcriptLabel', 'LISTENING / LIVE TOKENS');
    setText('transcriptSource', 'LIVE');
    setText('transcriptText', 'Listening…');
    recognition = new SpeechRecognitionCtor();
    recognition.lang = state.language;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result[0] ? result[0].transcript : '';
        if (result.isFinal) {
          state.liveFinal = (state.liveFinal + ' ' + transcript).trim();
          if (result[0] && typeof result[0].confidence === 'number' && result[0].confidence > 0) {
            state.liveConfidence.push(result[0].confidence);
          }
        } else {
          interim += ' ' + transcript;
        }
      }
      state.liveInterim = interim.trim();
      const combined = (state.liveFinal + ' ' + state.liveInterim).trim();
      setText('transcriptText', combined || 'Listening…');
    };

    recognition.onerror = (event) => {
      state.recognitionError = event.error || 'unknown';
      if (event.error === 'aborted') return;
      const messages = {
        'no-speech': 'No speech detected. Try again or use a preset.',
        'not-allowed': 'Microphone permission is blocked. Allow mic access or use a preset.',
        'service-not-allowed': 'Microphone access is blocked by this browser. Use a preset.',
        network: 'The speech service is unreachable. Try a preset or type a correction.',
        'language-not-supported': 'This language is not available in your browser. Try Hindi or English.',
        'audio-capture': 'No microphone was found. Use a preset or type a correction.'
      };
      showToast(messages[event.error] || 'Live voice stopped. Try a preset or type a correction.');
      state.listening = false;
      updateListeningUI(false);
      clearTimeout(recognitionFallbackTimer);
      try { recognition.stop(); } catch (error) { /* noop */ }
    };

    recognition.onend = () => {
      if (state.recognitionError) return;
      if (state.listening) finishListening();
    };

    try {
      recognition.start();
      clearTimeout(recognitionFallbackTimer);
      recognitionFallbackTimer = setTimeout(() => {
        if (state.listening) stopListening();
      }, 45000);
    } catch (error) {
      state.listening = false;
      updateListeningUI(false);
      showToast('Could not start live voice. Use a preset or type a correction.');
    }
  }

  function stopListening() {
    if (!state.listening) return;
    if (groq.active) {
      stopGroqListening();
      return;
    }
    if (state.simulated) {
      stopSimulatedListening();
      return;
    }
    state.listening = false;
    updateListeningUI(false);
    setText('captureTitle', 'Structuring your update…');
    setText('voicePrompt', 'Parsing attendance + safety');
    setText('voiceSubprompt', 'Keeping clear fields, flagging uncertainty');
    setText('transcriptLabel', 'PROCESSING / TRANSCRIPT READY');
    clearTimeout(recognitionFallbackTimer);
    if (recognition) {
      try { recognition.stop(); } catch (error) { /* noop */ }
    }
    recognitionFallbackTimer = setTimeout(() => {
      if (!state.processing) finishListening();
    }, 1200);
  }

  function finishListening() {
    if (state.processing) return;
    clearTimeout(recognitionFallbackTimer);
    const transcript = (state.liveFinal + ' ' + state.liveInterim).trim();
    if (!transcript) {
      state.listening = false;
      updateListeningUI(false);
      setText('captureTitle', 'Ready when you are');
      setText('transcriptText', 'No speech detected. Hold the mic again or try a preset.');
      showToast('No speech detected. Try again or use a preset.');
      return;
    }
    state.processing = true;
    state.listening = false;
    updateListeningUI(false);
    setText('captureTitle', 'Structuring your update…');
    setText('voicePrompt', 'Parsing attendance + safety');
    setText('voiceSubprompt', 'Keeping clear fields, flagging uncertainty');
    setText('transcriptLabel', 'PROCESSING / TRANSCRIPT READY');
    const confidence = state.liveConfidence.length
      ? state.liveConfidence.reduce((sum, value) => sum + value, 0) / state.liveConfidence.length
      : null;
    setTimeout(() => {
      state.processing = false;
      openDraft(transcript, { source: 'LIVE VOICE', asrConfidence: confidence });
    }, 520);
  }

  /* --------------------------------- browser speech running beside Groq */

  function webHeard() {
    return (web.final + ' ' + web.interim).trim();
  }

  function webConfidence() {
    return web.conf.length ? web.conf.reduce((sum, value) => sum + value, 0) / web.conf.length : null;
  }

  function killWeb() {
    const rec = web.rec;
    web.rec = null;
    web.keepAlive = false;
    web.ended = true;
    web.endWaiter = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try { rec.abort(); } catch (error) { /* noop */ }
    }
  }

  // Best-effort: if the browser refuses a second microphone consumer, Groq still works on its own.
  function startWebParallel() {
    killWeb();
    web.final = '';
    web.interim = '';
    web.conf = [];
    web.restarts = 0;
    if (!liveVoiceReady) return;
    let rec;
    try { rec = new SpeechRecognitionCtor(); } catch (error) { return; }
    rec.lang = state.language;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      if (web.rec !== rec) return;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = result[0] ? result[0].transcript : '';
        if (result.isFinal) {
          web.final = (web.final + ' ' + piece).trim();
          if (result[0] && typeof result[0].confidence === 'number' && result[0].confidence > 0) web.conf.push(result[0].confidence);
        } else {
          interim += ' ' + piece;
        }
      }
      web.interim = interim.trim();
      if (groq.active && state.listening) {
        const live = webHeard();
        if (live) setText('transcriptText', live);
      }
    };

    rec.onerror = (event) => {
      // Fatal errors: stop retrying. "no-speech" and "aborted" are normal while the key is held.
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported', 'network'].includes(event.error)) {
        web.keepAlive = false;
      }
    };

    rec.onend = () => {
      if (web.rec !== rec) return;
      // Chrome ends continuous recognition after a pause; restart it while the key is still held.
      if (web.keepAlive && web.restarts < 8) {
        web.restarts += 1;
        web.interim = '';
        try { rec.start(); return; } catch (error) { /* fall through */ }
      }
      web.keepAlive = false;
      web.ended = true;
      const waiter = web.endWaiter;
      web.endWaiter = null;
      if (waiter) waiter();
    };

    web.rec = rec;
    web.keepAlive = true;
    web.ended = false;
    try {
      rec.start();
    } catch (error) {
      web.rec = null;
      web.keepAlive = false;
      web.ended = true;
    }
  }

  function stopWebParallel() {
    web.keepAlive = false;
    if (web.rec) {
      try { web.rec.stop(); } catch (error) { /* noop */ }
    }
  }

  function waitWebEnd(ms) {
    return new Promise((resolve) => {
      if (!web.rec || web.ended) { resolve(); return; }
      const timer = setTimeout(() => { web.endWaiter = null; resolve(); }, ms);
      web.endWaiter = () => { clearTimeout(timer); resolve(); };
    });
  }

  /* ------------------------------------------------------- Groq voice path */

  function pickMime() {
    const options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    return options.find((type) => window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(type)) || '';
  }

  function groqLang() {
    const code = String(state.language || 'hi-IN').split('-')[0];
    return ['hi', 'en', 'mr', 'kn', 'bn', 'ta', 'te'].includes(code) ? code : '';
  }

  function knownNames() {
    return (currentSite().named || []).map((person) => person.name).filter(Boolean);
  }

  function vocabPrompt() {
    return 'Construction site attendance in Hindi and Hinglish: mason, helper, bar-bender, electrician, plumber, Block B, floor, scaffolding, wiring, chhutti pe hai, aaye hain. ' + knownNames().join(', ');
  }

  function releaseStream() {
    if (groq.stream) groq.stream.getTracks().forEach((track) => track.stop());
    groq.stream = null;
  }

  function groqIdle(message) {
    clearTimeout(groq.timer);
    killWeb();
    releaseStream();
    groq.recorder = null;
    groq.chunks = [];
    groq.active = false;
    groq.stopRequested = false;
    state.listening = false;
    updateListeningUI(false);
    setText('captureTitle', 'Ready when you are');
    setText('voicePrompt', 'Hold to speak naturally');
    setText('voiceSubprompt', IDLE_SUBPROMPT);
    setText('transcriptLabel', 'INTERIM TRANSCRIPT');
    setText('transcriptSource', sourceLabel());
    if (message) showToast(message);
  }

  async function startGroqListening(mode) {
    groq.mode = mode;
    groq.active = true;
    groq.stopRequested = false;
    groq.chunks = [];
    state.listening = true;
    updateListeningUI(true);
    const parallel = liveVoiceReady;
    setText('transcriptLabel', mode === 'command'
      ? 'LISTENING / VOICE COMMAND'
      : (parallel ? 'RECORDING / GROQ + LIVE PREVIEW' : 'RECORDING / GROQ WHISPER'));
    setText('transcriptSource', 'GROQ');
    setText('transcriptText', mode === 'command'
      ? 'Say “sahi hai” to save, “galat” to discard, or a correction…'
      : (parallel ? 'Recording… live preview appears as you speak' : 'Recording… release to transcribe'));
    try {
      groq.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (error) {
      groqIdle('Microphone permission is blocked. Allow mic access or use a preset.');
      return;
    }
    if (groq.stopRequested) { groqIdle(); return; }
    try {
      const mime = pickMime();
      groq.recorder = new MediaRecorder(groq.stream, mime ? { mimeType: mime } : undefined);
    } catch (error) {
      groqIdle('Could not start recording in this browser. Use a preset.');
      return;
    }
    groq.recorder.ondataavailable = (event) => { if (event.data && event.data.size) groq.chunks.push(event.data); };
    groq.recorder.onstop = onGroqRecorded;
    groq.startedAt = Date.now();
    groq.recorder.start();
    // Browser speech listens at the same time as the Groq recorder (live preview + backup).
    startWebParallel();
    clearTimeout(groq.timer);
    groq.timer = setTimeout(() => { if (state.listening) stopListening(); }, 45000);
  }

  function stopGroqListening() {
    clearTimeout(groq.timer);
    groq.stopRequested = true;
    state.listening = false;
    updateListeningUI(false);
    stopWebParallel();
    if (groq.recorder && groq.recorder.state === 'recording') {
      setText('captureTitle', 'Transcribing with Groq…');
      setText('voicePrompt', 'Whisper is writing it down');
      setText('voiceSubprompt', 'Usually under two seconds');
      setText('transcriptLabel', 'PROCESSING / GROQ WHISPER');
      groq.recorder.stop();
    }
    // If the mic permission prompt is still open, startGroqListening sees stopRequested and aborts.
  }

  function groqErrorMessage(error) {
    const map = {
      key_not_set: 'Groq key not set on the server.',
      groq_auth: 'The Groq key was rejected. Check GROQ_API_KEY.',
      groq_rate_limited: 'Groq rate limit hit. Wait a moment and try again.',
      slow_down: 'Too many requests. Wait a few seconds.',
      too_short: 'Too short — hold the mic while you speak.',
      groq_unreachable: 'Could not reach Groq.'
    };
    return map[error && error.message] || 'Groq voice failed.';
  }

  async function groqApi(path, init) {
    const response = await fetch(path, init);
    let body = null;
    try { body = await response.json(); } catch (error) { /* noop */ }
    if (!response.ok) throw new Error((body && body.error) || 'groq_error');
    return body;
  }

  async function onGroqRecorded() {
    const mode = groq.mode;
    const type = (groq.recorder && groq.recorder.mimeType) || 'audio/webm';
    const blob = new Blob(groq.chunks, { type });
    const elapsed = Date.now() - groq.startedAt;
    releaseStream();
    groq.recorder = null;
    groq.chunks = [];

    // Let the browser recogniser deliver its last final result, then keep what it heard.
    await waitWebEnd(700);
    const webText = webHeard();
    const webConf = webConfidence();
    killWeb();

    if (elapsed < 600 || blob.size < 1500) { groqIdle('Too short — hold the mic while you speak.'); return; }
    state.processing = true;

    let text = '';
    let source = 'GROQ WHISPER';
    let groqError = null;
    
    // If offline, queue the recording immediately
    if (!isOnline) {
      const blobUrl = URL.createObjectURL(blob);
      addToOfflineQueue(blobUrl, { mode, type, lang: groqLang(), vocab: vocabPrompt() });
      state.processing = false;
      groqIdle('Offline — recording queued for upload when online');
      return;
    }

    try {
      const heard = await groqApi('/api/transcribe?lang=' + encodeURIComponent(groqLang()) + '&prompt=' + encodeURIComponent(vocabPrompt()), {
        method: 'POST', headers: { 'Content-Type': type.split(';')[0] }, body: blob
      });
      text = String(heard.text || '').trim();
    } catch (error) {
      groqError = error;
    }

    // Groq failed or heard nothing: use what the browser recogniser caught in parallel.
    if (!text && webText) {
      text = webText;
      source = 'BROWSER VOICE';
      if (groqError) showToast(groqErrorMessage(groqError) + ' Using browser voice instead.');
    }
    if (!text) {
      // Queue for retry if it was a network error
      if (groqError && (groqError.message === 'groq_unreachable' || groqError.message === 'network')) {
        const blobUrl = URL.createObjectURL(blob);
        addToOfflineQueue(blobUrl, { mode, type, lang: groqLang(), vocab: vocabPrompt() });
      }
      state.processing = false;
      groqIdle(groqError ? groqErrorMessage(groqError) + ' Try again or use a preset.' : 'No speech detected. Try again or use a preset.');
      return;
    }

    setText('transcriptText', text);
    if (mode === 'command') {
      state.processing = false;
      groqIdle();
      handleVoiceCommand(text);
      return;
    }

    setText('voicePrompt', 'Cleaning up what you said');
    let refined = null;
    if (!groqError) {
      const alt = source === 'GROQ WHISPER' && webText && webText.trim() !== text ? webText : '';
      try {
        refined = await groqApi('/api/refine', { method: 'POST', body: JSON.stringify({ transcript: text, names: knownNames(), alt }) });
      } catch (error) { refined = null; } // local cleanup still runs inside openDraft
    }
    state.processing = false;
    groqIdle();
    openDraft(refined ? refined.clean : text, {
      source,
      raw: text,
      changes: refined ? refined.changes : [],
      refinedBy: refined ? 'groq' : 'local',
      asrConfidence: source === 'BROWSER VOICE' ? webConf : undefined,
      structured: refined ? refined.structured : null
    });
  }

  function handleVoiceCommand(text) {
    const intent = Cleanup ? Cleanup.intent(text) : null;
    if (intent === 'confirm') { saveDraft(); return; }
    if (intent === 'cancel') { closeDrawer(); showToast('Discarded — nothing was saved.'); return; }
    $('correctionInput').value = Cleanup ? Cleanup.clean(text).clean : text;
    applyCorrection();
  }

  function renderCleanup(raw, clean, notes, opts) {
    const box = $('cleanupDiff');
    if (!box) return;
    if (!Cleanup || String(raw).trim() === String(clean).trim()) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    const ops = Cleanup.diffWords(raw, clean);
    const heard = ops.filter((op) => op.t !== 'add').map((op) => (op.t === 'del' ? '<del>' + escapeHtml(op.w) + '</del>' : escapeHtml(op.w))).join(' ');
    const cleaned = ops.filter((op) => op.t !== 'del').map((op) => (op.t === 'add' ? '<ins>' + escapeHtml(op.w) + '</ins>' : escapeHtml(op.w))).join(' ');
    const chips = notes.slice(0, 6).map((note) => '<span class="cleanup-note">' + escapeHtml(note) + '</span>').join('');
    box.innerHTML = '<span class="eyebrow">CLEANED UP · ' + (opts.refinedBy === 'groq' ? 'GROQ LLM + ON-DEVICE' : 'ON-DEVICE') + '</span>'
      + '<div class="cleanup-row"><b>HEARD</b><p>' + heard + '</p></div>'
      + '<div class="cleanup-row"><b>CLEAN</b><p>' + cleaned + '</p></div>'
      + (chips ? '<div class="cleanup-notes">' + chips + '</div>' : '');
    box.hidden = false;
  }

  function startSimulatedListening() {
    const preset = PRESETS[state.selectedPreset] || PRESETS.clean;
    state.listening = true;
    state.simulated = true;
    state.simulatedWords = preset.transcript.split(/\s+/);
    state.simulatedIndex = 0;
    updateListeningUI(true);
    setText('transcriptLabel', 'DEMO VOICE / LIVE TOKENS');
    setText('transcriptSource', 'DEMO');
    setText('transcriptText', '');
    setText('voiceSubprompt', 'Demo voice · no microphone required');
    clearInterval(simulatedTimer);
    simulatedTimer = setInterval(() => {
      state.simulatedIndex = Math.min(state.simulatedIndex + 2, state.simulatedWords.length);
      setText('transcriptText', state.simulatedWords.slice(0, state.simulatedIndex).join(' '));
      if (state.simulatedIndex >= state.simulatedWords.length) clearInterval(simulatedTimer);
    }, 115);
  }

  function stopSimulatedListening() {
    clearInterval(simulatedTimer);
    const preset = PRESETS[state.selectedPreset] || PRESETS.clean;
    state.simulated = false;
    state.listening = false;
    state.processing = true;
    updateListeningUI(false);
    setText('captureTitle', 'Structuring your update…');
    setText('voicePrompt', 'Parsing attendance + safety');
    setText('voiceSubprompt', 'Keeping clear fields, flagging uncertainty');
    setText('transcriptLabel', 'PROCESSING / TRANSCRIPT READY');
    setText('transcriptText', preset.transcript);
    setTimeout(() => {
      state.processing = false;
      openDraft(preset.transcript, { source: 'DEMO PRESET' });
    }, 520);
  }

  function loadPreset(name) {
    if (!PRESETS[name]) return;
    if (state.listening) stopListening();
    clearTimeout(presetTimer);
    state.selectedPreset = name;
    setPresetActive(name);
    setText('transcriptText', PRESETS[name].transcript);
    setText('transcriptLabel', 'DEMO PRESET / READY');
    setText('transcriptSource', 'DEMO');
    setText('captureTitle', 'Structuring the preset…');
    setText('voicePrompt', 'Review the readback');
    setText('voiceSubprompt', 'Simulated input · no mic needed');
    presetTimer = setTimeout(() => {
      openDraft(PRESETS[name].transcript, { source: 'DEMO PRESET' });
    }, 420);
  }

  /* ----------------------------------------------------------------- draft */

  function openDraft(transcript, options) {
    const site = currentSite();
    const opts = options || {};
    const raw = opts.raw || transcript;
    const cleaned = Cleanup ? Cleanup.clean(transcript) : { clean: transcript, changes: [] };
    transcript = cleaned.clean;
    const notes = (opts.changes || []).concat(cleaned.changes.map((change) => change.type + ': ' + change.detail));
    const draft = Parser.parseTranscript(transcript, {
      context: siteContext(site),
      asrConfidence: opts.asrConfidence
    });
    draft.id = uid('draft');
    state.draft = draft;
    state.draftSource = opts.source || 'LIVE VOICE';
    state.draftTranscript = transcript;
    
    // Hydrate from structured data if available (from Groq refine)
    if (opts.structured) {
      hydrateDraftFromStructured(draft, opts.structured, site);
    }
    
    renderCleanup(raw, transcript, notes, opts);
    draftCounter += 1;
    applyDraftToUI(draft);
    openDrawer();
  }

  function hydrateDraftFromStructured(draft, structured, site) {
    if (!structured) return;
    
    // Apply headcounts to crew
    if (structured.headcounts && structured.headcounts.length) {
      for (const hc of structured.headcounts) {
        if (!hc.trade || !hc.count) continue;
        const roleDef = ROLE_DEFS.find((r) => r.key === hc.trade || r.aliases.some((a) => a.toLowerCase() === hc.trade.toLowerCase()));
        if (roleDef) {
          const existing = draft.crew.find((c) => c.role === roleDef.key);
          if (existing) {
            existing.count = hc.count;
          } else {
            draft.crew.push({ role: roleDef.key, label: roleDef.label, singular: roleDef.singular, count: hc.count });
          }
        }
      }
      draft.fields.crew = formatCrewText(draft.crew);
    }
    
    // Apply present_names to people
    if (structured.present_names && structured.present_names.length) {
      for (const name of structured.present_names) {
        const existing = draft.people.find((p) => p.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          existing.status = 'present';
        } else {
          draft.people.push({ name, status: 'present', uncertain: false });
        }
      }
    }
    
    // Apply absent_names to people
    if (structured.absent_names && structured.absent_names.length) {
      for (const name of structured.absent_names) {
        const existing = draft.people.find((p) => p.name.toLowerCase() === name.toLowerCase());
        if (existing) {
          existing.status = 'absent';
        } else {
          draft.people.push({ name, status: 'absent', uncertain: false });
        }
      }
    }
    
    // Apply pending to pending array
    if (structured.pending && structured.pending.length) {
      for (const p of structured.pending) {
        if (!draft.pending.some((item) => item.label.toLowerCase() === p.toLowerCase())) {
          draft.pending.push({ label: p, role: null, count: null });
        }
      }
      draft.fields.pending = formatPendingText(draft.pending);
    }
    
    // Apply safety_flags to safety array
    if (structured.safety_flags && structured.safety_flags.length) {
      for (const flag of structured.safety_flags) {
        if (!draft.safety.some((item) => item.label.toLowerCase() === flag.toLowerCase())) {
          draft.safety.push({ key: 'custom:' + flag.toLowerCase(), label: flag });
        }
      }
      draft.fields.safety = formatSafetyText(draft.safety);
    }
    
    // Apply low_confidence_terms to uncertain
    if (structured.low_confidence_terms && structured.low_confidence_terms.length) {
      for (const term of structured.low_confidence_terms) {
        draft.uncertain.push({ field: 'general', label: term, reason: 'Low confidence term from LLM: ' + term });
      }
    }
    
    // Recompute confidence and readback
    const hasAny = draft.crew.length || draft.people.length || draft.pending.length || draft.work || draft.safety.length;
    draft.confidence = draft.uncertain.length ? (draft.uncertain.length > 1 || !hasAny ? 'low' : 'medium') : (hasAny ? 'high' : 'low');
    draft.confidenceLabel = draft.confidence === 'high' ? 'HIGH CONFIDENCE' : draft.confidence === 'medium' ? 'REVIEW NEEDED' : 'LOW CONFIDENCE';
    draft.readback = generateReadback(draft.fields, draft.language, draft);
  }

  function openDrawer() {
    const drawer = $('confirmationDrawer');
    lastFocused = document.activeElement;
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      const panel = drawer.querySelector('.drawer-panel');
      if (panel) panel.focus({ preventScroll: true });
    }, 50);
    speakDraft();
  }

  function closeDrawer() {
    const drawer = $('confirmationDrawer');
    const wasOpen = drawer.classList.contains('open');
    const hadDraft = Boolean(state.draft);
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    clearTimeout(speakTimer);
    hideCorrection();
    stopCorrectionListening();
    if (synthSupported) window.speechSynthesis.cancel();
    if (wasOpen && hadDraft) {
      state.draft = null;
      state.processing = false;
      setText('captureTitle', 'Ready when you are');
      setText('voicePrompt', 'Hold to speak naturally');
      setText('voiceSubprompt', IDLE_SUBPROMPT);
      setText('transcriptLabel', 'DRAFT CLOSED / NOT SAVED');
      setText('transcriptSource', sourceLabel());
      setText('transcriptText', 'Draft closed — nothing was added to the daily log.');
      setPresetActive(null);
      state.selectedPreset = null;
    }
    if (lastFocused && typeof lastFocused.focus === 'function') {
      try { lastFocused.focus({ preventScroll: true }); } catch (error) { /* noop */ }
    }
  }

  function getDraftFields() {
    return {
      location: $('fieldLocation').value,
      crew: $('fieldCrew').value,
      people: $('fieldPeople').value,
      pending: $('fieldPending').value,
      work: $('fieldWork').value,
      safety: $('fieldSafety').value
    };
  }

  function setDraftFields(fields) {
    $('fieldLocation').value = fields.location || '';
    $('fieldCrew').value = fields.crew || '';
    $('fieldPeople').value = fields.people || '';
    $('fieldPending').value = fields.pending || '';
    $('fieldWork').value = fields.work || '';
    $('fieldSafety').value = fields.safety || '';
  }

  function applyDraftToUI(draft) {
    state.draft = draft;
    setDraftFields(draft.fields);
    setText('readbackText', draft.readback);
    setText('drawerTitle', draft.uncertain.length ? 'Ek quick check — sahi hai?' : 'Maine yeh suna — sahi hai?');
    setText('sourceBadge', state.draftSource || 'LIVE VOICE');
    setText('languageBadge', LANGUAGE_LABELS[draft.language] || 'HINGLISH');
    updateDraftChrome(draft);
    renderCorrectionExamples();
  }

  function updateDraftChrome(draft) {
    const confidencePill = $('confidencePill');
    confidencePill.textContent = draft.confidenceLabel || 'HIGH CONFIDENCE';
    confidencePill.classList.toggle('uncertain', draft.confidence !== 'high');
    confidencePill.classList.toggle('medium', draft.confidence === 'medium');
    confidencePill.classList.toggle('low', draft.confidence === 'low');

    const uncertainFields = new Set((draft.uncertain || []).map((item) => item.field));
    $$('.summary-field').forEach((field) => {
      const key = field.dataset.fieldWrap;
      field.classList.toggle('uncertain', uncertainFields.has(key));
    });

    const alert = $('uncertaintyAlert');
    if (draft.uncertain && draft.uncertain.length) {
      alert.classList.add('show');
      const labels = draft.uncertain.map((item) => item.label).filter(Boolean);
      const text = draft.uncertain.length === 1
        ? draft.uncertain[0].reason
        : `${draft.uncertain.length} fields need a quick check: ${labels.join(', ')}. ${draft.uncertain[0].reason}`;
      setText('uncertaintyText', text);
      setText('drawerTitle', 'Ek quick check — sahi hai?');
    } else {
      alert.classList.remove('show');
      setText('drawerTitle', 'Maine yeh suna — sahi hai?');
    }

    setText('readbackText', draft.readback);
    renderChips(draft.fields);
    renderRosterCheck(draft);
  }

  function renderChips(fields) {
    const parsed = Parser.parseFields(fields, siteContext(currentSite()), state.draft ? state.draft.transcript : '');
    const chip = (text, muted) => `<span class="field-chip ${muted ? 'muted' : ''}">${escapeHtml(text)}</span>`;
    const locationParts = [
      parsed.location.site,
      'Block ' + parsed.location.block,
      floorLabel(parsed.location.floor)
    ];
    $('chipsLocation').innerHTML = locationParts.map((part) => chip(part)).join('');
    $('chipsCrew').innerHTML = parsed.crew.length
      ? parsed.crew.map((item) => chip(item.count + ' ' + String(item.label || item.role).toLowerCase())).join('')
      : (fields.crew.trim() ? chip('No count detected', true) : '');
    $('chipsPeople').innerHTML = parsed.people.length
      ? parsed.people.map((person) => chip(person.name + ' · ' + person.status)).join('')
      : (fields.people.trim() ? chip('No name + status detected', true) : '');
    $('chipsPending').innerHTML = parsed.pending.length
      ? parsed.pending.map((item) => chip(item.label + (item.count ? ' · ' + item.count : ''))).join('')
      : (fields.pending.trim() ? chip('Pending label only', true) : '');
    $('chipsWork').innerHTML = fields.work.trim() ? chip('Note added') : '';
    $('chipsSafety').innerHTML = parsed.safety.length
      ? parsed.safety.map((item) => chip(item.label)).join('')
      : (fields.safety.trim() ? chip('Custom safety item', true) : '');
  }

  function renderRosterCheck(draft) {
    const section = $('rosterCheckSection');
    const toggle = $('rosterCheckToggle');
    const panel = $('rosterCheckPanel');
    const list = $('rosterCheckList');
    const summary = $('rosterCheckSummary');
    const costEl = $('rosterCheckCost');
    
    if (!section || !toggle || !panel || !list || !summary || !costEl) return;
    
    const site = currentSite();
    if (!site.workers || !site.workers.length) {
      section.hidden = true;
      return;
    }
    
    section.hidden = false;
    
    // Build worker list grouped by trade
    const workersByTrade = {};
    for (const worker of site.workers) {
      if (!workersByTrade[worker.trade]) workersByTrade[worker.trade] = [];
      workersByTrade[worker.trade].push(worker);
    }
    
    const tradeOrder = ['mason', 'helper', 'bar-bender', 'electrician', 'plumber', 'carpenter', 'painter', 'fitter', 'welder', 'driver', 'operator', 'security', 'supervisor'];
    const sortedTrades = Object.keys(workersByTrade).sort((a, b) => {
      const ai = tradeOrder.indexOf(a);
      const bi = tradeOrder.indexOf(b);
      if (ai !== -1 && bi !== -1) return ai - bi;
      if (ai !== -1) return -1;
      if (bi !== -1) return 1;
      return a.localeCompare(b);
    });
    
    let html = '';
    for (const trade of sortedTrades) {
      const workers = workersByTrade[trade];
      const roleDef = ROLE_DEFS.find((r) => r.key === trade);
      const tradeLabel = roleDef ? roleDef.label : trade;
      html += `<div class="roster-check-trade"><strong>${escapeHtml(tradeLabel)}</strong>`;
      for (const worker of workers) {
        const checked = worker.status === 'present';
        html += `<label class="roster-check-row">
          <input type="checkbox" data-worker-id="${escapeHtml(worker.id)}" ${checked ? 'checked' : ''}>
          <span class="roster-check-name">${escapeHtml(worker.name)}</span>
          <span class="roster-check-rate">₹${Number(worker.dailyRate).toLocaleString('en-IN')}</span>
        </label>`;
      }
      html += '</div>';
    }
    list.innerHTML = html;
    
    // Update summary and cost
    const presentCount = site.workers.filter((w) => w.status === 'present').length;
    const totalCost = computeLabourCost(site);
    summary.textContent = `${presentCount} / ${site.workers.length} workers present`;
    costEl.textContent = `Est. ₹${totalCost.toLocaleString('en-IN')}/day`;
    
    // Toggle handler
    toggle.onclick = () => {
      const expanded = toggle.getAttribute('aria-expanded') === 'true';
      toggle.setAttribute('aria-expanded', String(!expanded));
      panel.hidden = expanded;
      toggle.querySelector('.roster-check-chevron').textContent = expanded ? '▼' : '▲';
    };
    
    // Checkbox handlers
    list.onchange = (event) => {
      const input = event.target.closest('input[data-worker-id]');
      if (!input) return;
      const workerId = input.dataset.workerId;
      const worker = site.workers.find((w) => w.id === workerId);
      if (worker) {
        worker.status = input.checked ? 'present' : 'absent';
        // Update summary and cost live
        const newPresentCount = site.workers.filter((w) => w.status === 'present').length;
        const newTotalCost = computeLabourCost(site);
        summary.textContent = `${newPresentCount} / ${site.workers.length} workers present`;
        costEl.textContent = `Est. ₹${newTotalCost.toLocaleString('en-IN')}/day`;
        // Also update the main stats
        renderCostStrip();
        renderStats();
      }
    };
  }

  function refreshDraftFromFields(editedField) {
    if (!state.draft) return;
    const fields = getDraftFields();
    state.draft.fields = fields;
    const parsed = Parser.parseFields(fields, siteContext(currentSite()), state.draft.transcript);
    state.draft.crew = parsed.crew;
    state.draft.people = parsed.people;
    state.draft.pending = parsed.pending;
    state.draft.safety = parsed.safety;
    state.draft.work = fields.work;
    state.draft.location = parsed.location;
    state.draft.structured = parsed;
    state.draft.language = Parser.detectLanguage(fields.crew + ' ' + fields.people + ' ' + fields.work + ' ' + fields.safety) || state.draft.language;

    const remaining = (state.draft.uncertain || []).filter((item) => item.field !== editedField && item.field !== 'general');
    const merged = [...remaining, ...parsed.uncertain];
    const seen = new Set();
    state.draft.uncertain = merged.filter((item) => {
      if (seen.has(item.field)) return false;
      seen.add(item.field);
      return true;
    });
    state.draft.confidence = state.draft.uncertain.length ? (state.draft.uncertain.length > 1 ? 'low' : 'medium') : 'high';
    state.draft.confidenceLabel = state.draft.confidence === 'high' ? 'HIGH CONFIDENCE' : state.draft.confidence === 'medium' ? 'REVIEW NEEDED' : 'LOW CONFIDENCE';
    state.draft.readback = Parser.generateReadback(fields, state.draft.language, parsed);
    state.draftSource = 'EDITED DRAFT';
    setText('sourceBadge', state.draftSource);
    setText('languageBadge', LANGUAGE_LABELS[state.draft.language] || 'HINGLISH');
    updateDraftChrome(state.draft);
  }

  function renderCorrectionExamples() {
    const fieldHints = new Map((state.draft?.uncertain || []).map((item) => [item.field, item.label]));
    const examples = [];
    if (fieldHints.has('people') || !fieldHints.size) examples.push('Shekhar present');
    if (fieldHints.has('crew') || !fieldHints.size) examples.push('12 mason');
    if (fieldHints.has('pending') || !fieldHints.size) examples.push('electrical 6 aaye');
    if (fieldHints.has('safety') || !fieldHints.size) examples.push('scaffolding check');
    if (fieldHints.has('work') || !fieldHints.size) examples.push('east side wiring');
    if (fieldHints.has('location') || !fieldHints.size) examples.push('block c floor 2');
    $('correctionExamples').innerHTML = [...new Set(examples)].slice(0, 5).map((text) => `<button type="button" data-correction="${escapeHtml(text)}">${escapeHtml(text)}</button>`).join('');
  }

  function hideCorrection() {
    $('correctionBar').hidden = true;
    $('correctionInput').value = '';
    stopCorrectionListening();
  }

  function openCorrection(preferredField) {
    if (!state.draft) return;
    $('correctionBar').hidden = false;
    renderCorrectionExamples();
    const input = $('correctionInput');
    const hints = {
      people: 'Shekhar present',
      crew: '12 mason',
      pending: 'electrical 6 aaye',
      safety: 'scaffolding check',
      work: 'east side wiring',
      location: 'block c floor 2'
    };
    input.placeholder = 'e.g. ' + (hints[preferredField] || 'Shekhar present');
    setTimeout(() => {
      input.focus();
      input.select();
    }, 40);
  }

  function applyCorrection() {
    if (!state.draft) return;
    const text = $('correctionInput').value.trim();
    if (!text) {
      showToast('Say or type a correction first.');
      $('correctionInput').focus();
      return;
    }
    const result = Parser.mergeCorrection(state.draft, text, siteContext(currentSite()));
    if (!result.changed) {
      showToast(result.message || 'No field changed. Try “Shekhar present” or “12 mason”.');
      return;
    }
    state.draft = result.draft;
    state.draftSource = 'TARGETED FIX';
    applyDraftToUI(state.draft);
    hideCorrection();
    showToast('Correction applied — other fields were preserved.');
    speakDraft();
  }

  function startCorrectionListening() {
    if (useGroq()) {
      if (groq.active && groq.mode === 'command') stopListening();
      else if (!groq.active && !state.processing) startGroqListening('command');
      return;
    }
    if (!liveVoiceReady) {
      showToast('Live correction needs Chrome/Edge on localhost or HTTPS. Type it instead.');
      $('correctionInput').focus();
      return;
    }
    if (correctionRecognition) {
      stopCorrectionListening();
      return;
    }
    correctionRecognition = new SpeechRecognitionCtor();
    correctionRecognition.lang = state.language;
    correctionRecognition.continuous = false;
    correctionRecognition.interimResults = true;
    correctionRecognition.maxAlternatives = 1;
    $('correctionMic').classList.add('listening');
    $('correctionMic').setAttribute('aria-pressed', 'true');
    $('correctionInput').value = '';
    correctionRecognition.onresult = (event) => {
      let text = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        text += ' ' + event.results[i][0].transcript;
      }
      $('correctionInput').value = text.trim();
    };
    correctionRecognition.onerror = (event) => {
      if (event.error !== 'aborted') showToast('Correction voice stopped. Type the correction instead.');
      stopCorrectionListening();
    };
    correctionRecognition.onend = () => stopCorrectionListening();
    try {
      correctionRecognition.start();
    } catch (error) {
      stopCorrectionListening();
      showToast('Could not start correction voice. Type it instead.');
    }
  }

  function stopCorrectionListening() {
    if (correctionRecognition) {
      try { correctionRecognition.stop(); } catch (error) { /* noop */ }
      correctionRecognition = null;
    }
    $('correctionMic').classList.remove('listening');
    $('correctionMic').setAttribute('aria-pressed', 'false');
  }

  function quickEdit() {
    if (!state.draft) return;
    $('summaryCard').classList.add('editing');
    const firstUncertain = state.draft.uncertain && state.draft.uncertain[0] ? state.draft.uncertain[0].field : 'crew';
    const input = document.querySelector(`[data-field="${firstUncertain}"]`) || $('fieldCrew');
    if (input) {
      input.focus();
      input.select();
    }
    setTimeout(() => $('summaryCard').classList.remove('editing'), 1200);
    showToast('Fields are editable — tap any value');
  }

  /* ------------------------------------------------------------------ save */

  function mergePending(site, draft) {
    const presentRoles = new Set((draft.crew || []).map((item) => item.role));
    const presentNames = new Set((draft.people || []).filter((person) => person.status !== 'pending').map((person) => person.name.toLowerCase()));
    const next = site.pending.filter((item) => {
      if (item.role && presentRoles.has(item.role) && !(draft.pending || []).some((pending) => pending.role === item.role)) return false;
      if (presentNames.has(String(item.label).toLowerCase())) return false;
      return true;
    });
    for (const item of draft.pending || []) {
      const existing = next.find((pending) => (item.role && pending.role === item.role) || String(pending.label).toLowerCase() === String(item.label).toLowerCase());
      if (existing) {
        if (item.count != null) existing.count = item.count;
      } else {
        next.push({ label: item.label, role: item.role || null, count: item.count == null ? null : item.count });
      }
    }
    site.pending = next;
  }

  function applyDraftToSite(site, draft, fields) {
    for (const item of draft.crew || []) {
      const existing = site.roster.find((row) => row.role === item.role);
      if (existing) {
        existing.count = item.count;
        existing.label = item.label || existing.label;
      } else {
        site.roster.push({ role: item.role, label: item.label || item.role, count: item.count });
      }
    }
    for (const person of draft.people || []) {
      const existing = site.named.find((row) => row.name.toLowerCase() === person.name.toLowerCase());
      if (existing) existing.status = person.status;
      else site.named.push({ name: person.name, status: person.status });
    }
    mergePending(site, draft);
    for (const item of draft.safety || []) {
      const existing = site.safety.find((row) => row.id === item.key || row.label === item.label);
      if (existing) {
        existing.done = false;
        existing.detail = existing.detail || fields.location;
      } else {
        site.safety.push({ id: item.key || uid('check'), label: item.label, detail: fields.location, done: false });
      }
    }
  }

  function makeLogTitle(draft) {
    if (draft.crew.length && draft.people.length) return 'Hazri + worker status confirmed';
    if (draft.crew.length) return 'Crew count confirmed';
    if (draft.safety.length && !draft.work) return 'Safety check queued';
    if (draft.work) return 'Work note added';
    if (draft.people.length) return 'Worker status updated';
    return 'Voice update confirmed';
  }

  function makeLogDetail(fields, draft) {
    const parts = [fields.location];
    if (fields.crew) parts.push(fields.crew);
    if (fields.people) parts.push(fields.people);
    if (fields.pending) parts.push(fields.pending + ' pending');
    if (fields.work) parts.push(fields.work);
    if (fields.safety) parts.push('Safety: ' + fields.safety);
    return parts.filter(Boolean).join(' · ');
  }

  function saveDraft() {
    if (!state.draft) return;
    const fields = getDraftFields();
    if (!fields.location.trim()) {
      showToast('Location is required before saving.');
      $('fieldLocation').focus();
      return;
    }
    if (![fields.crew, fields.people, fields.pending, fields.work, fields.safety].some((value) => value.trim())) {
      showToast('Add at least one crew, person, work or safety detail.');
      $('fieldCrew').focus();
      return;
    }
    const site = currentSite();
    const draft = Parser.parseFields(fields, siteContext(site), state.draft.transcript);
    draft.language = state.draft.language;
    draft.readback = Parser.generateReadback(fields, draft.language, draft);
    draft.uncertain = [...(state.draft.uncertain || []), ...(draft.uncertain || [])].filter((item, index, arr) => arr.findIndex((other) => other.field === item.field) === index);

    applyDraftToSite(site, draft, fields);
    const tags = [];
    if (draft.crew.length) tags.push(draft.crew.reduce((sum, item) => sum + item.count, 0) + ' crew');
    if (site.pending.length) tags.push(pendingTotal(site) + ' pending');
    if (draft.safety.length) tags.push(draft.safety.length + ' safety');
    if (draft.uncertain.length) tags.push('reviewed');
    tags.push('voice saved');

    site.logs.push(logEntry({
      time: formatTime(),
      type: draft.safety.length && !draft.crew.length && !draft.people.length ? 'safety' : 'attendance',
      title: makeLogTitle(draft),
      detail: makeLogDetail(fields, draft),
      tags,
      status: draft.safety.length ? 'pending' : 'saved',
      source: state.draftSource,
      language: draft.language,
      uncertain: draft.uncertain.length
    }));

    saveState();
    renderAll();
    closeDrawer();
    state.draft = null;
    state.processing = false;
    setText('captureTitle', 'Ready for the next update');
    setText('voicePrompt', 'Hold to speak naturally');
    setText('voiceSubprompt', IDLE_SUBPROMPT);
    setText('transcriptLabel', 'LAST SAVED UPDATE');
    setText('transcriptSource', 'SAVED');
    setText('transcriptText', 'Saved to the daily log. Hold the mic for the next update.');
    setPresetActive(null);
    showToast('Saved to today’s Hazri & Safety Log');
    speak('Saved. ' + crewTotal(site) + ' crew on site, ' + openChecks(site) + ' safety checks open.', speechLangFor({ language: draft.language }));
  }

  /* ---------------------------------------------------------------- export */

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type: type || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function csvCell(value) {
    return '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"';
  }

  function exportCsv() {
    const site = currentSite();
    const rows = [['date', 'time', 'type', 'title', 'detail', 'tags', 'status', 'source', 'language', 'uncertain_fields']];
    for (const entry of site.logs) {
      rows.push([entry.day || todayKey(), entry.time, entry.type, entry.title, entry.detail, (entry.tags || []).join(' | '), entry.status, entry.source || '', entry.language || '', entry.uncertain || 0]);
    }
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
    downloadFile('hazri-' + site.id + '-' + todayKey() + '.csv', csv, 'text/csv;charset=utf-8');
    showToast('CSV downloaded for payroll review');
  }

  function exportJson() {
    const site = currentSite();
    const payload = {
      exportedAt: new Date().toISOString(),
      site: { name: site.name, block: site.block, floor: site.floor, shift: site.shift },
      crewOnSite: crewTotal(site),
      pending: site.pending,
      safety: site.safety,
      roster: site.roster,
      namedWorkers: site.named,
      logs: site.logs
    };
    downloadFile('hazri-' + site.id + '-' + todayKey() + '.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    showToast('Structured JSON downloaded');
  }

  /* --------------------------------------------------------------- modals */

  function openModal(id) {
    const modal = $(id);
    if (!modal) return;
    lastFocused = document.activeElement;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      const panel = modal.querySelector('.info-panel, .help-panel');
      if (panel) panel.focus({ preventScroll: true });
    }, 40);
  }

  function closeModal(id) {
    const modal = $(id);
    if (!modal) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    if (lastFocused && typeof lastFocused.focus === 'function') {
      try { lastFocused.focus({ preventScroll: true }); } catch (error) { /* noop */ }
    }
  }

  function closeAllModals() {
    $$('.info-modal.open, .help-modal.open').forEach((modal) => {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
    });
  }

  function openCrewModal() {
    const site = currentSite();
    const present = site.named.filter((person) => person.status === 'present').length;
    const absent = site.named.filter((person) => person.status === 'absent').length;
    const pending = site.named.filter((person) => person.status === 'pending').length;
    const rosterRows = site.roster.map((item) => `<div class="named-row"><span>${escapeHtml(item.label)}</span><strong>${pad(item.count)}</strong></div>`).join('');
    const namedRows = site.named.length
      ? site.named.map((person) => `<div class="named-row"><span>${escapeHtml(person.name)}</span><span class="status-pill ${escapeHtml(person.status)}">${escapeHtml(person.status)}</span></div>`).join('')
      : '<div class="named-row"><span>No named worker updates yet.</span></div>';
    const pendingRows = site.pending.length
      ? site.pending.map((item) => `<div class="named-row"><span>${escapeHtml(item.label)}</span><small>${item.count == null ? 'count not set' : item.count + ' expected'}</small></div>`).join('')
      : '<div class="named-row"><span>No pending arrivals.</span></div>';
    $('crewModalBody').innerHTML = `
      <div class="crew-modal-section">
        <div class="crew-modal-grid">
          <div class="crew-modal-stat"><strong>${crewTotal(site)}</strong><span>on site</span></div>
          <div class="crew-modal-stat"><strong>${present}</strong><span>named present</span></div>
          <div class="crew-modal-stat"><strong>${absent + pending}</strong><span>absent / pending</span></div>
        </div>
      </div>
      <div class="crew-modal-section"><h3>Crew by trade</h3>${rosterRows}</div>
      <div class="crew-modal-section"><h3>Named worker status</h3><div class="named-list">${namedRows}</div></div>
      <div class="crew-modal-section"><h3>Pending arrival</h3><div class="named-list">${pendingRows}</div></div>`;
    openModal('crewModal');
  }

  function buildHandoffText() {
    const site = currentSite();
    const lines = [];
    lines.push('HAZRI HANDOFF — ' + site.name + ' · Block ' + site.block + ' · ' + floorLabel(site.floor));
    lines.push('Date: ' + formatLongDate() + ' | Shift: ' + site.shift.start + '–' + site.shift.end);
    lines.push('Crew on site: ' + crewTotal(site));
    lines.push('Pending arrival: ' + pendingTotal(site) + (site.pending.length ? ' (' + site.pending.map((item) => item.label).join(', ') + ')' : ''));
    lines.push('Open safety checks: ' + openChecks(site));
    lines.push('');
    lines.push('CREW BY TRADE');
    for (const item of site.roster) lines.push('- ' + item.label + ': ' + item.count);
    lines.push('');
    lines.push('NAMED WORKER STATUS');
    if (site.named.length) {
      for (const person of site.named) lines.push('- ' + person.name + ': ' + person.status);
    } else {
      lines.push('- No named worker updates.');
    }
    lines.push('');
    lines.push('SAFETY QUEUE');
    if (site.safety.length) {
      for (const item of site.safety) lines.push('- [' + (item.done ? 'x' : ' ') + '] ' + item.label + (item.detail ? ' — ' + item.detail : ''));
    } else {
      lines.push('- No checks queued.');
    }
    lines.push('');
    lines.push('TODAY\'S LOG');
    if (site.logs.length) {
      for (const entry of site.logs) {
        lines.push(entry.time + ' · ' + entry.title);
        lines.push('  ' + entry.detail);
      }
    } else {
      lines.push('- No entries yet.');
    }
    lines.push('');
    lines.push('Generated by Hazri prototype · voice-first site ledger');
    return lines.join('\n');
  }

  function openHandoffModal() {
    const text = buildHandoffText();
    state.handoffText = text;
    $('handoffBody').textContent = text;
    openModal('handoffModal');
  }

  async function copyHandoff() {
    const text = state.handoffText || buildHandoffText();
    try {
      await navigator.clipboard.writeText(text);
      showToast('Handoff copied to clipboard');
    } catch (error) {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try { document.execCommand('copy'); showToast('Handoff copied to clipboard'); }
      catch (copyError) { showToast('Copy failed — select the text and copy manually.'); }
      area.remove();
    }
  }

  /* ---------------------------------------------------------------- menus */

  function closeMenus() {
    ['siteMenu', 'exportMenu', 'filterMenu'].forEach((id) => {
      const menu = $(id);
      if (menu) menu.hidden = true;
    });
    $('siteSelector').setAttribute('aria-expanded', 'false');
    $('exportButton').setAttribute('aria-expanded', 'false');
    $('filterButton').setAttribute('aria-expanded', 'false');
  }

  function toggleMenu(menuId, buttonId) {
    const menu = $(menuId);
    const button = $(buttonId);
    const willOpen = menu.hidden;
    closeMenus();
    if (willOpen) {
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
    }
  }

  function setFilter(filter) {
    state.filter = filter;
    saveState();
    renderLogs();
    closeMenus();
  }

  function switchSite(id) {
    if (!state.sites[id] || id === state.activeSiteId) {
      closeMenus();
      return;
    }
    if ($('confirmationDrawer').classList.contains('open')) closeDrawer();
    state.activeSiteId = id;
    state.filter = 'all';
    saveState();
    renderAll();
    closeMenus();
    resetCapture();
    showToast('Switched to ' + state.sites[id].name);
  }

  function resetCapture() {
    setText('captureTitle', 'Ready when you are');
    setText('voicePrompt', 'Hold to speak naturally');
    setText('voiceSubprompt', IDLE_SUBPROMPT);
    setText('transcriptLabel', 'INTERIM TRANSCRIPT');
    setText('transcriptSource', sourceLabel());
    setText('transcriptText', 'Your words will appear here as you speak...');
    setPresetActive(null);
    state.selectedPreset = null;
    state.draft = null;
  }

  function resetDemoData() {
    if (!window.confirm('Reset all demo sites, logs, crew counts and safety checks?')) return;
    try { localStorage.removeItem(STORAGE_KEY); } catch (error) { /* noop */ }
    state = createDefaultState();
    saveState();
    closeDrawer();
    closeAllModals();
    renderAll();
    resetCapture();
    setPresetActive('clean');
    state.selectedPreset = 'clean';
    setText('transcriptText', PRESETS.clean.transcript);
    setText('transcriptLabel', 'DEMO PRESET / READY');
    setText('transcriptSource', 'DEMO');
    showToast('Demo data reset');
  }

  /* ---------------------------------------------------------------- focus */

  function activePanel() {
    const drawer = $('confirmationDrawer');
    if (drawer.classList.contains('open')) return drawer.querySelector('.drawer-panel');
    const help = $('helpModal');
    if (help.classList.contains('open')) return help.querySelector('.help-panel');
    const info = document.querySelector('.info-modal.open .info-panel');
    return info || null;
  }

  function trapFocus(event) {
    if (event.key !== 'Tab') return;
    const panel = activePanel();
    if (!panel) return;
    const focusable = Array.from(panel.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])'))
      .filter((node) => !node.disabled && node.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /* --------------------------------------------------------------- events */

  function bindEvents() {
    const mic = $('micButton');
    // Hold-to-talk on touch: stop the long-press menu and text selection from interrupting the hold.
    mic.addEventListener('contextmenu', (event) => event.preventDefault());
    mic.style.touchAction = 'none';
    mic.style.webkitUserSelect = 'none';
    mic.style.userSelect = 'none';

    mic.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      startListening();
    });
    window.addEventListener('pointerup', () => { if (state.listening) stopListening(); });
    window.addEventListener('pointercancel', () => { if (state.listening) stopListening(); });
    window.addEventListener('blur', () => { if (state.listening) stopListening(); });
    mic.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        // Always cancel the default, including auto-repeat while the key is held.
        event.preventDefault();
        if (!event.repeat) startListening();
      }
    });
    mic.addEventListener('keyup', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        stopListening();
      }
    });

    $$('.preset-button').forEach((button) => button.addEventListener('click', () => loadPreset(button.dataset.preset)));
    $('languageSelect').addEventListener('change', (event) => {
      state.language = event.target.value;
      saveState();
      if (state.listening) stopListening();
      showToast('Recognition language updated');
    });
    $('soundToggle').addEventListener('click', toggleSound);

    $('siteSelector').addEventListener('click', (event) => {
      event.stopPropagation();
      toggleMenu('siteMenu', 'siteSelector');
    });
    $('siteMenuList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-site-id]');
      if (button) switchSite(button.dataset.siteId);
    });
    $('resetDemoMenu').addEventListener('click', resetDemoData);

    $('exportButton').addEventListener('click', (event) => {
      event.stopPropagation();
      toggleMenu('exportMenu', 'exportButton');
    });
    $('exportCsv').addEventListener('click', () => { exportCsv(); closeMenus(); });
    $('exportJson').addEventListener('click', () => { exportJson(); closeMenus(); });
    $('filterButton').addEventListener('click', (event) => {
      event.stopPropagation();
      toggleMenu('filterMenu', 'filterButton');
    });
    $('filterMenu').addEventListener('click', (event) => {
      const button = event.target.closest('[data-filter]');
      if (button) setFilter(button.dataset.filter);
    });

    $('checkList').addEventListener('change', (event) => {
      const input = event.target.closest('input[data-check-id]');
      if (!input) return;
      const item = currentSite().safety.find((check) => check.id === input.dataset.checkId);
      if (item) item.done = input.checked;
      saveState();
      renderStats();
      const checks = openChecks(currentSite());
      setText('queueCount', pad(checks));
      const button = $('checkAllButton');
      button.disabled = checks === 0;
      button.innerHTML = checks === 0 ? 'All checks complete <span>✓</span>' : 'Mark all done <span>✓</span>';
      showToast(input.checked ? 'Safety check closed' : 'Safety check reopened');
    });
    $('checkAllButton').addEventListener('click', () => {
      const site = currentSite();
      if (!openChecks(site)) return;
      site.safety.forEach((item) => { item.done = true; });
      saveState();
      renderStats();
      renderChecks();
      showToast('All safety checks marked complete');
    });

    $('crewDetailButton').addEventListener('click', openCrewModal);
    $('handoffButton').addEventListener('click', openHandoffModal);
    $('copyHandoff').addEventListener('click', copyHandoff);
    $('downloadHandoff').addEventListener('click', () => {
      downloadFile('hazri-handoff-' + currentSite().id + '-' + todayKey() + '.txt', state.handoffText || buildHandoffText());
      showToast('Handoff downloaded');
    });

    $('saveButton').addEventListener('click', saveDraft);
    $('queueRetryBtn').addEventListener('click', () => {
      if (isOnline) {
        processOfflineQueue();
      } else {
        showToast('Still offline — will retry when online');
      }
    });
    $('voiceFixButton').addEventListener('click', () => openCorrection((state.draft?.uncertain || [])[0]?.field));
    $('alertFix').addEventListener('click', () => openCorrection((state.draft?.uncertain || [])[0]?.field));
    $('quickEditButton').addEventListener('click', quickEdit);
    $('speakReadback').addEventListener('click', () => {
      if (synthSupported && state.draft) {
        window.speechSynthesis.cancel();
        speak(state.draft.readback, speechLangFor(state.draft));
      } else {
        showToast('Spoken readback is not available in this browser.');
      }
    });

    $('closeDrawer').addEventListener('click', closeDrawer);
    $('drawerBackdrop').addEventListener('click', closeDrawer);
    $('closeCorrection').addEventListener('click', hideCorrection);
    $('correctionApply').addEventListener('click', applyCorrection);
    $('correctionInput').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        applyCorrection();
      }
    });
    $('correctionMic').addEventListener('click', startCorrectionListening);
    $('correctionExamples').addEventListener('click', (event) => {
      const button = event.target.closest('[data-correction]');
      if (!button) return;
      $('correctionInput').value = button.dataset.correction;
      applyCorrection();
    });

    $('summaryCard').addEventListener('input', (event) => {
      const field = event.target.dataset.field;
      if (!field) return;
      refreshDraftFromFields(field);
    });

    // Hold SPACE anywhere (outside form controls) to talk. With the readback open it becomes a voice command.
    // A held key fires repeated keydown events; every one of them must be cancelled, otherwise the
    // browser's default "Space = page down" runs and the page jumps to the bottom.
    let spaceHeld = false;
    const inControl = (el) => el && el.closest && el.closest('input, textarea, select, button, a, [contenteditable="true"]');
    const modalOpen = () => Boolean(document.querySelector('.info-modal.open, .help-modal.open'));
    document.addEventListener('keydown', (event) => {
      if (event.code !== 'Space' || inControl(event.target) || modalOpen()) return;
      const drawerOpen = $('confirmationDrawer').classList.contains('open');
      if (drawerOpen && !useGroq()) return; // let the open drawer scroll normally
      event.preventDefault();
      if (event.repeat || spaceHeld || state.listening || state.processing || groq.active) return;
      spaceHeld = true;
      if (drawerOpen) startGroqListening('command');
      else startListening();
    }, { passive: false });
    document.addEventListener('keyup', (event) => {
      if (event.code !== 'Space') return;
      if (!inControl(event.target) && !modalOpen()) event.preventDefault();
      if (!spaceHeld) return;
      spaceHeld = false;
      if (state.listening) stopListening();
    }, { passive: false });
    window.addEventListener('blur', () => { spaceHeld = false; });

    $('helpButton').addEventListener('click', () => openModal('helpModal'));
    $('closeHelpCta').addEventListener('click', () => closeModal('helpModal'));
    $('resetDemoButton').addEventListener('click', resetDemoData);
    $$('[data-close-modal]').forEach((node) => node.addEventListener('click', () => closeModal(node.dataset.closeModal)));

    document.addEventListener('click', (event) => {
      if (!event.target.closest('.menu-anchor') && !event.target.closest('.site-selector-wrap')) closeMenus();
    });
    document.addEventListener('keydown', (event) => {
      trapFocus(event);
      if (event.key === 'Escape') {
        if (!$('correctionBar').hidden) {
          hideCorrection();
          return;
        }
        if ($('confirmationDrawer').classList.contains('open')) {
          closeDrawer();
          return;
        }
        const openInfo = document.querySelector('.info-modal.open');
        if (openInfo) { closeModal(openInfo.id); return; }
        if ($('helpModal').classList.contains('open')) { closeModal('helpModal'); return; }
        closeMenus();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'e' && $('confirmationDrawer').classList.contains('open')) {
        event.preventDefault();
        quickEdit();
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && $('confirmationDrawer').classList.contains('open')) {
        event.preventDefault();
        saveDraft();
      }
    });
  }

  /* ----------------------------------------------------------------- init */

  function init() {
    if (!Parser) {
      document.body.innerHTML = '<div class="noscript-note">Hazri could not load its parser. Check that parser.js is present.</div>';
      return;
    }
    state = loadState();
    saveState();
    
    // Load offline queue (Task 4)
    offlineQueue = loadOfflineQueue();
    renderOfflineQueueBadge();
    
    // Online/offline event listeners
    window.addEventListener('online', () => {
      isOnline = true;
      setText('netChip', 'ONLINE');
      $('netChip').classList.remove('offline');
      renderOfflineQueueBadge();
      showToast('Back online — processing queued recordings…');
      processOfflineQueue();
    });
    window.addEventListener('offline', () => {
      isOnline = false;
      setText('netChip', 'OFFLINE');
      $('netChip').classList.add('offline');
      renderOfflineQueueBadge();
      showToast('Offline — recordings will be queued');
    });
    // Initial online state
    isOnline = navigator.onLine;
    if (!isOnline) {
      setText('netChip', 'OFFLINE');
      $('netChip').classList.add('offline');
    }
    
    bindEvents();
    renderAll();
    resetCapture();
    setPresetActive('clean');
    state.selectedPreset = 'clean';
    setText('transcriptText', PRESETS.clean.transcript);
    setText('transcriptLabel', 'DEMO PRESET / READY');
    setText('transcriptSource', 'DEMO');
    clockTimer = setInterval(updateClock, 30000);
    fetch('/api/status').then((r) => (r.ok ? r.json() : null)).then((status) => {
      if (status && status.groq) { groq.enabled = true; renderContext(); }
    }).catch(() => { /* static hosting or offline: browser voice + presets */ });
    window.addEventListener('beforeunload', () => {
      clearInterval(clockTimer);
      clearInterval(simulatedTimer);
      clearTimeout(presetTimer);
      clearTimeout(recognitionFallbackTimer);
      clearTimeout(toastTimer);
      clearTimeout(speakTimer);
      killWeb();
      if (synthSupported) window.speechSynthesis.cancel();
    });
  }

  init();
})();