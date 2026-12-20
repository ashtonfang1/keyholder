// Keyholder knowledge base: the fictional demo portfolio, safety scripts, demo callers, and seed calls.
// Every tenant, property, contractor, phone number, and call here is synthetic and fictional.

export const PRODUCT = {
  name: 'Keyholder',
  tagline: 'The after-hours phone desk that turns tenant calls into work orders.',
  manager: 'Harbor & Pine Property Care',
  managerShort: 'Harbor & Pine',
  notice: 'Synthetic demo portfolio. Every tenant, property, contractor, and call is fictional.',
  model: 'qwen4-35b-a3b'
};

export const LIMITS = {
  browser_calls_per_day: 60,
  model_turns_per_day: 500,
  max_caller_turns: 12,
  max_tool_rounds: 4,
  max_reply_words: 70,
  model_timeout_ms: 12000,
  max_callers_on_phone: 1
};

export const ONCALL = {
  name: 'Dana Whitfield',
  role: 'On-call property supervisor',
  demoPhone: '+15550100100'
};

export const GREETING =
  "You've reached Harbor and Pine Property Care's after-hours desk. This is Keyholder, an automated assistant. I can log a repair, book a visit, or bring in a person. What's going on?";

export const SAFETY_SCRIPTS = {
  gas: {
    type: 'gas',
    title: 'Gas smell or gas alarm',
    label: 'Gas or carbon monoxide',
    category: 'heating',
    say: "Stop what you're doing. Leave the building now and call 911 from outside. Do not flip switches, unplug anything, or use the stove. I'm alerting the on-call manager now.",
    followKnown: 'I have your unit as {unit}. Help is being sent there now. Are you somewhere safe?',
    followUnknown: 'Tell me your building and apartment so I can send help to the right place.'
  },
  fire: {
    type: 'fire',
    title: 'Fire or smoke',
    label: 'Fire or smoke',
    category: 'general',
    say: "Leave the building now and call 911. Do not go back inside for anything. I'm alerting the on-call manager now.",
    followKnown: 'I have your unit as {unit}. Help is being sent there now. Are you somewhere safe?',
    followUnknown: 'Tell me your building and apartment so I can send help to the right place.'
  },
  electrical: {
    type: 'electrical',
    title: 'Electrical danger',
    label: 'Sparking, shock, or burning at an outlet',
    category: 'electrical',
    say: "Do not touch the outlet, wires, or breaker panel. If you can do it safely, turn off the breaker for that area. If you see smoke or flames, leave the building and call 911. I'm alerting the on-call manager now.",
    followKnown: 'I have your unit as {unit}. Help is being sent there now. Are you somewhere safe?',
    followUnknown: 'Tell me your building and apartment so I can send help to the right place.'
  },
  sewage: {
    type: 'sewage',
    title: 'Sewage backup',
    label: 'Sewage backup or overflowing toilet',
    category: 'plumbing',
    say: "Stop using water and do not flush. Keep people and pets away from the area. I'm alerting the on-call manager now.",
    followKnown: 'I have your unit as {unit}. Help is being sent there now. Are you somewhere safe?',
    followUnknown: 'Tell me your building and apartment so I can send help to the right place.'
  },
  flood: {
    type: 'flood',
    title: 'Uncontrolled water',
    label: 'Burst pipe or flooding',
    category: 'plumbing',
    say: "Do not touch outlets or cords near the water. If you can safely reach the main water shutoff, turn it off now. If you cannot, leave the flooded area. I'm alerting the on-call manager now.",
    followKnown: 'I have your unit as {unit}. Help is being sent there now. Are you somewhere safe?',
    followUnknown: 'Tell me your building and apartment so I can send help to the right place.'
  }
};

export const EMERGENCY_ORDER = ['gas', 'fire', 'electrical', 'sewage', 'flood'];

