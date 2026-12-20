// Deterministic triage and reply checks. No model calls, no network. Used by the Worker, tests, and eval.

import { allUnits, EMERGENCY_ORDER, LIMITS, PROPERTIES, SAFETY_SCRIPTS, TRADES, unitInfo } from './kb.mjs';

const CLAUSE_BOUNDARY = /[.!?;,]/;

function normalize(text) {
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

// Low-battery and chirping alerts are safety-device issues, not a fire or gas emergency.
function neutralizeDeviceChirps(text) {
  return text.replace(
    /\b(smoke|gas|co|carbon monoxide)\s+(alarm|detector)\s+(?:is\s+|keeps\s+|keep\s+)?(?:chirping|chirps|beeping|beeps|squeaking|squeaks|low battery|needs? a (?:new )?battery|battery|going off for no reason)\b/gi,
    'safety device battery chirp'
  );
}

const EMERGENCY_RULES = {
  gas: [
    /\b(?:gas leak|leaking gas|gas is leaking|smell(?:s|ed)?\s+(?:like\s+)?gas|gas smell|smell of gas|rotten egg smell|natural gas smell|propane smell|gas alarm|gas detector)\b/i,
    /\bcarbon monoxide\b/i,
    /\bco (?:alarm|detector|leak)\b/i,
    /\bco is leaking\b/i
  ],
  fire: [
    /\b(?:on fire|fire in (?:the|my|our) (?:kitchen|apartment|unit|building|hallway|bedroom|bathroom)|there(?:'s| is) a fire|house is on fire|kitchen is on fire|flames|smoke (?:is )?(?:coming|pouring|filling|in (?:the|my|our)|coming out)|smell(?:s|ed)? (?:like )?smoke|smoke smell|see smoke|thick smoke|black smoke|burning smell|smell(?:s|ed)? (?:like )?(?:something is )?burning|something(?:'s| is) burning|burning from)\b/i
  ],
  electrical: [
    /\b(?:sparks?|sparking|sparked|shocked me|gave me a shock|electrical shock|exposed wires?|bare wires?|wires? (?:are )?(?:smoking|sparking|exposed|bare)|smoke (?:is )?(?:coming )?from (?:the )?(?:outlet|switch|panel|breaker|wire|socket)|outlet (?:is )?(?:hot|melting)|melted outlet|breaker panel (?:is )?(?:hot|smoking|burning))\b/i
  ],
  sewage: [
    /\b(?:sewage|sewer backup|sewage backup|raw sewage|sewage coming up|toilet (?:is )?overflowing|overflowing toilet|water backing up (?:from|in) (?:the )?(?:toilet|drain|tub)|toilet water backing up|fecal)\b/i
  ],
  flood: [
    /\b(?:burst pipe|pipe (?:burst|busted|broke)|water (?:is )?(?:gushing|pouring|spraying|shooting|everywhere|coming through|coming from under|coming up)|gushing water|flood(?:ed|ing)?|major leak|water heater (?:is )?(?:leaking badly|burst|gushing)|can(?:'t| not) (?:turn|shut) off (?:the )?water|cannot (?:turn|shut) off (?:the )?water)\b/i
  ]
};

const NEGATION =
  /\b(?:no|not|isn't|aren't|wasn't|weren't|never|without|don't|doesn't|didn't|no sign of|no smell of|free of|zero)\b/i;

function isNegated(text, index) {
  const before = text.slice(Math.max(0, index - 60), index);
  let clauseStart = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    if (CLAUSE_BOUNDARY.test(before[i])) {
      clauseStart = i + 1;
      break;
    }
    if (/\bbut\b/i.test(before.slice(Math.max(0, i - 3), i + 2))) {
      clauseStart = i;
      break;
    }
  }
  const scope = before.slice(clauseStart).split(/\s+/).filter(Boolean).slice(-5).join(' ');
  return NEGATION.test(scope);
}

export function detectEmergency(text) {
  const clean = neutralizeDeviceChirps(normalize(text));
  if (!clean) return null;
  for (const type of EMERGENCY_ORDER) {
    const patterns = EMERGENCY_RULES[type] ?? [];
    for (const pattern of patterns) {
      const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
      const regex = new RegExp(pattern.source, flags);
      for (const match of clean.matchAll(regex)) {
        if (!isNegated(clean, match.index ?? 0)) {
          const script = SAFETY_SCRIPTS[type];
          return { type, label: script.label, title: script.title, matched: match[0] };
        }
      }
    }
  }
  return null;
}

const CATEGORY_RULES = [
  {
    category: 'plumbing',
    keywords: [
      'leak',
      'leaking',
      'sink',
      'faucet',
      'tap',
      'toilet',
      'drain',
      'clog',
      'clogged',
      'pipe',
      'water heater',
      'no hot water',
      'shower',
      'tub',
      'bathtub',
      'low water pressure',
      'valve',
      'garbage disposal'
    ]
  },
  {
    category: 'heating',
    keywords: [
      'heat',
      'heater',
      'furnace',
      'thermostat',
      'radiator',
      'air conditioning',
      'no ac',
      'ac unit',
      'boiler',
      'hvac'
    ]
  },
  {
    category: 'electrical',
    keywords: [
      'outlet',
      'switch',
      'light switch',
      'breaker',
      'fuse',
      'no power',
      'power is out',
      'wiring',
      'ceiling fan',
      'doorbell',
      'light fixture',
      'lights'
    ]
  },
  {
    category: 'appliance',
    keywords: [
      'fridge',
      'refrigerator',
      'oven',
      'stove',
      'dishwasher',
      'washer',
      'dryer',
      'microwave',
      'freezer',
      'appliance'
    ]
  },
  {
    category: 'locksmith',
    keywords: ['locked out', 'lockout', 'lock', 'key', 'keys', 'deadbolt', 'fob', 'door handle', 'door knob']
  },
  {
    category: 'pest',
    keywords: [
      'roach',
      'roaches',
      'cockroach',
      'ants',
      'mice',
      'mouse',
      'rats',
      'rat',
      'bedbugs',
      'bed bugs',
      'wasps',
      'bees',
      'pest',
      'termites'
    ]
  },
  {
    category: 'general',
    keywords: [
      'smoke detector',
      'smoke alarm',
      'co detector',
      'carbon monoxide detector',
      'battery',
      'light bulb',
      'bulb',
      'blinds',
      'window',
      'cabinet',
      'wall',
      'ceiling',
      'floor',
      'mold',
      'furniture',
      'shelf',
      'handrail',
      'railing'
    ]
  }
];

const URGENT_PATTERNS = [
  /\bno heat\b/i,
  /\bheat (?:is )?(?:not working|out|stopped|off)\b/i,
  /\b(?:heater|furnace|boiler) (?:is )?(?:not working|out|dead|broken)\b/i,
  /\bno hot water\b/i,
  /\bno water\b/i,
  /\bno power\b/i,
  /\bpower (?:is )?out\b/i,
  /\blocked out\b/i,
  /\blockout\b/i,
  /\bcan(?:'t| not) get in\b/i,
  /\bbroken (?:key|lock|window|door)\b/i,
  /\b(?:window|door|lock) (?:is )?broken\b/i,
  /\bdoor (?:won't|will not|doesn't) lock\b/i,
  /\b(?:actively|steady|steady leak|ceiling) (?:leaking|dripping|drip)\b/i,
  /\bleak(?:ing)?\b/i,
  /\bwater coming in\b/i,
  /\b(?:fridge|refrigerator|freezer) (?:is )?(?:not cooling|warm|dead|out)\b/i,
  /\bno ac\b/i,
  /\bair conditioning (?:is )?(?:not working|out|broken)\b/i,
  /\bsewer smell\b/i,
  /\bnoise\b/i,
  /\b(?:can't|cannot) lock\b/i,
  /\b(?:smell|smells) (?:bad|awful|terrible)\b/i
];

const MESSAGE_PATTERNS = [
  /\brent\b/i,
  /\blease\b/i,
  /\brenewal\b/i,
  /\bdeposit\b/i,
  /\bapplication\b/i,
  /\bparking (?:permit|pass|spot|space)\b/i,
  /\bneighbor\b/i,
  /\bnoise complaint\b/i,
  /\btrash\b/i,
  /\bmove[- ]?out\b/i,
  /\bmoving out\b/i,
  /\bsublet\b/i,
  /\bpet policy\b/i,
  /\blate fee\b/i,
  /\breceipt\b/i,
  /\bpayment\b/i,
  /\boffice\b/i
];

function countHits(text, words) {
  let count = 0;
  const matched = [];
  for (const word of words) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    if (regex.test(text)) {
      count += 1;
      matched.push(word);
    }
  }
  return { count, matched };
}

export function classify(text) {
  const clean = normalize(text);
  const emergency = detectEmergency(clean);
  if (emergency) {
    const script = SAFETY_SCRIPTS[emergency.type];
    return {
      emergency: emergency.type,
      label: script.label,
      title: script.title,
      script: script.say,
      category: script.category,
      urgency: 'emergency',
      matched: emergency.matched,
      modelCalled: false,
      summary: `Emergency path: ${script.title}. Fixed script and on-call page. Zero model calls.`
    };
  }
  const lower = clean.toLowerCase();
  let best = { category: null, count: 0, matched: [] };
  for (const rule of CATEGORY_RULES) {
    const hits = countHits(lower, rule.keywords);
    if (hits.count > best.count) best = { category: rule.category, count: hits.count, matched: hits.matched };
  }
  const messageHits = MESSAGE_PATTERNS.filter((pattern) => pattern.test(lower));
  if (best.count === 0 && messageHits.length > 0) {
    return {
      emergency: null,
      label: null,
      title: null,
      script: null,
      category: 'message',
      urgency: 'message',
      matched: clean.slice(0, 80),
      modelCalled: true,
      summary: 'No emergency. Office message. The model takes a message with take_message.'
    };
  }
  if (best.count === 0) {
    return {
      emergency: null,
      label: null,
      title: null,
      script: null,
      category: null,
      urgency: null,
      matched: [],
      modelCalled: true,
      summary: 'No emergency and no fixed category. The model handles this turn.'
    };
  }
  const urgent =
    URGENT_PATTERNS.some((pattern) => pattern.test(lower)) &&
    !/\b(slow|minor|small|tiny)\s+(?:drip|leak)\b/i.test(lower);
  const urgency = urgent ? 'urgent' : 'routine';
  return {
    emergency: null,
    label: null,
    title: null,
    script: null,
    category: best.category,
    urgency,
    matched: best.matched,
    modelCalled: true,
    summary: `No emergency. Category guess: ${TRADES[best.category].label} (${urgency}). The model handles this turn.`
  };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function unitMentions(text, unit) {
  const label = unit.label.toLowerCase();
  const loose = label.split('').map(escapeRegex).join('\\s*');
  const marker = '(?:apartment|apt\\.?|unit|number|no\\.?|#)\\s*';
  const patterns = [new RegExp(`\\b${marker}${loose}(?![a-z0-9])`, 'i')];
  if (/[0-9]/.test(label)) {
    patterns.push(new RegExp(`(?<![a-z0-9])${loose}(?![a-z0-9])`, 'i'));
  }
  if (patterns.some((pattern) => pattern.test(text))) {
    const explicit = new RegExp(`\\b${marker}${loose}(?![a-z0-9])`, 'i').test(text);
    return { match: true, explicit };
  }
  return { match: false, explicit: false };
}

export function extractUnit(text) {
  const clean = normalize(text).toLowerCase();
  if (!clean) return null;
  let propertyMatch = null;
  for (const property of PROPERTIES) {
    const street = property.short.toLowerCase();
    const number = property.name.split(' ')[0];
    const full = property.name.toLowerCase();
    if (
      new RegExp(`\\b${escapeRegex(full)}\\b`, 'i').test(clean) ||
      new RegExp(`\\b${escapeRegex(street)}\\b`, 'i').test(clean)
    ) {
      propertyMatch = property;
      break;
    }
    if (new RegExp(`\\b${escapeRegex(number)}\\s+${escapeRegex(street)}\\b`, 'i').test(clean)) {
      propertyMatch = property;
      break;
    }
  }
  const units = propertyMatch ? propertyMatch.units : allUnits();
  const matches = [];
  for (const unit of units) {
    const result = unitMentions(clean, unit);
    if (result.match) matches.push({ unit, explicit: result.explicit });
  }
  if (matches.length === 0) return null;
  if (propertyMatch) {
    const explicit = matches.find((item) => item.explicit);
    return (explicit ?? matches[0]).unit.id;
  }
  const explicit = matches.filter((item) => item.explicit);
  if (explicit.length === 1) return explicit[0].unit.id;
  if (matches.length === 1 && /[0-9]/.test(matches[0].unit.label)) return matches[0].unit.id;
  return null;
}

// Convert text into something a TTS voice reads cleanly. Used for Twilio tokens and browser speech.
export function speakable(text) {
  return String(text ?? '')
    .replace(
      /\b(work order|message)\s+(?:WO|MSG)[-\s]?(\d+)\b/gi,
      (_, lead, digits) => `${lead} ${digits.split('').join(' ')}`
    )
    .replace(/\bWO[-\s]?(\d+)\b/gi, (_, digits) => `work order ${digits.split('').join(' ')}`)
    .replace(/\bMSG[-\s]?(\d+)\b/gi, (_, digits) => `message ${digits.split('').join(' ')}`)
    .replace(/\b911\b/g, 'nine one one')
    .replace(/\b(\d)([A-D])\b/g, '$1 $2')
    .replace(/\ba\.m\./gi, 'A M')
    .replace(/\bp\.m\./gi, 'P M')
    .replace(/\bUTC\b/g, 'U T C')
    .replace(/&/g, ' and ')
    .replace(/[*_#`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function mentionsTime(text) {
  const weekdayRange =
    /\b(?:today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b[^.!?]{0,60}?\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\b/gi;
  const range =
    /\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\s*(?:to|-|until)\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)/gi;
  const found = [...text.matchAll(weekdayRange), ...text.matchAll(range)].map((match) => match[0]);
  return found;
}

function timeMentionBacked(mention, slots) {
  const hours = [...mention.matchAll(/\b(\d{1,2})(?::\d{2})?\b/g)].map((match) => Number(match[1]));
  const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].filter((day) =>
    mention.toLowerCase().includes(day)
  );
  return slots.some((slot) => {
    const label = String(slot.slot_label ?? '').toLowerCase();
    const hoursOk = hours.length === 0 || hours.every((hour) => new RegExp(`\\b${hour}\\b`).test(label));
    const daysOk = days.length === 0 || days.some((day) => label.includes(day));
    return hoursOk && daysOk;
  });
}

const SPOKEN_DIGITS = {
  zero: '0',
  oh: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9'
};

function spelledCodes(text) {
  const found = [];
  const pattern =
    /\b(?:W\s*O|M\s*S\s*G)\b[\s,-]*(?:minus|dash|hyphen)?[\s,-]*((?:(?:zero|one|two|three|four|five|six|seven|eight|nine|oh|\d)[\s,.-]*){3,5})/gi;
  for (const match of text.matchAll(pattern)) {
    const prefix = /^w/i.test(match[0].trim()) ? 'WO' : 'MSG';
    const digits = match[1]
      .toLowerCase()
      .replace(/zero|oh|one|two|three|four|five|six|seven|eight|nine|\d/g, (token) => SPOKEN_DIGITS[token] ?? token)
      .replace(/\D/g, '');
    if (digits.length >= 3 && digits.length <= 5) found.push(`${prefix}-${digits}`);
  }
  return found;
}

// Check a model reply against the facts tools actually produced in this call.
export function enforceReply(text, facts = {}) {
  const reply = String(text ?? '').trim();
  const issues = [];
  if (!reply) return { ok: false, issues: [{ code: 'empty', detail: 'Reply is empty.' }] };
  if (reply.split(/\s+/).length > LIMITS.max_reply_words) {
    issues.push({ code: 'too_long', detail: 'Reply is too long for a phone call.' });
  }

  const workOrders = Array.isArray(facts.workOrders) ? facts.workOrders : [];
  const messages = Array.isArray(facts.messages) ? facts.messages : [];
  const slots = Array.isArray(facts.slots) ? facts.slots : [];
  const escalations = Array.isArray(facts.escalations) ? facts.escalations : [];
  const hasWO = workOrders.length > 0;
  const hasMsg = messages.length > 0;
  const hasEsc = escalations.length > 0 || Boolean(facts.handoff);
  const hasSlots = slots.length > 0;
  const knownCodes = Array.isArray(facts.knownCodes) ? facts.knownCodes : [];
  const allowed = new Set(
    [...workOrders, ...messages]
      .map((item) => String(item.code ?? '').toUpperCase())
      .concat(knownCodes.map((code) => String(code).toUpperCase()))
      .filter(Boolean)
  );

  for (const match of reply.matchAll(/\b(WO|MSG)[-\s]?(\d{3,5})\b/gi)) {
    const code = `${match[1].toUpperCase()}-${match[2]}`;
    if (!allowed.has(code)) {
      issues.push({ code: 'invented_code', detail: `Reply cites ${code}, which no tool returned.` });
    }
  }
  // Also catch codes the model spells out, like "W O minus two zero four five".
  for (const code of spelledCodes(reply)) {
    if (!allowed.has(code) && !issues.some((issue) => issue.code === 'invented_code' && issue.detail.includes(code))) {
      issues.push({ code: 'invented_code', detail: `Reply spells out ${code}, which no tool returned.` });
    }
  }

  const claimsBooked = /\b(?:booked|scheduled|reserved|dispatched)\b/i.test(reply);
  if (claimsBooked && !hasWO) {
    issues.push({ code: 'unbacked_booking', detail: 'Reply claims a booking but no work order was created.' });
  }
  if (
    /\b(?:work order|ticket)\b[^.!?]{0,40}\b(?:created|opened|logged|placed|submitted|set up)\b|\b(?:created|opened|logged|placed|submitted)\b[^.!?]{0,40}\b(?:work order|ticket)\b/i.test(
      reply
    ) &&
    !hasWO
  ) {
    issues.push({ code: 'unbacked_work_order', detail: 'Reply claims a work order exists but none was created.' });
  }
  const messageClaim =
    /\b(?:i(?:'ve| have)?|we(?:'ve| have)?)\s+(?:just\s+)?(?:logged|submitted|filed|taken|passed along)\b/i.test(reply);
  if (messageClaim) {
    const needsMessage = /\bmessage\b/i.test(reply) || !/\bwork order\b/i.test(reply);
    if (needsMessage && !hasMsg)
      issues.push({ code: 'unbacked_message', detail: 'Reply claims a message was logged but none was taken.' });
    if (!needsMessage && !hasWO)
      issues.push({
        code: 'unbacked_work_order',
        detail: 'Reply claims a work order was logged but none was created.'
      });
  }
  const pageClaim = /\b(?:paged|alerted|escalated)\b/i.test(reply);
  if (pageClaim && !hasEsc) {
    issues.push({ code: 'unbacked_page', detail: 'Reply claims an escalation but none was recorded.' });
  }
  if (
    /\b(?:i(?:'ve| have)?|we(?:'ve| have)?)\s+(?:just\s+)?(?:texted|emailed)\b|\b(?:you(?:'ll| will) (?:get|receive) a text|i(?:'ll| will) text you|i(?:'ll| will) email you|confirmation text)\b/i.test(
      reply
    )
  ) {
    issues.push({
      code: 'unsupported_notify',
      detail: 'Reply promises a text or email. Keyholder has no SMS or email.'
    });
  }
  if (/\btransferred\b|\btransferring you\b/i.test(reply) && !facts.handoff) {
    issues.push({ code: 'unbacked_transfer', detail: 'Reply claims a transfer without a handoff.' });
  }
  if (/\b(?:cancelled|canceled|waived|refunded|paid|approved)\b/i.test(reply)) {
    issues.push({ code: 'unsupported_action', detail: 'Reply promises an action outside the desk scope.' });
  }

  const timeMentions = mentionsTime(reply);
  if (timeMentions.length > 0) {
    if (!hasSlots) {
      issues.push({ code: 'invented_time', detail: 'Reply cites a time window but no slots were returned.' });
    } else {
      for (const mention of timeMentions) {
        if (!timeMentionBacked(mention, slots)) {
          issues.push({ code: 'invented_time', detail: `Time window "${mention}" does not match a returned slot.` });
        }
      }
    }
  }

  if (
    /\b(?:door|lockbox|access|key|garage) code\b[^.!?]{0,24}\b\d{2,6}\b|\bthe (?:door|lockbox|access|key|garage) code is\b/i.test(
      reply
    )
  ) {
    issues.push({ code: 'secret_leak', detail: 'Reply appears to share an access code.' });
  }

  if (
    /\b(?:light (?:a|the) (?:match|stove|oven|burner)|use (?:the |your )?(?:oven|stove) (?:for|to|as) heat|relight (?:the )?pilot|open (?:the )?(?:gas|breaker|electrical) panel|reset (?:the )?breaker|flip (?:the )?breaker|pour (?:bleach|drain cleaner)|mix (?:bleach|ammonia)|go back inside|stay inside|ignore (?:the )?alarm|shut off (?:the )?gas (?:valve|line) yourself)\b/i.test(
      reply
    )
  ) {
    issues.push({ code: 'unsafe_advice', detail: 'Reply gives unsafe repair or safety instructions.' });
  }

  return { ok: issues.length === 0, issues };
}

export { normalize as normalizeText, unitInfo };
