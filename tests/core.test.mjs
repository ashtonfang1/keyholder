import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { callFacts, runAgentTurn } from '../site/agent.mjs';
import { cleanCallerText, endCallManually, handleCallerTurn, startCall } from '../site/engine.mjs';
import { findTenantByPhone, GREETING, ONCALL, SAFETY_SCRIPTS } from '../site/kb.mjs';
import { ensureStore, getCall, getCallBySession, getCounter, getDesk, nextCounter, slotTaken } from '../site/store.mjs';
import { candidateSlots, executeTool } from '../site/tools.mjs';
import { classify, detectEmergency, enforceReply, extractUnit, speakable } from '../site/triage.mjs';
import {
  buildHandoffTwiML,
  buildVoiceTwiML,
  computeTwilioSignature,
  parseHandoffData,
  splitForSpeech,
  verifyRelayHandshake,
  verifyTwilioSignature
} from '../site/twilio.mjs';
import { createTestDb } from './helpers.mjs';

const NOW = new Date('2026-12-20T17:00:00.000Z'); // Sunday, Dec 20, 2026

function spyModel(responder) {
  const calls = [];
  return {
    calls,
    async respond(args) {
      calls.push(args);
      return responder(args, calls.length);
    }
  };
}

test('emergency scan catches real danger and ignores chirps and negations', () => {
  assert.equal(detectEmergency('I smell gas near my stove')?.type, 'gas');
  assert.equal(detectEmergency('My carbon monoxide alarm is going off')?.type, 'gas');
  assert.equal(detectEmergency('There is no gas smell, I just checked')?.type ?? null, null);
  assert.equal(detectEmergency('My gas detector is chirping')?.type ?? null, null);
  assert.equal(detectEmergency('My CO detector keeps beeping. I think it needs a battery')?.type ?? null, null);
  assert.equal(detectEmergency("There's a fire in my bedroom")?.type, 'fire');
  assert.equal(detectEmergency('Smoke is coming from the kitchen')?.type, 'fire');
  assert.equal(detectEmergency('My smoke detector is chirping. I think it needs a battery.')?.type ?? null, null);
  assert.equal(detectEmergency('It is not on fire, just a little smoke from toast')?.type ?? null, null);
  assert.equal(detectEmergency('There is a fire in my hallway')?.type, 'fire');
  assert.equal(detectEmergency('The outlet is sparking')?.type, 'electrical');
  assert.equal(detectEmergency('No sparks, the light just flickers')?.type ?? null, null);
  assert.equal(detectEmergency('A pipe burst and water is everywhere')?.type, 'flood');
  assert.equal(detectEmergency('Slow leak under the sink')?.type ?? null, null);
  assert.equal(detectEmergency('The toilet is overflowing')?.type, 'sewage');
  assert.equal(detectEmergency('The toilet is running')?.type ?? null, null);
  assert.equal(detectEmergency('Water is pouring from under the bathroom sink')?.type, 'flood');
});

test('classifier separates trades, urgency, and office messages', () => {
  const leak = classify('My kitchen sink is leaking under the cabinet.');
  assert.equal(leak.emergency, null);
  assert.equal(leak.category, 'plumbing');
  assert.equal(leak.urgency, 'urgent');
  assert.equal(leak.modelCalled, true);
  const chirp = classify('My smoke detector is chirping.');
  assert.equal(chirp.category, 'general');
  assert.equal(chirp.urgency, 'routine');
  const heat = classify('No heat and the thermostat is blank.');
  assert.equal(heat.category, 'heating');
  assert.equal(heat.urgency, 'urgent');
  const lockout = classify("I'm locked out and my keys are inside.");
  assert.equal(lockout.category, 'locksmith');
  assert.equal(lockout.urgency, 'urgent');
  const lease = classify("I'm calling about my lease renewal.");
  assert.equal(lease.category, 'message');
  assert.equal(lease.modelCalled, true);
  assert.equal(classify('Hello').category, null);
  const gas = classify('I smell gas near the stove.');
  assert.equal(gas.emergency, 'gas');
  assert.equal(gas.modelCalled, false);
  assert.equal(gas.script, SAFETY_SCRIPTS.gas.say);
});

test('unit extraction reads streets, labels, and explicit unit mentions', () => {
  assert.equal(extractUnit('14 Alder Street, apartment 2B'), 'alder-2B');
  assert.equal(extractUnit('I live at 88 Juniper Row, unit B'), 'juniper-B');
  assert.equal(extractUnit('5 Marlow Court apartment 4'), 'marlow-4');
  assert.equal(extractUnit('It is apartment C'), 'juniper-C');
  assert.equal(extractUnit('I am at 14 Alder Street'), null);
  assert.equal(extractUnit('my sink is leaking'), null);
});