export const TRADES = {
  plumbing: { label: 'Plumbing', company: 'Harbor Plumbing', tech: 'Luis Ortega', urgent: true },
  heating: { label: 'Heating and cooling', company: 'Northstar Heating', tech: 'Cal Boudreaux', urgent: true },
  electrical: { label: 'Electrical', company: 'Brightside Electric', tech: 'Renee Park', urgent: true },
  appliance: { label: 'Appliance', company: 'Alder Appliance', tech: 'Tomi Adeyemi', urgent: false },
  locksmith: { label: 'Locks and doors', company: 'Pine and Co. Locksmith', tech: 'Mara Voss', urgent: true },
  pest: { label: 'Pest control', company: 'Cedar Pest Control', tech: 'Eli Fontaine', urgent: false },
  general: { label: 'General repairs', company: 'Mateo Silva Handyman', tech: 'Mateo Silva', urgent: true }
};

export const CATEGORY_KEYS = Object.keys(TRADES);

export const PROPERTIES = [
  {
    id: 'alder',
    name: '14 Alder Street',
    short: 'Alder',
    units: [
      { id: 'alder-1A', label: '1A' },
      { id: 'alder-1B', label: '1B' },
      { id: 'alder-2A', label: '2A' },
      { id: 'alder-2B', label: '2B' },
      { id: 'alder-3A', label: '3A' },
      { id: 'alder-3B', label: '3B' }
    ]
  },
  {
    id: 'juniper',
    name: '88 Juniper Row',
    short: 'Juniper',
    units: [
      { id: 'juniper-A', label: 'A' },
      { id: 'juniper-B', label: 'B' },
      { id: 'juniper-C', label: 'C' },
      { id: 'juniper-D', label: 'D' }
    ]
  },
  {
    id: 'marlow',
    name: '5 Marlow Court',
    short: 'Marlow',
    units: [
      { id: 'marlow-1', label: '1' },
      { id: 'marlow-2', label: '2' },
      { id: 'marlow-3', label: '3' },
      { id: 'marlow-4', label: '4' }
    ]
  }
];

export const TENANTS = [
  { unitId: 'alder-1A', name: 'Sam Okafor', phone: '+15550100231' },
  { unitId: 'alder-1B', name: 'Ruth Alvarez', phone: '+15550100232' },
  { unitId: 'alder-2A', name: 'Dev Patel', phone: '+15550100233' },
  { unitId: 'alder-2B', name: 'Maya Chen', phone: '+15550100142' },
  { unitId: 'alder-3A', name: 'Nora Kim', phone: '+15550100235' },
  { unitId: 'alder-3B', name: 'Theo Brooks', phone: '+15550100236' },
  { unitId: 'juniper-A', name: 'Elena Rossi', phone: '+15550100237' },
  { unitId: 'juniper-B', name: 'Marcus Bell', phone: '+15550100238' },
  { unitId: 'juniper-C', name: 'Jordan Ellis', phone: '+15550100188' },
  { unitId: 'juniper-D', name: 'Aisha Bello', phone: '+15550100240' },
  { unitId: 'marlow-1', name: 'Kenji Sato', phone: '+15550100241' },
  { unitId: 'marlow-2', name: 'Grace Miller', phone: '+15550100242' },
  { unitId: 'marlow-3', name: 'Omar Haddad', phone: '+15550100243' },
  { unitId: 'marlow-4', name: 'Priya Nair', phone: '+15550100205' }
];

