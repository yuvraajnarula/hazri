/*
 * Hazri transcript parser
 * Works in the browser (window.HazriParser) and in Node (module.exports).
 *
 * The parser is deliberately dependency-free and deterministic. It turns a
 * noisy Hinglish/Hindi site update into editable attendance, pending-arrival,
 * work-note and safety fields. The UI treats the output as a draft, never as
 * truth: every field can be edited or corrected by voice.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HazriParser = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEVANAGARI_DIGITS = '०१२३४५६७८९';

  const NUMBER_WORDS = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
    eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
    nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
    seventy: 70, eighty: 80, ninety: 90, hundred: 100,
    ek: 1, do: 2, teen: 3, char: 4, chaar: 4, panch: 5, paanch: 5,
    chhah: 6, chhe: 6, cheh: 6, saat: 7, aath: 8, nau: 9, das: 10,
    gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15, pandra: 15,
    solah: 16, satrah: 17, atharah: 18, unnis: 19, bees: 20,
    ikkis: 21, bais: 22, teis: 23, chobis: 24, pachees: 25, chhabbis: 26,
    sattais: 27, atthais: 28, untis: 29, tees: 30, pachas: 50, pachaas: 50,
    इक: 1, एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, 'पाँच': 5, छह: 6,
    'छः': 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12,
    तेरह: 13, चौदह: 14, पंद्रह: 15, 'पन्द्रह': 15, सोलह: 16, सत्रह: 17,
    अठारह: 18, उन्नीस: 19, बीस: 20, तीस: 30, चालीस: 40, पचास: 50
  };

  const FLOOR_WORDS = {
    ground: 0, gf: 0, 'ground floor': 0, bhutal: 0, 'भूतल': 0, 'ग्राउंड': 0,
    first: 1, '1st': 1, pehla: 1, pehli: 1, pehle: 1, 'पहली': 1, 'पहला': 1,
    second: 2, '2nd': 2, dusra: 2, dusri: 2, doosra: 2, doosri: 2, 'दूसरी': 2, 'दूसरा': 2,
    third: 3, '3rd': 3, teesra: 3, teesri: 3, tisra: 3, tisri: 3, 'तीसरी': 3, 'तीसरा': 3,
    fourth: 4, '4th': 4, chautha: 4, chauthi: 4, 'चौथी': 4, 'चौथा': 4,
    fifth: 5, '5th': 5, panchwa: 5, panchvi: 5, 'पांचवीं': 5, 'पाँचवीं': 5,
    sixth: 6, '6th': 6, chhatta: 6, chhatti: 6, 'छठी': 6,
    seventh: 7, '7th': 7, satwa: 7, satwi: 7, 'सातवीं': 7,
    eighth: 8, '8th': 8, aathwa: 8, aathwi: 8, 'आठवीं': 8,
    ninth: 9, '9th': 9, nauwa: 9, nauwi: 9, 'नौवीं': 9,
    tenth: 10, '10th': 10, daswa: 10, daswi: 10, 'दसवीं': 10
  };

  const ROLE_DEFS = [
    {
      key: 'mason', label: 'Masons', singular: 'Mason', pendingLabel: 'Mason crew',
      aliases: ['masons', 'mason', 'raj mistri', 'rajmistri', 'mistri', 'mistry', 'masonry',
        'राज मिस्त्री', 'मिस्त्री', 'गवंडी', 'गवंड्या', 'ରାଜମିସ୍ତ୍ରୀ']
    },
    {
      key: 'helper', label: 'Helpers', singular: 'Helper', pendingLabel: 'Helper crew',
      aliases: ['helpers', 'helper', 'labourers', 'labourer', 'labour', 'labor', 'mazdoor',
        'majdoor', 'mazdur', 'मजदूर', 'हेल्पर', 'मजुर', 'मजूर', 'ମଜୁରିଆ', 'ಕೂಲಿ',
        'kamgar', 'kamgaar', 'coolie', 'coolies', 'mazoor']
    },
    {
      key: 'bar-bender', label: 'Bar-benders', singular: 'Bar-bender', pendingLabel: 'Bar-bender crew',
      aliases: ['bar benders', 'bar bender', 'bar-benders', 'bar-bender', 'barbenders',
        'barbender', 'rebar worker', 'rebar', 'steel fixer', 'saria', 'sariya',
        'सरिया', 'बरबेंडर', 'ସରିଆ']
    },
    {
      key: 'electrician', label: 'Electrical', singular: 'Electrician', pendingLabel: 'Electrical crew',
      aliases: ['electricians', 'electrician', 'electrical', 'electric', 'bijli wala',
        'bijli wale', 'bijli', 'इलेक्ट्रीशियन', 'इलेक्ट्रिकल', 'बिजलीवाला', 'बिजली', 'ବିଦ୍ୟୁତ']
    },
    {
      key: 'plumber', label: 'Plumbing', singular: 'Plumber', pendingLabel: 'Plumbing crew',
      aliases: ['plumbers', 'plumber', 'plumbing', 'nal wala', 'प्लंबर', 'नलवाला']
    },
    {
      key: 'carpenter', label: 'Carpentry', singular: 'Carpenter', pendingLabel: 'Carpentry crew',
      aliases: ['carpenters', 'carpenter', 'badhai', 'badhaiya', 'बढ़ई', 'सुतार']
    },
    {
      key: 'painter', label: 'Painting', singular: 'Painter', pendingLabel: 'Painting crew',
      aliases: ['painters', 'painter', 'painting', 'paint', 'पेंटर', 'रंगसाज']
    },
    {
      key: 'fitter', label: 'Fitters', singular: 'Fitter', pendingLabel: 'Fitter crew',
      aliases: ['fitters', 'fitter', 'फिटर']
    },
    {
      key: 'welder', label: 'Welders', singular: 'Welder', pendingLabel: 'Welding crew',
      aliases: ['welders', 'welder', 'welding', 'वेल्डर']
    },
    {
      key: 'driver', label: 'Drivers', singular: 'Driver', pendingLabel: 'Driver crew',
      aliases: ['drivers', 'driver', 'चालक', 'ड्राइवर']
    },
    {
      key: 'operator', label: 'Operators', singular: 'Operator', pendingLabel: 'Operator crew',
      aliases: ['operators', 'operator', 'jcb operator', 'मशीन ऑपरेटर']
    },
    {
      key: 'security', label: 'Security', singular: 'Security', pendingLabel: 'Security crew',
      aliases: ['security guard', 'security', 'guards', 'guard', 'चौकीदार', 'सिक्योरिटी']
    },
    {
      key: 'supervisor', label: 'Supervisors', singular: 'Supervisor', pendingLabel: 'Supervisor',
      aliases: ['supervisors', 'supervisor', 'foreman', 'thekedar', 'contractor',
        'सुपरवाइजर', 'ठेकेदार', 'मुख्य मिस्त्री']
    }
  ];

  const ROLE_BY_KEY = ROLE_DEFS.reduce((acc, role) => { acc[role.key] = role; return acc; }, {});

  const SAFETY_TERMS = [
    { key: 'scaffolding', label: 'Scaffolding tie-off', re: /scaffold|scaffolding|स्कैफोल्डिंग|स्कैफोल्ड|ସ୍କାଫୋଲ୍ଡିଂ/iu },
    { key: 'wiring', label: 'Temporary wiring', re: /temporary wiring|wiring|वायरिंग|अस्थायी तार|ତାର/iu },
    { key: 'ppe', label: 'PPE spot check', re: /\bppe\b|helmet|helmets|safety jacket|jacket|हेलमेट|सुरक्षा कवच|जैकेट/iu },
    { key: 'harness', label: 'Safety harness check', re: /harness|हार्नेस/iu },
    { key: 'edge', label: 'Edge protection', re: /guardrail|guard rail|railing|रेलिंग|एज प्रोटेक्शन/iu },
    { key: 'excavation', label: 'Excavation shoring', re: /excavation|shoring|खुदाई|शोरिंग/iu },
    { key: 'lifting', label: 'Lifting plan', re: /\bcrane\b|\blifting\b|\blift plan\b|क्रेन|लिफ्टिंग/iu },
    { key: 'fire', label: 'Fire extinguisher check', re: /fire extinguisher|fire safety|आग|अग्निशमन/iu },
    { key: 'ladder', label: 'Ladder inspection', re: /ladder|सीढ़ी/iu },
    { key: 'housekeeping', label: 'Housekeeping', re: /housekeeping|सफाई/iu },
    { key: 'gas', label: 'Gas cylinder check', re: /gas cylinder|गैस सिलेंडर/iu },
    { key: 'machine', label: 'Machine guard check', re: /machine guard|grinder|मशीन गार्ड/iu },
    { key: 'first-aid', label: 'First-aid box check', re: /first aid|first-aid|फर्स्ट एड/iu }
  ];

  const WORK_TERMS = [
    { key: 'wiring', label: 'wiring', re: /wiring|वायरिंग/iu },
    { key: 'plastering', label: 'plastering', re: /plaster|प्लास्टर/iu },
    { key: 'painting', label: 'painting', re: /paint|पेंट/iu },
    { key: 'tiling', label: 'tiling', re: /tiles?|tiling|टाइल/iu },
    { key: 'cement', label: 'cement work', re: /cement|सीमेंट/iu },
    { key: 'concrete', label: 'concrete work', re: /concrete|कंक्रीट/iu },
    { key: 'shuttering', label: 'shuttering', re: /shuttering|शटरिंग/iu },
    { key: 'steel', label: 'steel work', re: /steel|rebar|सरिया/iu },
    { key: 'brickwork', label: 'brickwork', re: /brick|ईंट/iu },
    { key: 'excavation', label: 'excavation', re: /excavation|खुदाई/iu },
    { key: 'plumbing', label: 'plumbing', re: /plumbing|प्लंबिंग/iu },
    { key: 'waterproofing', label: 'waterproofing', re: /waterproof|वॉटरप्रूफ/iu },
    { key: 'curing', label: 'curing', re: /curing|क्योरिंग/iu },
    { key: 'installation', label: 'installation', re: /installation|इंस्टॉलेशन/iu },
    { key: 'fitting', label: 'fitting', re: /fitting|फिटिंग/iu },
    { key: 'delivery', label: 'material delivery', re: /delivery|डिलीवरी/iu }
  ];

  const DIRECTIONS = [
    { label: 'East side', re: /\beast\b|eastern|पूर्व|पूरब|ପୂର୍ବ/iu },
    { label: 'West side', re: /\bwest\b|western|पश्चिम|ପଶ୍ଚିମ/iu },
    { label: 'North side', re: /\bnorth\b|northern|उत्तर|ଉତ୍ତର/iu },
    { label: 'South side', re: /\bsouth\b|southern|दक्षिण|ଦକ୍ଷିଣ/iu }
  ];

  const STATUS_RULES = [
    { status: 'pending', re: /abhi tak nahi aaya|abhi tak nahi aaye|aana baaki|aane baaki|aayega|aayenge|raaste mein|raaste me|der se|late|pending|अभी तक नहीं आया|आना बाकी|आएगा|आएंगे|रास्ते में|देर से|पेंडिंग/iu },
    { status: 'absent', re: /chhutti|chutti|leave|absent|nahi aaya|nahi aaye|nahi aayi|ghar gaya|छुट्टी|अवकाश|नहीं आया|नहीं आए|नहीं आई|घर गया/iu },
    { status: 'present', re: /present|aa gaya|aa gaye|hazir|pahunch gaya|pahunch gaye|on site|aaya|aaye|aayi|मौजूद|हाजिर|पहुंच गया|पहुंच गए|आया|आए|आई/iu }
  ];

  const STATUS_PHRASE_RE = new RegExp(
    STATUS_RULES.map((rule) => '(' + rule.re.source + ')').join('|'), 'giu'
  );
  const STATUS_LOOKBEHIND_RE = new RegExp(STATUS_PHRASE_RE.source, 'giu');

  const NAME_STOPWORDS = new Set([
    'aaj', 'kal', 'abhi', 'ab', 'sab', 'sabhi', 'sare', 'saare', 'all', 'the', 'and',
    'aur', 'hai', 'hain', 'tha', 'the', 'thi', 'ko', 'ke', 'ka', 'ki', 'pe', 'par',
    'mein', 'me', 'se', 'on', 'at', 'in', 'for', 'of', 'to', 'aaya', 'aaye', 'aayi',
    'present', 'absent', 'chhutti', 'chutti', 'leave', 'off', 'pending', 'baaki', 'baki',
    'nahi', 'nahin', 'ho', 'gaya', 'gaye', 'gayi', 'raha', 'rahe', 'rahi', 'kaam',
    'work', 'site', 'floor', 'block', 'side', 'crew', 'team', 'log', 'worker', 'workers',
    'aadmi', 'bande', 'mazdoor', 'majdoor', 'labour', 'helper', 'mason', 'mistri',
    'electrician', 'electrical', 'plumber', 'plumbing', 'painter', 'painting', 'carpenter',
    'fitter', 'welder', 'driver', 'operator', 'security', 'guard', 'supervisor', 'foreman',
    'thekedar', 'material', 'cement', 'sand', 'steel', 'safety', 'check', 'scaffolding',
    'wiring', 'lift', 'crane', 'machine', 'east', 'west', 'north', 'south', 'purv',
    'paschim', 'uttar', 'dakshin', 'wala', 'wale', 'wali', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth',
    'seventh', 'eighth', 'ninth', 'tenth', 'ground', 'pehla', 'pehli', 'dusra', 'dusri',
    'teesra', 'teesri', 'chautha', 'chauthi', 'panchwa', 'panchvi', 'chhatta', 'satwa',
    'aathwa', 'nauwa', 'daswa', 'भूतल', 'मंज़िल', 'मंजिल', 'ब्लॉक', 'आज', 'अभी', 'सब',
    'सभी', 'सारे', 'है', 'हैं', 'था', 'थे', 'थी', 'को', 'के', 'का', 'की', 'पर', 'में',
    'मे', 'से', 'आया', 'आए', 'आई', 'मौजूद', 'छुट्टी', 'अवकाश', 'पेंडिंग', 'बाकी', 'नहीं',
    'हो', 'गया', 'गए', 'गई', 'रहा', 'रहे', 'रही', 'काम', 'साइट', 'फ्लोर', 'तरफ', 'टीम',
    'लोग', 'मजदूर', 'हेल्पर', 'मिस्त्री', 'इलेक्ट्रीशियन', 'प्लंबर', 'पेंटर', 'बढ़ई',
    'फिटर', 'वेल्डर', 'ड्राइवर', 'सुरक्षा', 'जांच', 'सीमेंट', 'सरिया',
    'machinery', 'noise', 'static', 'unclear', 'inaudible'
  ]);

  Object.keys(NUMBER_WORDS).forEach((word) => NAME_STOPWORDS.add(word.toLowerCase()));

  const KNOWN_NAMES = new Set([
    'shekhar', 'ramesh', 'suresh', 'mahesh', 'rajesh', 'mukesh', 'dinesh', 'rakesh',
    'amit', 'sumit', 'anil', 'sunil', 'vijay', 'ajay', 'sanjay', 'deepak', 'arun',
    'varun', 'manoj', 'pankaj', 'santosh', 'ravi', 'karan', 'arjun', 'rohit', 'rahul',
    'vikas', 'vinod', 'ashok', 'naresh', 'ganesh', 'kamlesh', 'ram', 'shyam', 'mohan',
    'sohan', 'raju', 'bablu', 'pintu', 'bhola', 'kallu', 'munna', 'guddu', 'sonu',
    'monu', 'tinku', 'dilip', 'bhavesh', 'yogesh', 'jagdish', 'hitesh', 'nitesh',
    'prakash', 'subhash', 'mahendra', 'narendra', 'devendra', 'surendra', 'raghu',
    'vishal', 'nikhil', 'sachin', 'rohan', 'aditya', 'akash', 'abhishek', 'ankit',
    'ankush', 'gaurav', 'saurabh', 'shubham', 'prashant', 'pratik', 'swapnil', 'shivam',
    'shiv', 'kunal', 'kiran', 'pooja', 'sunita', 'meena', 'rekha', 'sita', 'geeta',
    'lakshmi', 'शेखर', 'रमेश', 'सुरेश', 'महेश', 'राजेश', 'मुकेश', 'दिनेश', 'राकेश',
    'अमित', 'सुमित', 'अनिल', 'सुनील', 'विजय', 'अजय', 'संजय', 'दीपक', 'अरुण', 'वरुण',
    'मनोज', 'पंकज', 'संतोष', 'रवि', 'करण', 'अर्जुन', 'रोहित', 'राहुल', 'विकास',
    'विनोद', 'अशोक', 'नरेश', 'गणेश', 'कमलेश', 'राम', 'श्याम', 'मोहन', 'सोहन', 'राजू',
    'दिलीप', 'योगेश', 'प्रकाश', 'सुभाष', 'महेंद्र', 'विशाल', 'निखिल', 'सचिन', 'रोहन',
    'आदित्य', 'आकाश', 'अभिषेक', 'अंकित', 'गौरव', 'सौरभ', 'शुभम', 'प्रशांत'
  ]);

  const SITE_NAMES = ['Aria Heights', 'Metro Depot', 'Green Ridge', 'Sunrise Enclave'];

  const FILLER_WORDS = new Set([
    'pe', 'par', 'mein', 'me', 'ka', 'ki', 'ke', 'ko', 'se', 'aur', 'and', 'hai', 'hain',
    'tha', 'the', 'thi', 'hoga', 'hogi', 'honge', 'raha', 'rahe', 'rahi', 'gaya', 'gaye',
    'gayi', 'abhi', 'aaj', 'kal', 'phir', 'baad', 'iske', 'uske', 'wala', 'wale', 'wali',
    'पर', 'में', 'मे', 'का', 'की', 'के', 'को', 'से', 'और', 'है', 'हैं', 'था', 'थे', 'थी',
    'होगा', 'होगी', 'रहा', 'रहे', 'रही', 'गया', 'गए', 'गई', 'अभी', 'आज', 'कल', 'फिर',
    'बाद', 'इसके', 'उसके', 'वाला', 'वाले', 'वाली'
  ]);

  const CUSTOM_ROLE_STOPWORDS = new Set([
    ...NAME_STOPWORDS, ...FILLER_WORDS, 'aaye', 'aaya', 'aayi', 'aayenge', 'aayega',
    'present', 'pending', 'baaki', 'baki', 'chhutti', 'chutti', 'leave', 'absent',
    'floor', 'block', 'manzil', 'मंज़िल', 'मंजिल', 'ब्लॉक', 'साइट', 'site'
  ]);

  const NUMBER_PATTERN = Object.keys(NUMBER_WORDS)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|');

  const NUMBER_RE = new RegExp(
    '(?<![\\p{L}\\p{N}])(' + NUMBER_PATTERN + '|\\d{1,3}(?:,\\d{3})*)(?![\\p{L}\\p{N}])',
    'giu'
  );

  const ROLE_PATTERNS = ROLE_DEFS.map((role) => ({
    role,
    re: new RegExp(role.aliases.sort((a, b) => b.length - a.length).map(escapeRegExp).join('|'), 'giu')
  }));

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function isLetter(value) {
    return Boolean(value) && /[\p{L}\p{M}]/u.test(value);
  }

  function normalize(text) {
    return String(text == null ? '' : text)
      .replace(/[०-९]/g, (digit) => String(DEVANAGARI_DIGITS.indexOf(digit)))
      .replace(/[।॥]/g, '.')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // Keep indices stable while removing noise markers and trailing ellipses so
  // that "Shekhar... chhutti" does not become a worker named "Shekhar...".
  function maskNoise(text) {
    return String(text || '')
      .replace(/\[[^\]]*\]/g, (match) => ' '.repeat(match.length))
      .replace(/\.{2,}/g, (match) => ' '.repeat(match.length));
  }

  function detectLanguage(text) {
    const devanagari = (text.match(/[\u0900-\u097F]/g) || []).length;
    const latin = (text.match(/[a-z]/gi) || []).length;
    if (devanagari > 2 && devanagari >= latin * 0.5) return 'hi';
    if (devanagari > 2) return 'mixed';
    const hinglishWords = (text.match(/\b(?:pe|par|mein|aur|hai|hain|chhutti|aaye|aaya|kaam|baaki|pandrah|aath|mason|helper|mistri)\b/gi) || []).length;
    return hinglishWords >= 2 ? 'hinglish' : 'en';
  }

  function matchNumber(token) {
    if (!token) return null;
    const cleaned = String(token).replace(/,/g, '').toLowerCase();
    if (/^\d+$/.test(cleaned)) return parseInt(cleaned, 10);
    if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, cleaned)) return NUMBER_WORDS[cleaned];
    return null;
  }

  function isLocationNumber(text, start, end) {
    const before = text.slice(Math.max(0, start - 24), start);
    const after = text.slice(end, Math.min(text.length, end + 16));
    if (/(?:floor|flr|manzil|मंज़िल|मंजिल|block|blk|ब्लॉक)\s*(?:no\.?|number)?\s*$/iu.test(before)) return true;
    if (/^\s*(?:st|nd|rd|th)?\s*(?:floor|flr|manzil|मंज़िल|मंजिल)/iu.test(after)) return true;
    if (/^\s*(?:st|nd|rd|th)\b/iu.test(after)) return true;
    return false;
  }

  function numbersIn(text, offset) {
    const found = [];
    NUMBER_RE.lastIndex = 0;
    let match;
    while ((match = NUMBER_RE.exec(text))) {
      const value = matchNumber(match[1]);
      if (value == null) continue;
      const start = offset + match.index;
      const end = start + match[0].length;
      if (isLocationNumber(text, match.index, match.index + match[0].length)) continue;
      found.push({ value, start, end });
    }
    return found;
  }

  function extractCountNear(text, matchStart, matchEnd) {
    const beforeText = text.slice(Math.max(0, matchStart - 28), matchStart);
    const afterText = text.slice(matchEnd, Math.min(text.length, matchEnd + 28));
    const before = numbersIn(beforeText, Math.max(0, matchStart - 28));
    const after = numbersIn(afterText, matchEnd);
    const candidates = [];
    if (before.length) {
      const nearest = before[before.length - 1];
      candidates.push({ value: nearest.value, distance: matchStart - nearest.end });
    }
    if (after.length) {
      const nearest = after[0];
      candidates.push({ value: nearest.value, distance: nearest.start - matchEnd });
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => a.distance - b.distance);
    return candidates[0].value;
  }

  const PRESENT_CUE_RE = /present|aaye|aaya|aayi|aa gaya|aa gaye|hazir|pahunch|on site|मौजूद|आया|आए|आई|हाजिर|पहुंच/iu;
  const PENDING_CUE_RE = /pending|baaki|baki|baqi|aana|aayega|aayenge|aayengi|nahi aaya|nahi aaye|abhi tak nahi|raaste|expected|der se|late|बाकी|आना|आएगा|आएंगे|नहीं आया|रास्ते|पेंडिंग/iu;

  function firstCueIndex(text, re) {
    const match = text.match(re);
    return match ? match.index : -1;
  }

  // Decide whether a role mention is present, pending, or just a neutral
  // reference. Looking after the role first avoids a previous "aaye hain"
  // turning a later "electrical ... aana baaki hai" into a present crew.
  function cueStatus(text, start, end) {
    const before = text.slice(Math.max(0, start - 28), start);
    const after = text.slice(end, Math.min(text.length, end + 56));
    const pendingAfter = PENDING_CUE_RE.test(after);
    const presentAfter = PRESENT_CUE_RE.test(after);
    if (pendingAfter && presentAfter) {
      const pendingAt = firstCueIndex(after, PENDING_CUE_RE);
      const presentAt = firstCueIndex(after, PRESENT_CUE_RE);
      return pendingAt !== -1 && (presentAt === -1 || pendingAt < presentAt) ? 'pending' : 'present';
    }
    if (pendingAfter) return 'pending';
    if (presentAfter) return 'present';
    const pendingBefore = PENDING_CUE_RE.test(before);
    const presentBefore = PRESENT_CUE_RE.test(before);
    if (pendingBefore && !presentBefore) return 'pending';
    if (presentBefore) return 'present';
    return 'neutral';
  }

  function roleMatches(text) {
    const matches = [];
    for (const { role, re } of ROLE_PATTERNS) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(text))) {
        const before = text[match.index - 1];
        const after = text[match.index + match[0].length];
        if (isLetter(before) || isLetter(after)) continue;
        matches.push({
          role,
          start: match.index,
          end: match.index + match[0].length,
          text: match[0]
        });
      }
    }
    matches.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
    return matches;
  }

  function parseCrew(text) {
    const normalized = maskNoise(normalize(text));
    const lower = normalized.toLowerCase();
    const matches = roleMatches(lower);
    const present = [];
    const pending = [];
    const seenPresent = new Set();
    const seenPending = new Set();

    for (const match of matches) {
      const count = extractCountNear(lower, match.start, match.end);
      const status = cueStatus(lower, match.start, match.end);
      const isPending = status === 'pending';

      if (isPending) {
        if (seenPending.has(match.role.key)) continue;
        seenPending.add(match.role.key);
        pending.push({
          label: match.role.pendingLabel,
          role: match.role.key,
          count: count == null ? null : count
        });
      } else if (count != null) {
        if (seenPresent.has(match.role.key)) continue;
        seenPresent.add(match.role.key);
        present.push({
          role: match.role.key,
          label: match.role.label,
          singular: match.role.singular,
          count
        });
      }
    }

    // Let supervisors use a trade the parser does not know yet: "10 stone cutters".
    if (!present.length) {
      const generic = /(?<![\p{L}\p{N}])(\d{1,3})\s+([\p{L}][\p{L}\p{M}.'-]{2,}(?:\s+[\p{L}][\p{L}\p{M}.'-]{2,})?)(?![\p{L}\p{N}])/giu;
      let match;
      while ((match = generic.exec(lower))) {
        const count = parseInt(match[1], 10);
        const label = match[2].trim();
        if (!label || CUSTOM_ROLE_STOPWORDS.has(label)) continue;
        const words = label.split(/\s+/);
        if (words.some((word) => CUSTOM_ROLE_STOPWORDS.has(word))) continue;
        if (ROLE_DEFS.some((role) => role.aliases.some((alias) => alias.toLowerCase() === label))) continue;
        const key = 'custom:' + label;
        if (seenPresent.has(key)) continue;
        seenPresent.add(key);
        present.push({
          role: key,
          label: titleCaseName(label) + (label.endsWith('s') ? '' : 's'),
          singular: titleCaseName(label),
          count
        });
      }
    }

    return { present, pending };
  }

  function parseLocation(text, context) {
    const normalized = maskNoise(normalize(text));
    const lower = normalized.toLowerCase();
    const ctx = context || {};
    const defaultSite = ctx.site || 'Aria Heights';
    const defaultBlock = ctx.block || 'B';
    const defaultFloor = ctx.floor == null ? '3' : String(ctx.floor);

    let site = null;
    for (const name of SITE_NAMES) {
      if (lower.includes(name.toLowerCase())) { site = name; break; }
    }
    if (!site && ctx.site && lower.includes(String(ctx.site).toLowerCase())) site = ctx.site;

    let block = null;
    const blockPatterns = [
      /(?:block|blk|ब्लॉक)\s*[-:]?\s*([a-f])(?:\s*(?:block|ब्लॉक))?/iu,
      /([a-f])\s*[-:]?\s*(?:block|blk|ब्लॉक)/iu
    ];
    for (const re of blockPatterns) {
      const match = lower.match(re);
      if (match) { block = match[1].toUpperCase(); break; }
    }
    if (!block) {
      const hindiBlock = lower.match(/(?:ब्लॉक)\s*(ए|बी|सी|डी|ई|एफ)/u);
      if (hindiBlock) {
        const map = { 'ए': 'A', 'बी': 'B', 'सी': 'C', 'डी': 'D', 'ई': 'E', 'एफ': 'F' };
        block = map[hindiBlock[1]] || null;
      }
    }

    let floor = null;
    const floorPatterns = [
      /(?:floor|flr|मंज़िल|मंजिल|manzil|मजला|माळा)\s*(?:number|no\.?)?\s*([a-z0-9\u0900-\u097F]+)/iu,
      /([a-z0-9\u0900-\u097F]+)\s*(?:st|nd|rd|th)?\s*(?:floor|flr|मंज़िल|मंजिल|manzil)/iu
    ];
    for (const re of floorPatterns) {
      const match = lower.match(re);
      if (!match) continue;
      const token = match[1].toLowerCase();
      const ordinalMatch = token.match(/^(\d+)(?:st|nd|rd|th)?$/i);
      if (ordinalMatch) { floor = parseInt(ordinalMatch[1], 10); break; }
      if (Object.prototype.hasOwnProperty.call(FLOOR_WORDS, token)) { floor = FLOOR_WORDS[token]; break; }
    }

    const explicit = Boolean(site || block || floor !== null);
    const resolvedBlock = block || defaultBlock;
    const resolvedFloor = floor !== null ? floor : defaultFloor;
    const floorText = String(resolvedFloor) === '0' || resolvedFloor === 0 ? 'Ground' : 'Floor ' + resolvedFloor;
    return {
      site: site || defaultSite,
      block: resolvedBlock,
      floor: String(resolvedFloor),
      text: 'Block ' + resolvedBlock + ' · ' + floorText,
      explicit
    };
  }

  function titleCaseName(value) {
    const text = String(value || '').trim().replace(/\s+/g, ' ');
    if (!text) return '';
    if (/[\u0900-\u097F]/.test(text)) return text;
    return text.split(' ').map((part) => {
      if (!part) return part;
      if (/^[A-Z]{2,}$/.test(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    }).join(' ');
  }

  function cleanNameCandidate(value) {
    return String(value || '')
      .replace(/[^\p{L}\p{M}\s.'-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function candidateSegments(text, index) {
    let before = text.slice(Math.max(0, index - 80), index)
      .replace(/[.?!;]+$/u, ' ')
      .trim();

    // Do not carry a name across a previous status phrase. In
    // "Shekhar chhutti pe hai, electrical pending", the pending status must not
    // be attached back to Shekhar.
    STATUS_LOOKBEHIND_RE.lastIndex = 0;
    let previous;
    let lastEnd = 0;
    while ((previous = STATUS_LOOKBEHIND_RE.exec(before))) {
      lastEnd = previous.index + previous[0].length;
    }
    if (lastEnd) before = before.slice(lastEnd);

    const segments = before
      .split(/[,;]|[.?!]|\b(?:aur|and)\b/iu)
      .map((part) => part.trim())
      .filter(Boolean);
    return segments.slice(-3);
  }

  function namesFromSegment(segment) {
    const cleaned = cleanNameCandidate(segment);
    if (!cleaned) return [];
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    const meaningful = tokens.filter((token) => {
      const lower = token.toLowerCase();
      if (NAME_STOPWORDS.has(lower)) return false;
      if (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, lower)) return false;
      if (/^\d+$/.test(lower)) return false;
      if (lower.length < 2) return false;
      return true;
    });
    if (!meaningful.length) return [];
    const known = meaningful.filter((token) => KNOWN_NAMES.has(token.toLowerCase()));
    if (known.length) {
      // Keep a full name together ("Ramesh Kumar") but avoid swallowing a
      // preceding role or direction word.
      return [titleCaseName(meaningful.join(' '))];
    }
    const last = meaningful[meaningful.length - 1];
    if (last.length < 3) return [];
    return [titleCaseName(last)];
  }

  function parsePeople(text) {
    const normalized = normalize(text);
    const parseText = maskNoise(normalized);
    const lower = parseText.toLowerCase();
    const originalLower = normalized.toLowerCase();
    const people = [];
    const seen = new Map();
    STATUS_PHRASE_RE.lastIndex = 0;
    let match;

    while ((match = STATUS_PHRASE_RE.exec(lower))) {
      const phrase = match[0].toLowerCase();
      let status = null;
      for (const rule of STATUS_RULES) {
        if (new RegExp('^(?:' + rule.re.source + ')$', 'iu').test(phrase)) { status = rule.status; break; }
      }
      if (!status) continue;

      const segments = candidateSegments(lower, match.index);
      const names = [];
      for (const segment of segments) {
        for (const name of namesFromSegment(segment)) names.push(name);
      }
      if (!names.length) continue;

      const around = originalLower.slice(
        Math.max(0, match.index - 22),
        Math.min(originalLower.length, match.index + phrase.length + 12)
      );
      const uncertain = /\.\.\.|\?|\[(?:unclear|inaudible)\]/iu.test(around);

      for (const name of names) {
        const key = name.toLowerCase();
        if (seen.has(key)) {
          const existing = seen.get(key);
          existing.status = status;
          existing.uncertain = existing.uncertain || uncertain;
        } else {
          const person = { name, status, uncertain };
          people.push(person);
          seen.set(key, person);
        }
      }
    }

    return people;
  }

  function parsePending(text, options) {
    const opts = options || {};
    const normalized = maskNoise(normalize(text));
    const lower = normalized.toLowerCase();
    const crew = parseCrew(lower);
    const pending = [...crew.pending];
    const seen = new Set(pending.map((item) => item.label.toLowerCase()));

    // When parsing the dedicated "Pending arrival" field, a bare role name
    // such as "Electrical crew" already means pending.
    if (opts.assumePending) {
      const matches = roleMatches(lower);
      for (const match of matches) {
        const roleKey = match.role.key;
        const labelKey = match.role.pendingLabel.toLowerCase();
        if (seen.has(roleKey) || seen.has(labelKey)) continue;
        const count = extractCountNear(lower, match.start, match.end);
        seen.add(roleKey);
        seen.add(labelKey);
        pending.push({
          label: match.role.pendingLabel,
          role: match.role.key,
          count: count == null ? null : count
        });
      }
    }

    for (const person of parsePeople(lower)) {
      if (person.status !== 'pending') continue;
      const key = person.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      pending.push({ label: person.name, role: null, count: 1, kind: 'person' });
    }

    const genericPatterns = [
      /(\d{1,3})\s*(?:workers?|log|aadmi|bande|labour|mazdoor|मजदूर|लोग)\s*(?:pending|baaki|baki|aana|aayenge|आना|बाकी|पेंडिंग)/giu,
      /(?:pending|baaki|baki|बाकी|पेंडिंग)\s*[:\-]?\s*(\d{1,3})\s*(?:workers?|log|aadmi|bande|मजदूर|लोग)?/giu
    ];
    for (const re of genericPatterns) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(lower))) {
        const count = parseInt(match[1], 10);
        if (!count) continue;
        const key = 'workers';
        if (seen.has(key)) continue;
        seen.add(key);
        pending.push({ label: 'Workers', role: null, count, kind: 'generic' });
      }
    }

    // A short free-form pending field can be a label the parser does not know.
    // Do not turn an entire noisy transcript into a pending label.
    if (!pending.length && opts.allowCustom && normalized.trim() && normalized.length <= 80) {
      const countMatch = normalized.match(/\((\d{1,3})\)|(\d{1,3})\s*(?:workers?|log|aadmi|bande|मजदूर|लोग)/iu);
      const count = countMatch ? parseInt(countMatch[1] || countMatch[2], 10) : null;
      const label = normalized.replace(/\(\d{1,3}\)|\d{1,3}\s*(?:workers?|log|aadmi|bande|मजदूर|लोग)/giu, '').replace(/[·;]+/g, ' ').trim();
      if (label) pending.push({ label, role: null, count, kind: 'custom' });
    }

    return pending;
  }

  function parseSafety(text, options) {
    const opts = options || {};
    const normalized = maskNoise(normalize(text));
    if (!normalized) return [];
    const found = [];
    const seen = new Set();
    const hasScaffold = /scaffold|स्कैफोल्ड/iu.test(normalized);
    const hasWiringCheck = /temporary wiring|wiring\s*(?:check|safety)|(?:check|safety)\s*wiring|वायरिंग\s*(?:चेक|जांच)/iu.test(normalized);
    for (const term of SAFETY_TERMS) {
      if (term.key === 'wiring' && !hasWiringCheck && !hasScaffold) continue;
      if (term.re.test(normalized) && !seen.has(term.key)) {
        seen.add(term.key);
        found.push({ key: term.key, label: term.label });
      }
    }
    if (!found.length && opts.allowCustom) {
      const parts = normalized.split(/[·;]/).map((part) => part.trim()).filter(Boolean);
      for (const part of parts) {
        if (part.length < 3) continue;
        const key = 'custom:' + part.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ key, label: part });
      }
    }
    return found;
  }

  function parseWork(text, safety) {
    const normalized = maskNoise(normalize(text));
    const lower = normalized.toLowerCase();
    if (!normalized) return '';

    if (/\b(?:kaam nahi|no work|work nahi)\b|काम नहीं/iu.test(lower)) return 'No work done today';

    let direction = '';
    for (const item of DIRECTIONS) {
      if (item.re.test(lower)) { direction = item.label; break; }
    }

    const terms = [];
    for (const term of WORK_TERMS) {
      if (term.re.test(lower)) terms.push(term.label);
    }

    const units = '(bags?|bori|boriyan|truck|trolley|ton|tonne|sq\\.? ?ft|sqft|meter|metre|m)';
    const materials = '(cement|sand|aggregate|gitti|steel|saria|brick|eent|tiles?)';
    const materialMatch = lower.match(new RegExp('(\\d{1,3}(?:,\\d{3})*)\\s*' + units + '\\s+' + materials + '(?![\\p{L}])', 'iu'))
      || lower.match(new RegExp(materials + '\\s*(\\d{1,3}(?:,\\d{3})*)\\s*' + units + '(?![\\p{L}])', 'iu'));
    let material = '';
    if (materialMatch) {
      const firstIsNumber = /^\d/.test(materialMatch[1]);
      const amount = firstIsNumber ? materialMatch[1] : materialMatch[2];
      const unit = firstIsNumber ? materialMatch[2] : materialMatch[3];
      const materialName = firstIsNumber ? materialMatch[3] : materialMatch[1];
      material = titleCaseName(materialName) + ' ' + amount + ' ' + unit;
      if (/\b(?:aaya|aaye|delivered|delivery|mil gaya)\b|आया|डिलीवरी/iu.test(lower)) material += ' delivered';
    }

    const usefulTerms = terms.filter((term) => {
      if (term === 'cement work' && /cement|सीमेंट/iu.test(material)) return false;
      return true;
    });

    const after = /iske baad|uske baad|baad mein|baad me|after that|after|बाद में|बाद/iu.test(lower);
    const safetyLabels = (safety || []).map((item) => item.label);
    let note = '';
    if (direction) note += direction + ' ';
    if (usefulTerms.length) note += usefulTerms.slice(0, 2).join(' and ');
    if (after && safetyLabels.length) {
      if (note) note += ' after ' + safetyLabels[0].toLowerCase();
      else note += 'Work after ' + safetyLabels[0].toLowerCase();
    }
    if (material) {
      if (note) note += ' · ' + material;
      else note = material;
    }
    if (!note && /\b(?:kaam|work|material)\b|काम|मटेरियल/iu.test(lower)) {
      note = 'Work noted';
    }
    return note ? note.charAt(0).toUpperCase() + note.slice(1) : '';
  }

  function formatCrewText(crew) {
    return crew.map((item) => item.count + ' ' + String(item.label || item.role).toLowerCase()).join(' · ');
  }

  function formatPeopleText(people) {
    return people.map((person) => person.name + ' — ' + person.status).join('; ');
  }

  function formatPendingText(pending) {
    return pending.map((item) => item.label + (item.count ? ' (' + item.count + ')' : '')).join(' · ');
  }

  function formatSafetyText(safety) {
    return safety.map((item) => item.label).join(' · ');
  }

  function hindiRole(key, fallback) {
    const map = {
      mason: 'मिस्त्री', helper: 'हेल्पर', 'bar-bender': 'सरिया बेंडर', electrician: 'इलेक्ट्रीशियन',
      plumber: 'प्लंबर', carpenter: 'बढ़ई', painter: 'पेंटर', fitter: 'फिटर', welder: 'वेल्डर',
      driver: 'ड्राइवर', operator: 'ऑपरेटर', security: 'सिक्योरिटी', supervisor: 'सुपरवाइजर'
    };
    return map[key] || fallback || 'वर्कर';
  }

  function hindiStatus(status) {
    return { present: 'मौजूद', absent: 'अनुपस्थित', pending: 'पेंडिंग' }[status] || status;
  }

  function hindiLocation(location) {
    const letters = { A: 'ए', B: 'बी', C: 'सी', D: 'डी', E: 'ई', F: 'एफ' };
    return String(location || '')
      .replace(/\bBlock\s+([A-F])\b/giu, (match, letter) => 'ब्लॉक ' + (letters[letter.toUpperCase()] || letter))
      .replace(/\bBlock\b/giu, 'ब्लॉक')
      .replace(/\bFloor\b/giu, 'फ्लोर')
      .replace(/\bGround\b/giu, 'ग्राउंड');
  }

  function pendingWithoutDuplicatePeople(pending, people) {
    const personNames = new Set((people || []).map((person) => person.name.toLowerCase()));
    return (pending || []).filter((item) => !personNames.has(String(item.label).toLowerCase()));
  }

  function joinReadback(parts, fallback, suffix) {
    if (!parts.length) return fallback + suffix;
    if (parts.length === 1) return parts[0] + suffix;
    return parts[0] + ': ' + parts.slice(1).join('; ') + suffix;
  }

  function generateReadback(fields, language, structured) {
    const f = fields || {};
    const data = structured || parseFields(f, {}, '');
    const lang = language || detectLanguage((f.location || '') + ' ' + (f.crew || '') + ' ' + (f.people || '') + ' ' + (f.work || ''));
    const parts = [];
    const pending = pendingWithoutDuplicatePeople(data.pending, data.people);

    if (lang === 'hi') {
      if (f.location) parts.push(hindiLocation(f.location));
      if (data.crew && data.crew.length) {
        parts.push(data.crew.map((item) => item.count + ' ' + hindiRole(item.role, item.label)).join(', ') + ' मौजूद');
      }
      if (data.people && data.people.length) {
        parts.push(data.people.map((person) => person.name + ' ' + hindiStatus(person.status)).join(', '));
      }
      if (pending.length) {
        parts.push(pending.map((item) => (item.role ? hindiRole(item.role, item.label) + ' टीम' : item.label) + ' पेंडिंग').join(', '));
      }
      if (f.work) parts.push('काम — ' + f.work);
      if (data.safety && data.safety.length) {
        parts.push('सुरक्षा जांच — ' + data.safety.map((item) => item.label).join(', '));
      }
      return joinReadback(parts, 'अभी कोई अपडेट समझ नहीं आया', '। सही है?');
    }

    if (lang === 'en') {
      if (f.location) parts.push(f.location);
      if (data.crew && data.crew.length) {
        parts.push(data.crew.map((item) => item.count + ' ' + String(item.label || item.role).toLowerCase()).join(', ') + ' present');
      }
      if (data.people && data.people.length) {
        parts.push(data.people.map((person) => person.name + ' ' + person.status).join(', '));
      }
      if (pending.length) {
        parts.push(pending.map((item) => String(item.label).toLowerCase() + ' pending').join(', '));
      }
      if (f.work) parts.push('work: ' + f.work);
      if (data.safety && data.safety.length) parts.push('safety: ' + data.safety.map((item) => item.label).join(', '));
      return joinReadback(parts, 'I could not structure that update', '. Is that correct?');
    }

    if (f.location) parts.push(f.location);
    if (data.crew && data.crew.length) {
      parts.push(data.crew.map((item) => item.count + ' ' + String(item.label || item.role).toLowerCase()).join(', ') + ' present');
    }
    if (data.people && data.people.length) {
      parts.push(data.people.map((person) => person.name + ' ' + person.status).join(', '));
    }
    if (pending.length) {
      parts.push(pending.map((item) => String(item.label).toLowerCase() + ' pending').join(', '));
    }
    if (f.work) parts.push('work: ' + f.work);
    if (data.safety && data.safety.length) parts.push('safety: ' + data.safety.map((item) => item.label).join(', '));
    return joinReadback(parts, 'Kuch samajh nahi aaya', '. Sahi hai?');
  }

  function uniqueBy(items, keyFn) {
    const seen = new Set();
    return items.filter((item) => {
      const key = keyFn(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function parseFields(fields, context, transcript) {
    const f = fields || {};
    const location = parseLocation(f.location || '', context);
    const crewParsed = parseCrew(f.crew || '');
    const people = parsePeople(f.people || '');
    const pending = uniqueBy(parsePending(f.pending || '', { assumePending: true, allowCustom: true }), (item) => String(item.label).toLowerCase());
    const safety = uniqueBy(parseSafety(f.safety || '', { allowCustom: true }), (item) => item.key || item.label);
    const work = String(f.work || '').trim();
    const explicit = {
      location: Boolean(String(f.location || '').trim()),
      crew: Boolean(String(f.crew || '').trim()),
      people: Boolean(String(f.people || '').trim()),
      pending: Boolean(String(f.pending || '').trim()),
      work: Boolean(work),
      safety: Boolean(String(f.safety || '').trim())
    };
    const uncertain = [];
    if (explicit.crew && !crewParsed.present.length) {
      uncertain.push({ field: 'crew', label: 'Crew counts', reason: 'Could not read a role and count. Try “15 mason · 8 helper”.' });
    }
    if (explicit.people && !people.length) {
      uncertain.push({ field: 'people', label: 'Person status', reason: 'Could not match a name to present, absent or pending.' });
    }
    if (explicit.pending && !pending.length) {
      uncertain.push({ field: 'pending', label: 'Pending arrival', reason: 'Could not read who is still expected.' });
    }
    if (explicit.safety && !safety.length) {
      uncertain.push({ field: 'safety', label: 'Safety queue', reason: 'Could not match a safety check.' });
    }
    const hasAny = crewParsed.present.length || people.length || pending.length || work || safety.length;
    return {
      transcript: transcript || '',
      language: detectLanguage(transcript || Object.values(f).join(' ')),
      explicit,
      location,
      crew: crewParsed.present,
      people,
      pending,
      work,
      safety,
      fields: {
        location: String(f.location || location.text || '').trim(),
        crew: String(f.crew || formatCrewText(crewParsed.present)).trim(),
        people: String(f.people || formatPeopleText(people)).trim(),
        pending: String(f.pending || formatPendingText(pending)).trim(),
        work,
        safety: String(f.safety || formatSafetyText(safety)).trim()
      },
      uncertain,
      confidence: uncertain.length ? 'medium' : (hasAny ? 'high' : 'low'),
      confidenceLabel: uncertain.length ? 'REVIEW NEEDED' : (hasAny ? 'HIGH CONFIDENCE' : 'LOW CONFIDENCE'),
      readback: '',
      notes: []
    };
  }

  function parseTranscript(transcript, options) {
    const opts = options || {};
    const context = opts.context || {};
    const normalized = normalize(transcript);
    const parseText = maskNoise(normalized);
    const lower = parseText.toLowerCase();
    const language = detectLanguage(normalized);
    const location = parseLocation(normalized, context);
    const crewParsed = parseCrew(normalized);
    const people = parsePeople(normalized);
    const pending = uniqueBy(parsePending(normalized), (item) => String(item.label).toLowerCase());
    const safety = uniqueBy(parseSafety(normalized), (item) => item.key || item.label);
    const work = parseWork(normalized, safety);
    const uncertain = [];
    const notes = [];

    const hasRoleWords = ROLE_DEFS.some((role) => role.aliases.some((alias) => lower.includes(alias.toLowerCase())));
    const hasStatusWords = STATUS_RULES.some((rule) => new RegExp(rule.re.source, 'iu').test(lower));
    const hasPendingWords = /pending|baaki|baki|baqi|aana|aayega|aayenge|बाकी|आना|पेंडिंग/iu.test(lower);
    const noise = /\[(?:noise|machinery|unclear|inaudible|static)[^\]]*\]|\b(?:unclear|inaudible|shayad|maybe|pata nahi|samajh nahi aaya|repeat)\b/iu.test(normalized);

    if (crewParsed.present.length === 0 && hasRoleWords && !pending.length) {
      uncertain.push({ field: 'crew', label: 'Crew counts', reason: 'A trade was mentioned but the headcount was not clear.' });
    }
    if (people.length === 0 && hasStatusWords && crewParsed.present.length === 0) {
      uncertain.push({ field: 'people', label: 'Person status', reason: 'A status was mentioned but no worker name was clear.' });
    }
    if (pending.length === 0 && hasPendingWords) {
      uncertain.push({ field: 'pending', label: 'Pending arrival', reason: 'The pending arrival was mentioned but the crew or name was not clear.' });
    }
    if (safety.length === 0 && SAFETY_TERMS.some((term) => term.re.test(lower))) {
      uncertain.push({ field: 'safety', label: 'Safety queue', reason: 'A safety item was mentioned but could not be queued.' });
    }
    if (noise && work) {
      uncertain.push({ field: 'work', label: 'Work note', reason: 'Background noise may have clipped the work-order phrase.' });
      notes.push('noise');
    }
    if (noise && !work && !safety.length && (crewParsed.present.length || people.length)) {
      uncertain.push({ field: 'work', label: 'Work note', reason: 'Background noise hid part of the update. Confirm what work follows.' });
      notes.push('noise');
    }
    if (people.some((person) => person.uncertain)) {
      uncertain.push({ field: 'people', label: 'Person status', reason: 'A name was unclear after the pause. Say or type just that name and status.' });
      notes.push('ambiguous-name');
    }
    if (typeof opts.asrConfidence === 'number' && opts.asrConfidence > 0 && opts.asrConfidence < 0.62) {
      const hasAny = crewParsed.present.length || people.length || pending.length || work || safety.length;
      if (hasAny) {
        uncertain.push({ field: 'general', label: 'Voice confidence', reason: 'Speech confidence was low. Check the parsed fields before saving.' });
        notes.push('low-asr-confidence');
      }
    }
    if (!crewParsed.present.length && !people.length && !pending.length && !work && !safety.length) {
      uncertain.push({ field: 'general', label: 'Update', reason: 'Nothing structured was detected. Try again, or type the update into a field.' });
      notes.push('empty-parse');
    }

    const dedupedUncertain = uniqueBy(uncertain, (item) => item.field);
    const hasAny = crewParsed.present.length || people.length || pending.length || work || safety.length;
    const confidence = dedupedUncertain.length ? (dedupedUncertain.length > 1 || !hasAny ? 'low' : 'medium') : (hasAny ? 'high' : 'low');
    const fields = {
      location: location.text,
      crew: formatCrewText(crewParsed.present),
      people: formatPeopleText(people),
      pending: formatPendingText(pending),
      work,
      safety: formatSafetyText(safety)
    };
    const draft = {
      transcript: normalized,
      language,
      explicit: {
        location: location.explicit,
        crew: crewParsed.present.length > 0,
        people: people.length > 0,
        pending: pending.length > 0,
        work: Boolean(work),
        safety: safety.length > 0
      },
      location,
      crew: crewParsed.present,
      people,
      pending,
      work,
      safety,
      fields,
      uncertain: dedupedUncertain,
      confidence,
      confidenceLabel: confidence === 'high' ? 'HIGH CONFIDENCE' : confidence === 'medium' ? 'REVIEW NEEDED' : 'LOW CONFIDENCE',
      notes
    };
    draft.readback = generateReadback(fields, language, draft);
    return draft;
  }

  function mergeCorrection(current, correctionText, context) {
    if (!current) return { changed: false, draft: current, appliedFields: [], message: 'No draft to correct.' };
    const correction = parseTranscript(correctionText, { context });
    const merged = JSON.parse(JSON.stringify(current));
    const appliedFields = [];
    const fieldKeys = ['location', 'crew', 'people', 'pending', 'work', 'safety'];

    for (const key of fieldKeys) {
      if (!correction.explicit[key]) continue;
      if (!String(correction.fields[key] || '').trim()) continue;
      merged.fields[key] = correction.fields[key];
      if (key === 'location') merged.location = correction.location;
      else if (key === 'work') merged.work = correction.work;
      else merged[key] = correction[key];
      merged.explicit[key] = true;
      merged.uncertain = (merged.uncertain || []).filter((item) => item.field !== key);
      appliedFields.push(key);
    }

    // A correction such as "electrical 6 aaye" resolves a matching pending
    // arrival without touching the other pending items.
    if (correction.explicit.crew && correction.crew.length && merged.pending) {
      const presentRoles = new Set(correction.crew.map((item) => item.role));
      const before = merged.pending.length;
      merged.pending = merged.pending.filter((item) => !(item.role && presentRoles.has(item.role)));
      if (merged.pending.length !== before) {
        merged.fields.pending = formatPendingText(merged.pending);
        merged.explicit.pending = true;
        appliedFields.push('pending');
      }
    }
    if (correction.explicit.people && correction.people.length && merged.pending) {
      const presentNames = new Set(correction.people.filter((person) => person.status !== 'pending').map((person) => person.name.toLowerCase()));
      const before = merged.pending.length;
      merged.pending = merged.pending.filter((item) => !presentNames.has(String(item.label).toLowerCase()));
      if (merged.pending.length !== before) {
        merged.fields.pending = formatPendingText(merged.pending);
        merged.explicit.pending = true;
        appliedFields.push('pending');
      }
    }

    const uniqueApplied = [...new Set(appliedFields)];
    if (!uniqueApplied.length) {
      return {
        changed: false,
        draft: current,
        appliedFields: [],
        message: 'No field changed. Try “Shekhar present”, “12 mason” or “scaffolding check”.'
      };
    }

    merged.uncertain = (merged.uncertain || []).filter((item) => item.field === 'general' ? true : !uniqueApplied.includes(item.field));
    if (!merged.uncertain.length) {
      merged.confidence = 'high';
      merged.confidenceLabel = 'HIGH CONFIDENCE';
    } else {
      merged.confidence = merged.uncertain.length > 1 ? 'low' : 'medium';
      merged.confidenceLabel = merged.confidence === 'low' ? 'LOW CONFIDENCE' : 'REVIEW NEEDED';
    }
    merged.readback = generateReadback(merged.fields, merged.language, merged);
    merged.transcript = String(current.transcript || '') + ' → ' + normalize(correctionText);
    return { changed: true, draft: merged, appliedFields: uniqueApplied, message: 'Correction applied. Other fields were preserved.' };
  }

  function fieldsFromDraft(draft) {
    return {
      location: draft.fields.location,
      crew: draft.fields.crew,
      people: draft.fields.people,
      pending: draft.fields.pending,
      work: draft.fields.work,
      safety: draft.fields.safety
    };
  }

  return {
    parseTranscript,
    parseFields,
    mergeCorrection,
    generateReadback,
    fieldsFromDraft,
    parseCrew,
    parsePeople,
    parsePending,
    parseSafety,
    parseLocation,
    normalize,
    detectLanguage,
    ROLE_DEFS,
    ROLE_BY_KEY,
    SAFETY_TERMS,
    WORK_TERMS,
    KNOWN_NAMES
  };
});