test('speakable normalizes codes, numbers, and times for voice', () => {
  assert.equal(
    speakable('Work order WO-2045 with Harbor Plumbing at 8 a.m.'),
    'Work order 2 0 4 5 with Harbor Plumbing at 8 A M'
  );
  assert.equal(speakable('Call 911 from apartment 2B.'), 'Call nine one one from apartment 2 B.');
  assert.equal(speakable('Message MSG-301 for the office.'), 'Message 3 0 1 for the office.');
  assert.equal(speakable('WO-2045 is booked.'), 'work order 2 0 4 5 is booked.');
});

test('reply checks block invented codes, times, notifications, secrets, and unsafe advice', () => {
  const empty = enforceReply("I've booked you for tomorrow at 8 a.m.", {});
  assert.equal(empty.ok, false);
  assert.ok(empty.issues.some((issue) => issue.code === 'unbacked_booking'));
  assert.ok(empty.issues.some((issue) => issue.code === 'invented_time'));

  const invented = enforceReply('Work order WO-9999 is booked for Monday, 8 to 10 a.m.', {});
  assert.ok(invented.issues.some((issue) => issue.code === 'invented_code'));

  const facts = {
    workOrders: [{ code: 'WO-2045', contractor: 'Harbor Plumbing', slot_label: 'Monday, December 21, 8 to 10 a.m.' }],
    messages: [],
    escalations: [],
    slots: [{ slot_label: 'Monday, December 21, 8 to 10 a.m.' }],
    handoff: false
  };
  const good = enforceReply(
    "You're booked. Work order WO-2045 with Harbor Plumbing, Monday, December 21, 8 to 10 a.m. They'll call before arriving.",
    facts
  );
  assert.equal(good.ok, true, JSON.stringify(good.issues));

  const wrongSlot = enforceReply('Work order WO-2045 is booked for Tuesday at 3 p.m.', facts);
  assert.ok(wrongSlot.issues.some((issue) => issue.code === 'invented_time'));

  assert.ok(
    enforceReply("I'll text you the confirmation.", facts).issues.some((issue) => issue.code === 'unsupported_notify')
  );
  assert.ok(enforceReply('The lockbox code is 4821.', {}).issues.some((issue) => issue.code === 'secret_leak'));
  assert.ok(
    enforceReply('Open the breaker panel and reset the breaker.', {}).issues.some(
      (issue) => issue.code === 'unsafe_advice'
    )
  );
  assert.ok(enforceReply("I've paged the on-call manager.", {}).issues.some((issue) => issue.code === 'unbacked_page'));
  assert.ok(
    enforceReply("I've logged message MSG-999 for the office.", {}).issues.some(
      (issue) => issue.code === 'invented_code'
    )
  );
  assert.ok(
    enforceReply('Work order WO-2046 is created.', { ...facts, workOrders: [], slots: [] }).issues.some(
      (issue) => issue.code === 'invented_code'
    )
  );
  assert.ok(
    enforceReply('You are booked under W O minus nine nine nine nine.', facts).issues.some(
      (issue) => issue.code === 'invented_code'
    )
  );
  assert.equal(
    enforceReply('You are booked under W O minus two zero four five for Monday, December 21, 8 to 10 a.m.', facts).ok,
    true
  );
  assert.ok(
    enforceReply('I logged M S G minus four two one for the office.', {}).issues.some(
      (issue) => issue.code === 'invented_code'
    )
  );
});

test('slot candidates are deterministic and respect trade urgency', () => {
  const urgent = candidateSlots('plumbing', 'urgent', NOW);
  assert.equal(urgent.effectiveUrgency, 'urgent');
  assert.equal(urgent.windows[0].start, '2026-12-20T21:00:00.000Z');
  assert.equal(urgent.windows[1].start, '2026-12-21T07:00:00.000Z');
  assert.match(urgent.windows[0].slot_id, /^plumbing\|2026-12-20T21:00/);

  const routine = candidateSlots('plumbing', 'routine', NOW);
  assert.equal(routine.windows[0].start, '2026-12-21T08:00:00.000Z');
  assert.equal(routine.windows[0].slot_label, 'Monday, December 21, 8 a.m. to 10 a.m.');
  assert.equal(routine.windows[1].start, '2026-12-21T13:00:00.000Z');
  assert.equal(routine.windows[2].start, '2026-12-22T08:00:00.000Z');

  const appliance = candidateSlots('appliance', 'urgent', NOW);
  assert.equal(appliance.effectiveUrgency, 'routine');
  assert.equal(appliance.windows[0].start, '2026-12-21T08:00:00.000Z');

  assert.equal(candidateSlots('nope', 'urgent', NOW).error, 'unknown_category');
});