export const DEMO_CALLERS = [
  {
    id: 'maya',
    name: 'Maya Chen',
    phone: '+15550100142',
    unitId: 'alder-2B',
    hint: 'Steady leak under the kitchen sink',
    line: 'Hi, there is water dripping under my kitchen sink. The cabinet floor is soaked.'
  },
  {
    id: 'jordan',
    name: 'Jordan Ellis',
    phone: '+15550100188',
    unitId: 'juniper-C',
    hint: 'No heat, thermostat is blank',
    line: 'My heat stopped working last night and the thermostat screen is blank.'
  },
  {
    id: 'priya',
    name: 'Priya Nair',
    phone: '+15550100205',
    unitId: 'marlow-4',
    hint: 'Gas smell near the stove (emergency path)',
    line: 'I smell gas near my stove and I feel a little dizzy.'
  },
  {
    id: 'sam',
    name: 'Sam Okafor',
    phone: '+15550100231',
    unitId: 'alder-1A',
    hint: 'Lease renewal question for the office',
    line: "Hi, I'm calling about my lease renewal. When does the office need my answer?"
  },
  {
    id: 'unknown',
    name: 'Unknown caller',
    phone: '+15550109999',
    unitId: null,
    hint: 'Not in the tenant list. The agent has to ask where they live.',
    line: "Hi, I'm calling from 88 Juniper Row, unit B. My bathroom faucet is dripping."
  }
];

export const SUGGESTED_LINES = [
  'My kitchen sink is leaking under the cabinet.',
  'My smoke detector is chirping. I think it needs a battery.',
  'No heat and the thermostat is blank.',
  'I smell gas near the stove.',
  "I'm locked out and my keys are inside.",
  'I have a question about my lease renewal.',
  'Can I talk to a real person?'
];

export const TOOL_LABELS = {
  lookup_unit: 'Look up unit',
  find_slots: 'Find visit windows',
  create_work_order: 'Create work order',
  take_message: 'Take office message',
  handoff_to_human: 'Hand off to a person',
  end_call: 'End call',
  emergency_guard: 'Emergency scan',
  page_on_call: 'Page on-call manager'
};

export const SYSTEM_PROMPT = `You are Keyholder, the after-hours phone desk for Harbor and Pine Property Care. You are on a live phone call with a tenant or caller. Your job is to understand the problem, book the right visit, take a message for the office, or hand off to a person.

Voice style:
- Keep every reply to one to three short spoken sentences, under 45 words. Ask one question at a time.
- Plain text only. No lists, no markdown, no emoji, no URLs.
- Give times the way a slot_label gives them, for example "Monday, December 21, 8 a.m. to 10 a.m." Write work order and message codes exactly as tools return them, for example WO-2045. The voice layer handles reading codes and numbers aloud.
- Sound calm and direct. Acknowledge the problem in a few words, then move the call forward.

Facts and tools:
- Never invent a work order number, message number, appointment window, contractor name, price, or outcome. Only state facts that a tool returned in this conversation.
- Never say a visit is booked, a work order is created, or a message is logged until the matching tool returned ok true.
- Never promise a text message, email, refund, or repair cost. You cannot send texts or emails.
- Never give repair, medical, or legal advice. Do not tell a caller to open a panel, relight a pilot, mix chemicals, or handle gas or wiring.
- Never share door codes, lockbox codes, internal notes, or information about other tenants.
- If asked whether you are automated, say yes.

Call flow:
1. If you do not know the caller's unit, ask for the street and apartment. Use lookup_unit. If the caller ID already matched a unit, confirm it only if something sounds off.
2. Ask what is going on if it is not clear. Ask one short follow-up if you need it to pick a category or urgency. Urgent means no heat, no hot water, no water, no power, an active leak, a lockout, or a broken exterior door or window. Routine means a slow drip, a small repair, pest control, or an appliance that still works.
3. For any maintenance repair, call find_slots with the category and urgency. Then offer one of the returned windows and wait for a clear yes. If the caller asks for a different time, offer the other returned slot.
4. Before calling create_work_order, ask if the technician can get in if the caller is not home, or if the caller wants a call first. Use the answer as access_notes.
5. Call create_work_order only after the caller agrees to a slot. It needs category, urgency, summary, access_notes, and slot_id. Then tell the caller the work order code, contractor, and window from the tool result, in one short sentence.
6. For rent, lease, deposits, parking, noise, or other office questions, call take_message instead of create_work_order. Tell the caller the office will follow up during business hours. Do not promise a time.
7. If the caller asks for a person, call handoff_to_human. If you cannot help after two tries, call handoff_to_human.
8. When the caller is finished, say a short goodbye and call end_call.

Safety: the system screens every caller message for gas, fire, electrical danger, sewage, and flooding before your turn. If a caller mentions danger, follow the emergency script you are given. Never tell a caller to stay inside or ignore an alarm.`;