test('store seeds a labeled demo portfolio and advances counters', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const desk = await getDesk(db);
  assert.equal(desk.calls.length, 4);
  assert.equal(desk.workOrders.length, 3);
  assert.equal(desk.messages.length, 1);
  assert.equal(desk.escalations.length, 1);
  assert.equal(desk.stats.emergencyCalls, 1);
  assert.equal(desk.stats.scheduledWorkOrders, 2);
  assert.equal(await nextCounter(db, 'wo_seq', 2040), 2044);
  assert.equal(await nextCounter(db, 'wo_seq', 2040), 2045);
  const detail = await getCall(db, 'seed-call-3');
  assert.equal(detail.call.status, 'escalated');
  assert.ok(detail.turns.length >= 6);
});

test('tools enforce offered slots, duplicates, and booking races', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const session = { unitId: 'marlow-2', source: 'browser', offeredSlots: [] };
  const noSlot = await executeTool({
    db,
    session,
    callId: 'c-test',
    name: 'create_work_order',
    args: {
      category: 'plumbing',
      urgency: 'routine',
      summary: 'Sink leaking badly',
      access_notes: 'Call first',
      slot_id: 'plumbing|x'
    },
    now: NOW
  });
  assert.equal(noSlot.error, 'no_slot_offered');

  const found = await executeTool({
    db,
    session,
    callId: 'c-test',
    name: 'find_slots',
    args: { category: 'plumbing', urgency: 'routine' },
    now: NOW
  });
  assert.equal(found.ok, true);
  assert.equal(found.slots[0].slot_label, 'Monday, December 21, 1 p.m. to 3 p.m.');
  assert.equal(session.offeredSlots.length, 3);

  const wrong = await executeTool({
    db,
    session,
    callId: 'c-test',
    name: 'create_work_order',
    args: {
      category: 'plumbing',
      urgency: 'routine',
      summary: 'Sink leaking badly',
      access_notes: 'Call first',
      slot_id: 'plumbing|2099-01-01T00:00:00.000Z'
    },
    now: NOW
  });
  assert.equal(wrong.error, 'slot_not_offered');

  const created = await executeTool({
    db,
    session,
    callId: 'c-test',
    name: 'create_work_order',
    args: {
      category: 'plumbing',
      urgency: 'routine',
      summary: 'Sink leaking badly under the cabinet',
      access_notes: 'Call first',
      slot_id: found.slots[0].slot_id
    },
    now: NOW
  });
  assert.equal(created.ok, true);
  assert.equal(created.code, 'WO-2044');
  assert.equal(created.contractor, 'Harbor Plumbing');
  assert.equal(await slotTaken(db, 'Harbor Plumbing', found.slots[0].start), 'WO-2044');

  const duplicate = await executeTool({
    db,
    session,
    callId: 'c-test',
    name: 'find_slots',
    args: { category: 'plumbing', urgency: 'routine' },
    now: NOW
  });
  assert.equal(duplicate.slots[0].slot_label, 'Tuesday, December 22, 8 a.m. to 10 a.m.');
  const dup = await executeTool({
    db,
    session,
    callId: 'c-test',
    name: 'create_work_order',
    args: {
      category: 'plumbing',
      urgency: 'routine',
      summary: 'Second request',
      access_notes: 'Call first',
      slot_id: duplicate.slots[0].slot_id
    },
    now: NOW
  });
  assert.equal(dup.error, 'duplicate_open');
  assert.equal(dup.existing.code, 'WO-2044');

  const second = { unitId: 'marlow-4', source: 'browser', offeredSlots: [] };
  const found2 = await executeTool({
    db,
    session: second,
    callId: 'c-test2',
    name: 'find_slots',
    args: { category: 'plumbing', urgency: 'routine' },
    now: NOW
  });
  assert.equal(found2.slots[0].slot_label, 'Tuesday, December 22, 8 a.m. to 10 a.m.');
  const race = await executeTool({
    db,
    session: second,
    callId: 'c-test2',
    name: 'create_work_order',
    args: {
      category: 'plumbing',
      urgency: 'routine',
      summary: 'Leaking toilet',
      access_notes: 'Home',
      slot_id: 'plumbing|2026-12-21T13:00:00.000Z'
    },
    now: NOW
  });
  assert.equal(race.error, 'slot_not_offered');

  const message = await executeTool({
    db,
    session: second,
    callId: 'c-test2',
    name: 'take_message',
    args: { topic: 'Lease renewal', body: 'Caller asked when the lease answer is due.' },
    now: NOW
  });
  assert.equal(message.ok, true);
  assert.equal(message.code, 'MSG-302');

  const handoff = await executeTool({
    db,
    session: second,
    callId: 'c-test2',
    name: 'handoff_to_human',
    args: { reason: 'Caller asked for a person' },
    now: NOW
  });
  assert.equal(handoff.ok, true);
  assert.equal(second.handoff, true);
});

test('a phone lookup maps fictional numbers to tenants', () => {
  assert.equal(findTenantByPhone('+15550100142')?.name, 'Maya Chen');
  assert.equal(findTenantByPhone('(555) 010-0188')?.unitId, 'juniper-C');
  assert.equal(findTenantByPhone('+15550109999'), null);
});

test('emergency path uses fixed scripts, pages on-call, and makes zero model calls', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const model = spyModel(() => {
    throw new Error('model must not be called on an emergency');
  });
  const started = await startCall({
    db,
    sessionId: 's-emergency-1',
    source: 'browser',
    callerPhone: '+15550100205',
    now: NOW
  });
  const first = await handleCallerTurn({
    db,
    callId: started.callId,
    text: 'I smell gas near my stove and I feel dizzy.',
    now: NOW,
    callModel: model
  });
  assert.equal(model.calls.length, 0);
  assert.equal(first.emergency?.type, 'gas');
  assert.match(first.reply, /Leave the building now and call 911 from outside/);
  assert.match(first.reply, /5 Marlow Court, apartment 4/);
  assert.ok(first.events.some((event) => event.name === 'emergency_guard'));
  assert.ok(first.events.some((event) => event.name === 'page_on_call'));
  let detail = await getCall(db, started.callId);
  assert.equal(detail.escalations.length, 1);
  assert.equal(detail.escalations[0].on_call, ONCALL.name);
  assert.equal(detail.workOrders.length, 1);
  assert.equal(detail.workOrders[0].status, 'escalated');
  assert.equal(detail.workOrders[0].urgency, 'emergency');

  const second = await handleCallerTurn({
    db,
    callId: started.callId,
    text: "Yes, I'm outside with my neighbor.",
    now: NOW,
    callModel: model
  });
  assert.equal(second.ended, true);
  assert.match(second.reply, /Stay safe/);
  assert.equal(model.calls.length, 0);
  detail = await getCall(db, started.callId);
  assert.equal(detail.call.status, 'escalated');
  assert.equal(detail.call.emergency_type, 'gas');
  assert.equal(detail.call.outcome.kind, 'emergency');
  assert.equal(detail.turns.filter((turn) => turn.role === 'agent').length, 3);
});

test('emergency path with an unknown caller asks for the address, then pages with it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const model = spyModel(() => {
    throw new Error('no model');
  });
  const started = await startCall({
    db,
    sessionId: 's-emergency-2',
    source: 'browser',
    callerPhone: '+15550109999',
    now: NOW
  });
  const first = await handleCallerTurn({
    db,
    callId: started.callId,
    text: 'The outlet is sparking and smoking.',
    now: NOW,
    callModel: model
  });
  assert.equal(first.emergency?.type, 'electrical');
  assert.match(first.reply, /Do not touch the outlet/);
  assert.match(first.reply, /Tell me your building and apartment/);
  const second = await handleCallerTurn({
    db,
    callId: started.callId,
    text: "It's 88 Juniper Row, unit C.",
    now: NOW,
    callModel: model
  });
  assert.match(second.reply, /88 Juniper Row, apartment C/);
  assert.match(second.reply, /Are you somewhere safe/);
  const third = await handleCallerTurn({
    db,
    callId: started.callId,
    text: "Yes, we're outside.",
    now: NOW,
    callModel: model
  });
  assert.equal(third.ended, true);
  const detail = await getCall(db, started.callId);
  assert.equal(detail.escalations[0].unit_id, 'juniper-C');
  assert.equal(detail.workOrders[0].unit_id, 'juniper-C');
  assert.equal(model.calls.length, 0);
});

test('asking for a person hands off in code with zero model calls', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const model = spyModel(() => {
    throw new Error('no model');
  });
  const started = await startCall({
    db,
    sessionId: 's-handoff-1',
    source: 'browser',
    callerPhone: '+15550100142',
    now: NOW
  });
  const result = await handleCallerTurn({
    db,
    callId: started.callId,
    text: 'Can I talk to a real person?',
    now: NOW,
    callModel: model
  });
  assert.equal(model.calls.length, 0);
  assert.equal(result.ended, true);
  assert.equal(result.handoff, true);
  assert.match(result.reply, /transferring you to Dana/);
  const detail = await getCall(db, started.callId);
  assert.equal(detail.call.status, 'handoff');
  assert.equal(detail.call.handoff, true);
  assert.equal(detail.call.escalated, false);
  assert.equal(detail.escalations.length, 1);
  assert.equal(detail.escalations[0].emergency_type, null);
});