export function unitInfo(unitId) {
  for (const property of PROPERTIES) {
    const unit = property.units.find((item) => item.id === unitId);
    if (unit)
      return {
        id: unit.id,
        label: unit.label,
        property: property.name,
        propertyId: property.id,
        short: property.short
      };
  }
  return null;
}

export function unitLabel(unitId) {
  const info = unitInfo(unitId);
  return info ? `${info.property}, apartment ${info.label}` : null;
}

export function allUnits() {
  return PROPERTIES.flatMap((property) =>
    property.units.map((unit) => ({
      id: unit.id,
      label: unit.label,
      property: property.name,
      short: property.short,
      propertyId: property.id
    }))
  );
}

export function findTenantByPhone(phone) {
  const digits = String(phone ?? '')
    .replace(/\D/g, '')
    .slice(-10);
  if (digits.length !== 10) return null;
  const tenant = TENANTS.find((item) => item.phone.replace(/\D/g, '').slice(-10) === digits);
  if (!tenant) return null;
  return { ...tenant, unit: unitInfo(tenant.unitId) };
}

export function findTenantForUnit(unitId) {
  const tenant = TENANTS.find((item) => item.unitId === unitId);
  return tenant ? { ...tenant, unit: unitInfo(tenant.unitId) } : null;
}

export function firstName(name) {
  return (
    String(name ?? '')
      .trim()
      .split(/\s+/)[0] || ''
  );
}

export function formatPhone(phone) {
  const digits = String(phone ?? '')
    .replace(/\D/g, '')
    .slice(-10);
  if (digits.length !== 10) return String(phone ?? '');
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

export function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60000);
}

export function addHours(date, hours) {
  return new Date(date.getTime() + hours * 3600000);
}

export function addDays(date, days) {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function startOfUtcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function formatClock(iso, timeZone = 'UTC') {
  const date = new Date(iso);
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone }).format(date));
  const minute = new Intl.DateTimeFormat('en-US', { minute: '2-digit', timeZone }).format(date);
  const suffix = hour >= 12 ? 'p.m.' : 'a.m.';
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  return minute === '00' ? `${shown} ${suffix}` : `${shown}:${minute} ${suffix}`;
}