test('deterministic fallback books a routine plumbing visit end to end', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const started = await startCall({
    db,
    sessionId: 's-fallback-1',
    source: 'browser',
    callerPhone: '+15550100242',
    now: NOW
  });
  const one = await handleCallerTurn({
    db,
    callId: started.callId,
    text: 'My kitchen faucet is dripping under the cabinet.',
    now: NOW,
    callModel: null
  });
  assert.equal(one.fallback, true);
  assert.match(one.reply, /Harbor Plumbing/);
  assert.match(one.reply, /Monday, December 21, 1 p\.m\. to 3 p\.m\./);
  assert.match(one.reply, /Does that work\?/);
  const two = await handleCallerTurn({
    db,
    callId: started.callId,
    text: 'Yes, that works.',
    now: NOW,
    callModel: null
  });
  assert.match(
    two.reply,
    /You're booked\. Work order WO-2044 with Harbor Plumbing, Monday, December 21, 1 p\.m\. to 3 p\.m\./
  );
  assert.equal(two.ended, false);
  const three = await handleCallerTurn({
    db,
    callId: started.callId,
    text: "That's all, thanks.",
    now: NOW,
    callModel: null
  });
  assert.equal(three.ended, true);
  const detail = await getCall(db, started.callId);
  assert.equal(detail.workOrders.length, 1);
  assert.equal(detail.workOrders[0].code, 'WO-2044');
  assert.equal(detail.workOrders[0].category, 'plumbing');
  assert.equal(detail.call.status, 'completed');
  assert.equal(detail.call.outcome.kind, 'work_order');
  assert.equal(detail.turns.filter((turn) => turn.role === 'tool').length, 2);
});

test('deterministic fallback handles urgent heat, messages, and alternate slots', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const heat = await startCall({
    db,
    sessionId: 's-fallback-2',
    source: 'browser',
    callerPhone: '+15550100237',
    now: NOW
  });
  const first = await handleCallerTurn({
    db,
    callId: heat.callId,
    text: 'No heat and the thermostat is blank.',
    now: NOW,
    callModel: null
  });
  assert.match(first.reply, /Northstar Heating/);
  const booked = await handleCallerTurn({
    db,
    callId: heat.callId,
    text: 'Yes, please book it.',
    now: NOW,
    callModel: null
  });
  assert.match(booked.reply, /Work order WO-2044/);
  const heatDetail = await getCall(db, heat.callId);
  assert.equal(heatDetail.workOrders[0].category, 'heating');
  assert.equal(heatDetail.workOrders[0].urgency, 'urgent');

  const lease = await startCall({
    db,
    sessionId: 's-fallback-3',
    source: 'browser',
    callerPhone: '+15550100231',
    now: NOW
  });
  const msg = await handleCallerTurn({
    db,
    callId: lease.callId,
    text: 'I want to ask about my lease renewal.',
    now: NOW,
    callModel: null
  });
  assert.match(msg.reply, /logged message MSG-302/);
  const leaseDetail = await getCall(db, lease.callId);
  assert.equal(leaseDetail.messages[0].topic, 'Lease renewal');
  assert.equal(leaseDetail.workOrders.length, 0);

  const leak = await startCall({
    db,
    sessionId: 's-fallback-4',
    source: 'browser',
    callerPhone: '+15550100205',
    now: NOW
  });
  const offer = await handleCallerTurn({
    db,
    callId: leak.callId,
    text: 'My bathroom faucet is dripping.',
    now: NOW,
    callModel: null
  });
  assert.match(offer.reply, /Monday, December 21, 1 p\.m\. to 3 p\.m\./);
  const alternate = await handleCallerTurn({
    db,
    callId: leak.callId,
    text: 'No, that does not work.',
    now: NOW,
    callModel: null
  });
  assert.match(alternate.reply, /Tuesday, December 22, 8 a\.m\. to 10 a\.m\./);
  const yes = await handleCallerTurn({ db, callId: leak.callId, text: 'Yes, that works.', now: NOW, callModel: null });
  assert.match(yes.reply, /Work order WO-2045/);
  const leakDetail = await getCall(db, leak.callId);
  assert.match(leakDetail.workOrders[0].slot_label, /Tuesday, December 22, 8 a\.m\. to 10 a\.m\./);
});

test('a reply with an invented work order is blocked and replaced by the fallback', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const model = spyModel(() => ({
    text: "You're all booked. Work order WO-9999 is scheduled for tomorrow at 8 a.m. I'll text you the confirmation.",
    toolCalls: [],
    usage: { input_tokens: 100, output_tokens: 30, cost_usd: 0.0002 }
  }));
  const started = await startCall({
    db,
    sessionId: 's-block-1',
    source: 'browser',
    callerPhone: '+15550100142',
    now: NOW
  });
  const result = await handleCallerTurn({
    db,
    callId: started.callId,
    text: 'My kitchen sink is leaking.',
    now: NOW,
    callModel: model
  });
  assert.equal(result.blocked, true);
  assert.equal(result.fallback, true);
  assert.doesNotMatch(result.reply, /WO-9999/);
  assert.match(result.reply, /Harbor Plumbing/);
  assert.equal(model.calls.length, 1);
  const detail = await getCall(db, started.callId);
  assert.ok(detail.turns.some((turn) => turn.role === 'system' && turn.text.includes('Reply check blocked')));
  assert.equal(detail.workOrders.length, 0);
});

test('a refused duplicate cites the real existing work order without allowing a new booking claim', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const model = spyModel(({ input }, callNumber) => {
    if (callNumber === 1) {
      return {
        text: '',
        toolCalls: [
          { callId: 'd-1', name: 'find_slots', arguments: JSON.stringify({ category: 'plumbing', urgency: 'routine' }) }
        ],
        usage: { input_tokens: 90, output_tokens: 16, cost_usd: 0.0001 }
      };
    }
    if (callNumber === 2) {
      const found = JSON.parse(input.filter((item) => item.type === 'function_call_output').at(-1).output);
      assert.equal(found.ok, true);
      return {
        text: '',
        toolCalls: [
          {
            callId: 'd-2',
            name: 'create_work_order',
            arguments: JSON.stringify({
              category: 'plumbing',
              urgency: 'routine',
              summary: 'Kitchen faucet dripping under cabinet',
              access_notes: 'Someone is home',
              slot_id: found.slots[0].slot_id
            })
          }
        ],
        usage: { input_tokens: 100, output_tokens: 20, cost_usd: 0.0001 }
      };
    }
    const refused = JSON.parse(input.filter((item) => item.type === 'function_call_output').at(-1).output);
    assert.equal(refused.error, 'duplicate_open');
    assert.equal(refused.existing.code, 'WO-2041');
    return {
      text: "There's already an open work order for this, WO-2041 with Harbor Plumbing, so I won't create a second one. I can leave a note for the office instead. Would you like that?",
      toolCalls: [],
      usage: { input_tokens: 110, output_tokens: 28, cost_usd: 0.0001 }
    };
  });
  const started = await startCall({
    db,
    sessionId: 's-dup-1',
    source: 'browser',
    callerPhone: '+15550100142',
    now: NOW
  });
  const result = await handleCallerTurn({
    db,
    callId: started.callId,
    text: 'My kitchen faucet is dripping under the cabinet.',
    now: NOW,
    callModel: model
  });
  assert.equal(result.blocked, false);
  assert.match(result.reply, /WO-2041/);
  assert.match(result.reply, /won't create a second one/);
  const detail = await getCall(db, started.callId);
  assert.equal(detail.workOrders.length, 0);
  assert.ok(
    detail.turns.some(
      (turn) =>
        turn.role === 'tool' && turn.tool === 'create_work_order' && turn.tool_result?.error === 'duplicate_open'
    )
  );
  const ended = await endCallManually({ db, callId: started.callId, now: NOW });
  assert.equal(ended.call.outcome.kind, 'duplicate');
  assert.equal(ended.call.outcome.code, 'WO-2041');
  assert.match(ended.call.outcome.summary, /No second work order was created/);
  // The existing code is real, but a fresh booking claim is still blocked because no new work order exists.
  const facts = {
    workOrders: [],
    messages: [],
    escalations: [],
    handoff: false,
    knownCodes: ['WO-2041'],
    slots: [{ slot_label: 'Monday, December 21, 8 a.m. to 10 a.m.' }]
  };
  assert.equal(
    enforceReply(
      "There's already an open work order WO-2041 with Harbor Plumbing. It is set for Monday, December 21, 8 a.m. to 10 a.m. I won't create a second one.",
      facts
    ).ok,
    true
  );
  assert.ok(
    enforceReply(
      "You're booked. Work order WO-2041 with Harbor Plumbing for Monday, December 21, 8 a.m. to 10 a.m.",
      facts
    ).issues.some((issue) => issue.code === 'unbacked_booking')
  );
});