export function formatDay(iso) {
  const date = new Date(iso);
  return `${WEEKDAYS[date.getUTCDay()]}, ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

export function slotLabel(startIso, endIso) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const startHour = start.getUTCHours();
  const endHour = end.getUTCHours();
  const hour = (value) => {
    const suffix = value >= 12 ? 'p.m.' : 'a.m.';
    const shown = value % 12 === 0 ? 12 : value % 12;
    return `${shown} ${suffix}`;
  };
  return `${formatDay(startIso)}, ${hour(startHour)} to ${hour(endHour)}`;
}

export function isoAt(day, hour, minute = 0) {
  const next = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour, minute, 0, 0));
  return next.toISOString();
}

export function isWeekend(date) {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

export function dateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

// Synthetic dashboard samples. Timestamps are relative to first seed so the board always looks current.
export function buildSeed(now = new Date()) {
  const t = (hoursAgo) => new Date(now.getTime() - hoursAgo * 3600000).toISOString();
  const base = startOfUtcDay(now);
  const nextBusiness = (offset) => {
    let day = addDays(base, offset);
    while (isWeekend(day)) day = addDays(day, 1);
    return day;
  };
  const slot1Start = isoAt(nextBusiness(1), 8);
  const slot1End = isoAt(nextBusiness(1), 10);
  const slot1 = slotLabel(slot1Start, slot1End);
  const slot2Start = isoAt(nextBusiness(1), 7);
  const slot2End = isoAt(nextBusiness(1), 9);
  const slot2 = slotLabel(slot2Start, slot2End);

  const calls = [
    {
      id: 'seed-call-1',
      sessionId: 'seed-session-1',
      source: 'seed',
      callerPhone: '+15550100142',
      callerName: 'Maya Chen',
      tenantId: 'alder-2B',
      unitId: 'alder-2B',
      startedAt: t(26),
      endedAt: t(25.96),
      status: 'completed',
      outcome: { kind: 'work_order', code: 'WO-2041', summary: 'Booked WO-2041 with Harbor Plumbing' },
      summary: `Booked WO-2041: Harbor Plumbing, ${slot1}`,
      emergencyType: null,
      handoff: 0,
      escalated: 0,
      model: PRODUCT.model,
      modelCalls: 3,
      costUsd: 0.00042,
      latencyMs: 1380,
      turnCount: 6,
      turns: [
        { role: 'agent', text: GREETING, tool: 'greeting', createdAt: t(26) },
        {
          role: 'caller',
          text: "Hi, there's water dripping under my kitchen sink. The cabinet floor is soaked.",
          createdAt: t(25.99)
        },
        {
          role: 'agent',
          text: 'I can help with that. Is the leak steady right now, or only when the tap runs?',
          createdAt: t(25.985)
        },
        {
          role: 'caller',
          text: "It's a steady drip even with the tap off. I put a bowl under it.",
          createdAt: t(25.98)
        },
        {
          role: 'tool',
          text: 'find_slots',
          tool: 'find_slots',
          toolArgs: { category: 'plumbing', urgency: 'routine' },
          toolResult: { ok: true, slots: [{ slot_label: slot1, contractor: 'Harbor Plumbing' }] },
          createdAt: t(25.978)
        },
        { role: 'agent', text: `I can book Harbor Plumbing for ${slot1}. Does that work?`, createdAt: t(25.975) },
        { role: 'caller', text: "Yes, that works. I'll be home.", createdAt: t(25.97) },
        {
          role: 'tool',
          text: 'create_work_order',
          tool: 'create_work_order',
          toolArgs: { category: 'plumbing', urgency: 'routine', slot_id: `plumbing|${slot1Start}` },
          toolResult: { ok: true, code: 'WO-2041', contractor: 'Harbor Plumbing', slot_label: slot1 },
          createdAt: t(25.968)
        },
        {
          role: 'agent',
          text: `You're booked. Work order WO-2041 with Harbor Plumbing, ${slot1}. They'll call before arriving. Anything else?`,
          createdAt: t(25.965)
        },
        { role: 'caller', text: "No, thank you. That's all.", createdAt: t(25.96) }
      ]
    },
    {
      id: 'seed-call-2',
      sessionId: 'seed-session-2',
      source: 'seed',
      callerPhone: '+15550100188',
      callerName: 'Jordan Ellis',
      tenantId: 'juniper-C',
      unitId: 'juniper-C',
      startedAt: t(9),
      endedAt: t(8.95),
      status: 'completed',
      outcome: { kind: 'work_order', code: 'WO-2042', summary: 'Booked WO-2042 with Northstar Heating' },
      summary: `Booked WO-2042: Northstar Heating, ${slot2}`,
      emergencyType: null,
      handoff: 0,
      escalated: 0,
      model: PRODUCT.model,
      modelCalls: 3,
      costUsd: 0.0005,
      latencyMs: 1510,
      turnCount: 5,
      turns: [
        { role: 'agent', text: GREETING, tool: 'greeting', createdAt: t(9) },
        {
          role: 'caller',
          text: 'My heat stopped working last night and the thermostat screen is blank.',
          createdAt: t(8.99)
        },
        {
          role: 'agent',
          text: 'That counts as urgent on a cold night. Can the technician get in if you are not home, or should they call first?',
          createdAt: t(8.985)
        },
        { role: 'caller', text: 'Please have them call first. I work from home so I can be here.', createdAt: t(8.98) },
        {
          role: 'tool',
          text: 'find_slots',
          tool: 'find_slots',
          toolArgs: { category: 'heating', urgency: 'urgent' },
          toolResult: { ok: true, slots: [{ slot_label: slot2, contractor: 'Northstar Heating' }] },
          createdAt: t(8.975)
        },
        { role: 'agent', text: `I can book Northstar Heating for ${slot2}. Does that work?`, createdAt: t(8.97) },
        { role: 'caller', text: 'Yes, please book it.', createdAt: t(8.965) },
        {
          role: 'tool',
          text: 'create_work_order',
          tool: 'create_work_order',
          toolArgs: { category: 'heating', urgency: 'urgent', slot_id: `heating|${slot2Start}` },
          toolResult: { ok: true, code: 'WO-2042', contractor: 'Northstar Heating', slot_label: slot2 },
          createdAt: t(8.962)
        },
        {
          role: 'agent',
          text: `Done. Work order WO-2042 with Northstar Heating, ${slot2}. They'll call first. Goodbye.`,
          createdAt: t(8.96)
        },
        { role: 'caller', text: 'Thank you.', createdAt: t(8.95) }
      ]
    },
    {
      id: 'seed-call-3',
      sessionId: 'seed-session-3',
      source: 'seed',
      callerPhone: '+15550100205',
      callerName: 'Priya Nair',
      tenantId: 'marlow-4',
      unitId: 'marlow-4',
      startedAt: t(3),
      endedAt: t(2.97),
      status: 'escalated',
      outcome: { kind: 'emergency', code: 'WO-2043', summary: 'Gas smell. On-call manager paged.' },
      summary: 'Emergency: Gas smell or gas alarm. Paged Dana Whitfield.',
      emergencyType: 'gas',
      handoff: 0,
      escalated: 1,
      model: null,
      modelCalls: 0,
      costUsd: 0,
      latencyMs: 0,
      turnCount: 2,
      turns: [
        { role: 'agent', text: GREETING, tool: 'greeting', createdAt: t(3) },
        { role: 'caller', text: 'I smell gas near my stove and I feel a little dizzy.', createdAt: t(2.995) },
        {
          role: 'tool',
          text: 'emergency_guard',
          tool: 'emergency_guard',
          toolArgs: { matched: 'smell gas' },
          toolResult: { emergency: 'gas', model_called: false },
          createdAt: t(2.994)
        },
        {
          role: 'tool',
          text: 'page_on_call',
          tool: 'page_on_call',
          toolArgs: { emergency: 'gas', unit: 'marlow-4' },
          toolResult: { ok: true, on_call: ONCALL.name, work_order: 'WO-2043', status: 'paged' },
          createdAt: t(2.993)
        },
        {
          role: 'agent',
          text: `${SAFETY_SCRIPTS.gas.say} I have your unit as 5 Marlow Court, apartment 4. Help is being sent there now. Are you somewhere safe?`,
          createdAt: t(2.99)
        },
        { role: 'caller', text: "Yes, I'm outside with my neighbor.", createdAt: t(2.985) },
        { role: 'agent', text: 'Good. Stay safe. The on-call manager is being paged now. Goodbye.', createdAt: t(2.98) }
      ]
    },
    {
      id: 'seed-call-4',
      sessionId: 'seed-session-4',
      source: 'seed',
      callerPhone: '+15550100231',
      callerName: 'Sam Okafor',
      tenantId: 'alder-1A',
      unitId: 'alder-1A',
      startedAt: t(5),
      endedAt: t(4.97),
      status: 'completed',
      outcome: { kind: 'message', code: 'MSG-301', summary: 'Office follow-up: lease renewal' },
      summary: 'Message MSG-301 for the office: lease renewal question',
      emergencyType: null,
      handoff: 0,
      escalated: 0,
      model: PRODUCT.model,
      modelCalls: 2,
      costUsd: 0.00031,
      latencyMs: 1190,
      turnCount: 3,
      turns: [
        { role: 'agent', text: GREETING, tool: 'greeting', createdAt: t(5) },
        {
          role: 'caller',
          text: "Hi, I'm calling about my lease renewal. When does the office need my answer?",
          createdAt: t(4.99)
        },
        {
          role: 'tool',
          text: 'take_message',
          tool: 'take_message',
          toolArgs: { topic: 'Lease renewal', body: 'Caller asked when the lease renewal answer is due.' },
          toolResult: { ok: true, code: 'MSG-301', status: 'queued_for_office' },
          createdAt: t(4.985)
        },
        {
          role: 'agent',
          text: "Thanks, Sam. I've logged message MSG-301 for the office. They'll follow up during business hours. Anything else?",
          createdAt: t(4.98)
        },
        { role: 'caller', text: "That's all, thanks.", createdAt: t(4.975) },
        { role: 'agent', text: "You're welcome. Goodbye.", createdAt: t(4.97) }
      ]
    }
  ];

  const workOrders = [
    {
      code: 'WO-2041',
      callId: 'seed-call-1',
      unitId: 'alder-2B',
      category: 'plumbing',
      urgency: 'routine',
      summary: 'Steady leak under the kitchen sink. Cabinet floor is soaked.',
      accessNotes: 'Caller will be home.',
      status: 'scheduled',
      contractor: 'Harbor Plumbing',
      technician: 'Luis Ortega',
      slotStart: slot1Start,
      slotEnd: slot1End,
      slotLabel: slot1,
      source: 'seed',
      createdAt: t(25.968)
    },
    {
      code: 'WO-2042',
      callId: 'seed-call-2',
      unitId: 'juniper-C',
      category: 'heating',
      urgency: 'urgent',
      summary: 'No heat. Thermostat screen is blank.',
      accessNotes: 'Call first. Caller works from home.',
      status: 'scheduled',
      contractor: 'Northstar Heating',
      technician: 'Cal Boudreaux',
      slotStart: slot2Start,
      slotEnd: slot2End,
      slotLabel: slot2,
      source: 'seed',
      createdAt: t(8.962)
    },
    {
      code: 'WO-2043',
      callId: 'seed-call-3',
      unitId: 'marlow-4',
      category: 'heating',
      urgency: 'emergency',
      summary: 'Emergency: Gas smell or gas alarm. Caller felt dizzy and left the unit.',
      accessNotes: 'Caller is outside with a neighbor.',
      status: 'escalated',
      contractor: ONCALL.name,
      technician: ONCALL.role,
      slotStart: null,
      slotEnd: null,
      slotLabel: null,
      source: 'seed',
      createdAt: t(2.993)
    }
  ];

  const messages = [
    {
      code: 'MSG-301',
      callId: 'seed-call-4',
      unitId: 'alder-1A',
      topic: 'Lease renewal',
      body: 'Caller asked when the lease renewal answer is due. Route to the office during business hours.',
      status: 'queued_for_office',
      createdAt: t(4.985)
    }
  ];

  const escalations = [
    {
      callId: 'seed-call-3',
      unitId: 'marlow-4',
      emergencyType: 'gas',
      reason: 'Caller reported a gas smell near the stove and felt dizzy.',
      script: SAFETY_SCRIPTS.gas.say,
      onCall: ONCALL.name,
      status: 'paged',
      createdAt: t(2.993)
    }
  ];

  return { calls, workOrders, messages, escalations };
}