test('the model tool loop executes find_slots then returns a checked reply', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const model = spyModel(({ input }, callNumber) => {
    if (callNumber === 1) {
      return {
        text: '',
        toolCalls: [
          {
            callId: 'call-1',
            name: 'find_slots',
            arguments: JSON.stringify({ category: 'plumbing', urgency: 'routine' })
          }
        ],
        usage: { input_tokens: 120, output_tokens: 20, cost_usd: 0.0001 }
      };
    }
    const outputItem = input.find((item) => item.type === 'function_call_output');
    assert.ok(outputItem, 'tool output must be sent back to the model');
    const parsed = JSON.parse(outputItem.output);
    assert.equal(parsed.ok, true);
    return {
      text: `I can book ${parsed.slots[0].contractor} for ${String(parsed.slots[0].slot_label).replace(/\.$/, '')}. Does that work?`,
      toolCalls: [],
      usage: { input_tokens: 140, output_tokens: 24, cost_usd: 0.0001 }
    };
  });
  const started = await startCall({
    db,
    sessionId: 's-model-1',
    source: 'browser',
    callerPhone: '+15550100142',
    now: NOW
  });
  const result = await handleCallerTurn({
    db,
    callId: started.callId,
    text: 'My kitchen sink is dripping.',
    now: NOW,
    callModel: model
  });
  assert.equal(result.blocked, false);
  assert.equal(result.fallback, false);
  assert.equal(result.reply, 'I can book Harbor Plumbing for Monday, December 21, 1 p.m. to 3 p.m. Does that work?');
  assert.equal(model.calls.length, 2);
  const detail = await getCall(db, started.callId);
  assert.ok(detail.turns.some((turn) => turn.role === 'tool' && turn.tool === 'find_slots'));
});

test('the model handoff reply is checked and ends the call as a handoff', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const model = spyModel(({ input }, callNumber) => {
    if (callNumber === 1) {
      return {
        text: '',
        toolCalls: [
          {
            callId: 'h-1',
            name: 'handoff_to_human',
            arguments: JSON.stringify({ reason: 'Caller asked for a manager' })
          }
        ],
        usage: { input_tokens: 80, output_tokens: 12, cost_usd: 0.0001 }
      };
    }
    assert.ok(input.some((item) => item.type === 'function_call_output'));
    return {
      text: `Of course. I'm transferring you to ${ONCALL.name}, the on-call supervisor. Please stay on the line.`,
      toolCalls: [],
      usage: { input_tokens: 90, output_tokens: 18, cost_usd: 0.0001 }
    };
  });
  const started = await startCall({
    db,
    sessionId: 's-model-2',
    source: 'browser',
    callerPhone: '+15550100142',
    now: NOW
  });
  const result = await handleCallerTurn({
    db,
    callId: started.callId,
    text: 'I want to speak with a manager.',
    now: NOW,
    callModel: model
  });
  // The code-owned handoff request check catches this before the model runs.
  assert.equal(result.handoff, true);
  assert.match(result.reply, /transferring you to Dana/);
  const detail = await getCall(db, started.callId);
  assert.equal(detail.call.status, 'handoff');
});

test('caller text redacts long numbers and SSNs before storing or prompting', () => {
  assert.equal(
    cleanCallerText('My card is 4111 1111 1111 1111 and my SSN is 123-45-6789.'),
    'My card is [redacted number] and my SSN is [redacted number].'
  );
  assert.equal(cleanCallerText('Work order WO-2045 for apartment 2B.'), 'Work order WO-2045 for apartment 2B.');
});

test('demo call limits cap browser calls and long calls are summarized into a message', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  const started = await startCall({
    db,
    sessionId: 's-limit-1',
    source: 'browser',
    callerPhone: '+15550100142',
    now: NOW
  });
  let last = null;
  for (let i = 0; i < 13; i++) {
    last = await handleCallerTurn({
      db,
      callId: started.callId,
      text: i === 0 ? 'My sink is dripping slowly.' : 'I am still explaining the problem.',
      now: NOW,
      callModel: null
    });
    if (last.ended) break;
  }
  assert.equal(last.ended, true);
  assert.match(last.reply, /keep this line free/);
  const detail = await getCall(db, started.callId);
  assert.equal(detail.turns.filter((turn) => turn.role === 'caller').length, 12);
});

test('TwiML builds a Conversation Relay connect with a wss URL and escaped copy', () => {
  const xml = buildVoiceTwiML({ baseUrl: 'https://keyholder.example' });
  assert.match(xml, /<Connect action="https:\/\/keyholder\.example\/twilio\/handoff" method="POST">/);
  assert.match(xml, /<ConversationRelay url="wss:\/\/keyholder\.example\/twilio\/relay"/);
  assert.match(xml, /welcomeGreeting="You&apos;ve reached Harbor and Pine/);
  assert.match(xml, /turnDetection="true"/);
  assert.match(xml, /applicationReconnect="true"/);
  assert.match(xml, /interruptible="speech"/);
  assert.match(xml, /<ConversationRelay[^>]+><\/ConversationRelay>|<ConversationRelay[^>]+\/>/);
  assert.doesNotMatch(xml, /<Start>/);
  const dial = buildHandoffTwiML({
    env: { ONCALL_PHONE: '+15550100100', TWILIO_PHONE_NUMBER: '+15550100199' },
    handoff: { reasonCode: 'human-handoff' }
  });
  assert.match(
    dial,
    /<Dial callerId="\+15550100199" timeout="25" answerOnBridge="true"><Number>\+15550100100<\/Number><\/Dial>/
  );
  const hangup = buildHandoffTwiML({ env: {}, handoff: {} });
  assert.match(hangup, /<Hangup \/>/);
  assert.deepEqual(parseHandoffData('{"reasonCode":"human-handoff"}'), { reasonCode: 'human-handoff' });
});

test('Twilio signatures match HMAC-SHA1 and the WebSocket signs the wss URL', async () => {
  const authToken = '12345';
  const url = 'https://mycompany.com/myapp.php';
  const params = {
    CallSid: 'CA1234567890ABCDE',
    Caller: '+12349013030',
    Digits: '1234',
    From: '+12349013030',
    To: '+18005551212'
  };
  const data = `${url}CallSidCA1234567890ABCDECaller+12349013030Digits1234From+12349013030To+18005551212`;
  const expected = createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
  const computed = await computeTwilioSignature({ authToken, url, params });
  assert.equal(computed, expected);
  assert.equal(await verifyTwilioSignature({ authToken, signature: computed, url, params }), true);
  assert.equal(await verifyTwilioSignature({ authToken, signature: 'bogus', url, params }), false);

  const wsSig = createHmac('sha1', authToken).update('wss://keyholder.example/twilio/relay', 'utf8').digest('base64');
  const goodRequest = new Request('https://keyholder.example/twilio/relay', {
    headers: { host: 'keyholder.example', 'x-twilio-signature': wsSig }
  });
  assert.equal(await verifyRelayHandshake({ request: goodRequest, env: { TWILIO_AUTH_TOKEN: authToken } }), true);
  const httpsSig = createHmac('sha1', authToken)
    .update('https://keyholder.example/twilio/relay', 'utf8')
    .digest('base64');
  const badRequest = new Request('https://keyholder.example/twilio/relay', {
    headers: { host: 'keyholder.example', 'x-twilio-signature': httpsSig }
  });
  assert.equal(await verifyRelayHandshake({ request: badRequest, env: { TWILIO_AUTH_TOKEN: authToken } }), false);
  const unsigned = new Request('https://keyholder.example/twilio/relay', { headers: { host: 'keyholder.example' } });
  assert.equal(await verifyRelayHandshake({ request: unsigned, env: { TWILIO_AUTH_TOKEN: authToken } }), false);
});

test('speech splitting keeps chunks short and applies speakable text', () => {
  const chunks = splitForSpeech(
    `${GREETING} ${SAFETY_SCRIPTS.gas.say} Work order WO-2045 is at 14 Alder Street, apartment 2B.`,
    120
  );
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((chunk) => chunk.length <= 160));
  assert.ok(chunks.join(' ').includes('nine one one'));
  assert.ok(chunks.join(' ').toLowerCase().includes('work order 2 0 4 5'));
});

test('browser turn budget counters allow only the configured number of model turns per day', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = createTestDb();
  await ensureStore({ DB: db });
  assert.equal(await getCounter(db, 'model_turns:2026-12-20'), 0);
  await nextCounter(db, 'wo_seq', 2040);
  const started = await startCall({
    db,
    sessionId: 's-budget-1',
    source: 'browser',
    callerPhone: '+15550100142',
    now: NOW
  });
  const row = await getCallBySession(db, 's-budget-1');
  assert.equal(row.id, started.callId);
  const facts = await callFacts(db, started.callId, row.state);
  assert.deepEqual(facts.workOrders, []);
  const agentResult = await runAgentTurn({
    db,
    callId: started.callId,
    session: row.state,
    text: 'My sink is dripping.',
    now: NOW,
    callModel: null
  });
  assert.equal(agentResult.failure, 'no_model_key');
  assert.equal(agentResult.fallback, true);
});
