// Call session engine. Shared by the browser call console (HTTP turns) and Twilio Conversation Relay
// (WebSocket). Emergencies and handoff requests are handled in code with zero model calls.

import { callFacts, logToolTurn, runAgentTurn, runFallbackTurn } from './agent.mjs';
import { findTenantByPhone, firstName, GREETING, LIMITS, ONCALL, PRODUCT, SAFETY_SCRIPTS, unitLabel } from './kb.mjs';
import {
  addTurn,
  createCall,
  findLatestEscalation,
  getCall,
  getCallRow,
  insertEscalation,
  insertWorkOrder,
  listTurns,
  nextCounter,
  updateCall,
  updateEscalation
} from './store.mjs';
import { executeTool } from './tools.mjs';
import { detectEmergency, extractUnit, normalizeText } from './triage.mjs';

const HANDOFF_RE =
  /\b(real person|a person|human|representative|operator|transfer me|speak (?:to|with) (?:a |the )?(?:manager|person|human|supervisor)|talk (?:to|with) (?:a |the )?(?:manager|person|human|supervisor)|someone real|live agent)\b/i;

function randomId(prefix) {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

function cleanCallerText(value, max = 800) {
  return String(value ?? '')
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, '[redacted number]')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[redacted number]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function publicState(session) {
  return {
    phase: session.phase,
    unitId: session.unitId ?? null,
    unitLabel: session.unitId ? unitLabel(session.unitId) : null,
    offeredSlots: session.offeredSlots ?? [],
    workOrder: session.workOrder ?? null,
    message: session.message ?? null,
    handoff: Boolean(session.handoff),
    emergency: session.emergency
      ? {
          type: session.emergency.type,
          title: session.emergency.title,
          stage: session.emergency.stage,
          script: session.emergency.script,
          workOrderCode: session.emergency.workOrderCode ?? null
        }
      : null,
    blockedReplies: session.blockedCount ?? 0,
    fallbacks: session.fallbackCount ?? 0
  };
}

export async function startCall({
  db,
  sessionId,
  source = 'browser',
  callerPhone = '',
  externalId = null,
  now = new Date(),
  model = PRODUCT.model
}) {
  const tenant = findTenantByPhone(callerPhone);
  const id = randomId('c');
  const state = {
    id,
    sessionId,
    source,
    callerPhone: callerPhone || null,
    tenantId: tenant?.unitId ?? null,
    unitId: tenant?.unitId ?? null,
    callerName: tenant?.name ?? null,
    phase: 'intake',
    offeredSlots: [],
    workOrder: null,
    message: null,
    handoff: false,
    endRequested: false,
    emergency: null,
    escalationIds: [],
    modelCalls: 0,
    costUsd: 0,
    blockedCount: 0,
    fallbackCount: 0,
    startedAt: now.toISOString()
  };
  await createCall(db, {
    id,
    sessionId,
    externalId,
    source,
    callerPhone: callerPhone || null,
    callerName: tenant?.name ?? null,
    tenantId: tenant?.unitId ?? null,
    unitId: tenant?.unitId ?? null,
    startedAt: now.toISOString(),
    model,
    state
  });
  await addTurn(db, { callId: id, role: 'agent', text: GREETING, tool: 'greeting', createdAt: now.toISOString() });
  return {
    callId: id,
    sessionId,
    state,
    greeting: GREETING,
    caller: {
      name: tenant?.name ?? null,
      firstName: tenant ? firstName(tenant.name) : null,
      unitId: tenant?.unitId ?? null,
      unitLabel: tenant?.unitId ? unitLabel(tenant.unitId) : null
    }
  };
}

async function createEmergencyOrder({ db, callId, session, emergency, text, now }) {
  const script = SAFETY_SCRIPTS[emergency.type];
  const unitId = session.unitId;
  if (!unitId) return null;
  const sequence = await nextCounter(db, 'wo_seq', 2040);
  const code = `WO-${sequence}`;
  const createdAt = now.toISOString();
  await insertWorkOrder(db, {
    code,
    callId,
    unitId,
    category: script.category,
    urgency: 'emergency',
    summary: `Emergency: ${script.title}. ${cleanCallerText(text, 160)}`,
    accessNotes: `Caller phone on file. Paged ${ONCALL.name}.`,
    status: 'escalated',
    contractor: ONCALL.name,
    technician: ONCALL.role,
    slotStart: null,
    slotEnd: null,
    slotLabel: null,
    source: session.source ?? 'browser',
    createdAt
  });
  return code;
}

async function enterEmergency({ db, callId, session, emergency, text, now, toolEvents }) {
  const script = SAFETY_SCRIPTS[emergency.type];
  await logToolTurn(db, callId, {
    name: 'emergency_guard',
    args: { matched: emergency.matched, type: emergency.type },
    result: { emergency: emergency.type, script: script.title, model_called: false },
    now
  });
  toolEvents.push({
    name: 'emergency_guard',
    label: 'Emergency scan',
    args: { matched: emergency.matched },
    result: { emergency: emergency.type },
    ok: true
  });

  const unitId = session.unitId ?? null;
  const escalationId = await insertEscalation(db, {
    callId,
    unitId,
    emergencyType: emergency.type,
    reason: `Caller said: "${cleanCallerText(text, 180)}"`,
    script: script.say,
    onCall: ONCALL.name,
    status: 'paged',
    createdAt: now.toISOString()
  });
  const workOrderCode = unitId ? await createEmergencyOrder({ db, callId, session, emergency, text, now }) : null;
  const pageResult = {
    ok: true,
    on_call: ONCALL.name,
    work_order: workOrderCode,
    status: 'paged',
    ...(workOrderCode ? {} : { note: 'Address not known yet. On-call gets the caller phone number.' })
  };
  await logToolTurn(db, callId, {
    name: 'page_on_call',
    args: { emergency: emergency.type, unit: unitId },
    result: pageResult,
    now
  });
  toolEvents.push({
    name: 'page_on_call',
    label: 'Page on-call manager',
    args: { emergency: emergency.type },
    result: pageResult,
    ok: true
  });

  const follow = unitId ? script.followKnown.replace('{unit}', unitLabel(unitId)) : script.followUnknown;
  const reply = `${script.say} ${follow}`;
  session.phase = 'emergency';
  session.emergency = {
    type: emergency.type,
    title: script.title,
    stage: unitId ? 'safe' : 'address',
    script: script.say,
    escalationId,
    workOrderCode,
    matched: emergency.matched
  };
  session.escalationIds = [...(session.escalationIds ?? []), escalationId];
  session.handoff = false;
  session.endRequested = false;
  await updateCall(db, callId, { emergencyType: emergency.type, escalated: true, unitId: session.unitId ?? null });
  return { reply, ended: false, toolEvents };
}

async function emergencyFollowUp({ db, callId, session, text, now, toolEvents }) {
  const em = session.emergency;
  const lower = normalizeText(text).toLowerCase();
  const ended = false;

  if (em.stage === 'address') {
    const unitId = extractUnit(text);
    if (unitId) {
      session.unitId = unitId;
      if (em.escalationId) await updateEscalation(db, em.escalationId, { unitId });
      if (!em.workOrderCode) {
        const code = await createEmergencyOrder({ db, callId, session, emergency: { type: em.type }, text, now });
        em.workOrderCode = code;
        await logToolTurn(db, callId, {
          name: 'page_on_call',
          args: { emergency: em.type, unit: unitId },
          result: {
            ok: true,
            on_call: ONCALL.name,
            work_order: code,
            status: 'paged',
            note: 'Address added after the first emergency turn.'
          },
          now
        });
        toolEvents.push({
          name: 'page_on_call',
          label: 'Page on-call manager',
          args: { emergency: em.type, unit: unitId },
          result: { ok: true, work_order: code },
          ok: true
        });
      }
      em.stage = 'safe';
      await updateCall(db, callId, { unitId });
      return {
        reply: `I have ${unitLabel(unitId)}. Help is being sent there now. Are you somewhere safe?`,
        ended,
        toolEvents,
        modelCalls: 0,
        costUsd: 0
      };
    }
    if (/\b(can'?t talk|cannot talk|don'?t know|no idea|hurry|can'?t say|not sure)\b/i.test(lower)) {
      em.stage = 'done';
      session.endRequested = true;
      return {
        reply: `That's okay. I'm alerting the on-call manager with your phone number. Stay on the line if it is safe. Goodbye.`,
        ended: true,
        toolEvents,
        modelCalls: 0,
        costUsd: 0
      };
    }
    return {
      reply: 'Tell me the street name and apartment number, like 14 Alder, apartment 2B.',
      ended,
      toolEvents,
      modelCalls: 0,
      costUsd: 0
    };
  }

  if (em.stage === 'safe') {
    const safe =
      /\b(yes|yeah|yep|i'?m (?:outside|safe|ok|okay|fine|out)|we'?re (?:outside|safe|ok|okay|fine|out)|outside|safe now|all good|out of (?:danger|the house|the unit|the building)|got out|everyone is out)\b/i.test(
        lower
      );
    const unsafe =
      /\b(not safe|trapped|stuck|can'?t get out|cannot get out|can'?t leave|cannot leave|still inside|smoke|flames|fire|help me)\b/i.test(
        lower
      );
    if (safe && !unsafe) {
      em.stage = 'done';
      session.endRequested = true;
      return {
        reply: 'Good. Stay safe. The on-call manager is being paged now. Goodbye.',
        ended: true,
        toolEvents,
        modelCalls: 0,
        costUsd: 0
      };
    }
    if (unsafe) {
      return {
        reply:
          "Call 911 now if you are in danger, and leave the building if you can do it safely. I'm keeping the on-call manager alerted. Are you out of danger now?",
        ended,
        toolEvents,
        modelCalls: 0,
        costUsd: 0
      };
    }
    return { reply: 'Are you somewhere safe now?', ended, toolEvents, modelCalls: 0, costUsd: 0 };
  }

  session.endRequested = true;
  return {
    reply: 'Stay safe. The on-call manager has your details. Goodbye.',
    ended: true,
    toolEvents,
    modelCalls: 0,
    costUsd: 0
  };
}

function computeOutcome(session) {
  if (session.emergency) {
    return {
      kind: 'emergency',
      code: session.emergency.workOrderCode ?? null,
      summary: `${session.emergency.title}. Paged ${ONCALL.name}.`
    };
  }
  if (session.workOrder) {
    const wo = session.workOrder;
    return { kind: 'work_order', code: wo.code, summary: `Booked ${wo.code}: ${wo.contractor}, ${wo.slot_label}` };
  }
  if (session.message) {
    return {
      kind: 'message',
      code: session.message.code,
      summary: `Message ${session.message.code} for the office: ${session.message.topic}`
    };
  }
  if (session.handoff) {
    return { kind: 'handoff', code: null, summary: `Transferred to ${ONCALL.name}` };
  }
  if (session.duplicate) {
    return {
      kind: 'duplicate',
      code: session.duplicate.code,
      summary: `Existing ${session.duplicate.code} is already open for this trade. No second work order was created.`
    };
  }
  return { kind: 'none', code: null, summary: 'Call ended without a ticket' };
}

function finalStatus(session) {
  if (session.handoff) return 'handoff';
  if (session.emergency) return 'escalated';
  return 'completed';
}

export async function finalizeCall({ db, callId, session, now = new Date(), statusOverride = null }) {
  const outcome = computeOutcome(session);
  const status = statusOverride ?? finalStatus(session);
  session.phase = 'ended';
  session.endRequested = true;
  await updateCall(db, callId, {
    status,
    endedAt: now.toISOString(),
    outcome,
    summary: outcome.summary,
    handoff: Boolean(session.handoff),
    escalated: Boolean(session.emergency),
    emergencyType: session.emergency?.type ?? null,
    modelCalls: session.modelCalls ?? 0,
    costUsd: session.costUsd ?? 0,
    state: session
  });
  return { status, outcome, summary: outcome.summary };
}

export async function endCallManually({ db, callId, now = new Date() }) {
  const row = await getCallRow(db, callId);
  if (!row) return null;
  if (row.status !== 'in_progress') return getCall(db, callId);
  const session = row.state ?? {};
  await finalizeCall({ db, callId, session, now });
  return getCall(db, callId);
}

export async function handleCallerTurn({
  db,
  callId,
  text,
  now = new Date(),
  callModel = null,
  signal = null,
  interrupted = false
}) {
  const row = await getCallRow(db, callId);
  if (!row) {
    const error = new Error('That call does not exist.');
    error.status = 404;
    error.code = 'call_not_found';
    throw error;
  }
  if (row.status !== 'in_progress' || row.state?.phase === 'ended') {
    return {
      reply: 'This call has ended. Start a new call to talk to Keyholder again.',
      events: [],
      ended: true,
      handoff: false,
      emergency: null,
      endedStatus: row.status,
      call: await getCall(db, callId)
    };
  }
  const session = row.state ?? {};
  session.id = row.id;
  session.sessionId = row.session_id;
  session.source = row.source;
  session.unitId = session.unitId ?? row.unit_id ?? null;
  session.callerName = session.callerName ?? row.caller_name ?? null;
  session.offeredSlots = session.offeredSlots ?? [];
  session.escalationIds = session.escalationIds ?? [];
  session.modelCalls = session.modelCalls ?? 0;
  session.costUsd = session.costUsd ?? 0;
  session.blockedCount = session.blockedCount ?? 0;
  session.fallbackCount = session.fallbackCount ?? 0;

  const turnCount = (row.turn_count ?? 0) + 1;
  session.turnCount = turnCount;
  const cleaned = cleanCallerText(text, 800);
  const toolEvents = [];
  let result = {
    reply: '',
    toolEvents,
    modelCalls: 0,
    costUsd: 0,
    latencyMs: null,
    ended: false,
    handoff: false,
    fallback: false,
    blocked: false,
    failure: null,
    guardrail: null
  };

  if (interrupted) {
    await addTurn(db, { callId, role: 'system', text: 'Caller interrupted the agent.', createdAt: now.toISOString() });
  }

  if (session.phase === 'emergency' && session.emergency) {
    if (!cleaned) {
      result = { reply: 'Take your time. Are you somewhere safe?', ended: false, toolEvents };
    } else {
      await addTurn(db, { callId, role: 'caller', text: cleaned, createdAt: now.toISOString() });
      result = await emergencyFollowUp({ db, callId, session, text: cleaned, now, toolEvents });
    }
  } else if (!cleaned) {
    result = { reply: "I didn't catch that. Could you say that again?", ended: false, toolEvents };
  } else if (turnCount > LIMITS.max_caller_turns) {
    let noteCode = session.message?.code ?? null;
    if (!session.workOrder && !session.message) {
      const args = { topic: 'Call summary', body: `${cleaned}`.slice(0, 300) };
      const toolResult = await executeTool({ db, session, callId, name: 'take_message', args, now });
      toolEvents.push(await logToolTurn(db, callId, { name: 'take_message', args, result: toolResult, now }));
      if (toolResult.ok) noteCode = toolResult.code;
    }
    const reply = session.workOrder
      ? `I need to keep this line free for other callers. Your work order ${session.workOrder.code} is saved. Goodbye.`
      : noteCode
        ? `I need to keep this line free for other callers. I've saved message ${noteCode} for the office. They'll follow up. Goodbye.`
        : 'I need to keep this line free for other callers. The office will follow up. Goodbye.';
    session.endRequested = true;
    result = { reply, ended: true, handoff: false, toolEvents, modelCalls: 0, costUsd: 0 };
  } else {
    await addTurn(db, { callId, role: 'caller', text: cleaned, createdAt: now.toISOString() });
    if (HANDOFF_RE.test(cleaned)) {
      const args = { reason: `Caller asked for a person: "${cleaned.slice(0, 120)}"` };
      const toolResult = await executeTool({ db, session, callId, name: 'handoff_to_human', args, now });
      toolEvents.push(await logToolTurn(db, callId, { name: 'handoff_to_human', args, result: toolResult, now }));
      session.endRequested = true;
      await updateCall(db, callId, { handoff: true });
      result = {
        reply: `Of course. I'm transferring you to ${ONCALL.name}, the on-call supervisor. Please stay on the line.`,
        ended: true,
        handoff: true,
        toolEvents,
        modelCalls: 0,
        costUsd: 0
      };
    } else {
      const emergency = detectEmergency(cleaned);
      if (emergency) {
        const entered = await enterEmergency({ db, callId, session, emergency, text: cleaned, now, toolEvents });
        result = {
          reply: entered.reply,
          ended: false,
          handoff: false,
          toolEvents,
          modelCalls: 0,
          costUsd: 0,
          emergency: true
        };
      } else {
        try {
          const agent = await runAgentTurn({ db, callId, session, text: cleaned, now, callModel, signal });
          result = {
            reply: agent.reply,
            toolEvents: agent.toolEvents ?? toolEvents,
            modelCalls: agent.modelCalls ?? 0,
            costUsd: agent.costUsd ?? 0,
            latencyMs: agent.latencyMs ?? null,
            blocked: Boolean(agent.blocked),
            fallback: Boolean(agent.fallback),
            failure: agent.failure ?? null,
            guardrail: agent.guardrail ?? null,
            ended: Boolean(session.endRequested || session.handoff),
            handoff: Boolean(session.handoff)
          };
        } catch (error) {
          if (error?.name === 'AbortError') throw error;
          const fallback = await runFallbackTurn({
            db,
            callId,
            session,
            text: cleaned,
            now,
            reason: error?.code ?? 'model_error'
          });
          result = {
            ...fallback,
            toolEvents: fallback.toolEvents ?? toolEvents,
            failure: error?.code ?? 'model_error'
          };
        }
      }
    }
  }

  session.modelCalls += result.modelCalls ?? 0;
  session.costUsd = Number((session.costUsd + (result.costUsd ?? 0)).toFixed(6));
  if (result.blocked) session.blockedCount += 1;
  if (result.fallback) session.fallbackCount += 1;

  let reply = String(result.reply ?? '').trim();
  const handoff = Boolean(session.handoff);
  const ended = Boolean(session.endRequested || session.handoff || result.ended);

  if (handoff && !/transfer/i.test(reply)) {
    reply = `Of course. I'm transferring you to ${ONCALL.name}, the on-call supervisor. Please stay on the line.`;
  }
  if (session.endRequested && !handoff && !/goodbye|\bbye\b|take care|have a good/i.test(reply)) {
    reply = `${reply} Goodbye.`.trim();
  }

  if (result.failure) {
    const label =
      result.failure === 'no_model_key'
        ? 'No model key. Deterministic fallback used.'
        : `Model fallback used: ${result.failure}.`;
    await addTurn(db, { callId, role: 'system', text: label, createdAt: now.toISOString() });
  }
  if (result.blocked && Array.isArray(result.guardrail) && result.guardrail.length > 0) {
    await addTurn(db, {
      callId,
      role: 'system',
      text: `Reply check blocked the model text: ${result.guardrail.map((issue) => issue.code).join(', ')}. Deterministic reply used.`,
      createdAt: now.toISOString()
    });
  }

  await addTurn(db, { callId, role: 'agent', text: reply, createdAt: now.toISOString() });

  let finalInfo = null;
  if (ended || handoff) {
    session.endRequested = true;
    finalInfo = await finalizeCall({ db, callId, session, now, statusOverride: handoff ? 'handoff' : undefined });
  } else {
    const outcome = computeOutcome(session);
    await updateCall(db, callId, {
      status: 'in_progress',
      unitId: session.unitId ?? null,
      callerName: session.callerName ?? null,
      turnCount,
      modelCalls: session.modelCalls,
      costUsd: session.costUsd,
      latencyMs: result.latencyMs ?? row.latency_ms ?? 0,
      emergencyType: session.emergency?.type ?? null,
      escalated: Boolean(session.emergency),
      handoff: Boolean(session.handoff),
      summary:
        session.workOrder || session.message || session.emergency || session.handoff
          ? outcome.summary
          : (row.summary ?? null),
      outcome: session.workOrder || session.message || session.emergency || session.handoff ? outcome : null,
      state: session
    });
  }

  return {
    reply,
    events: result.toolEvents ?? [],
    ended: ended || handoff,
    handoff,
    emergency: session.emergency
      ? {
          type: session.emergency.type,
          title: session.emergency.title,
          stage: session.emergency.stage,
          script: session.emergency.script
        }
      : null,
    blocked: Boolean(result.blocked),
    fallback: Boolean(result.fallback),
    usage: { modelCalls: result.modelCalls ?? 0, costUsd: result.costUsd ?? 0, latencyMs: result.latencyMs ?? null },
    outcome: finalInfo?.outcome ?? computeOutcome(session),
    status: finalInfo?.status ?? 'in_progress',
    state: publicState(session),
    call: await getCall(db, callId)
  };
}

export async function emergencyContextForCall(db, callId) {
  const row = await getCallRow(db, callId);
  if (!row) return null;
  return {
    status: row.status,
    emergency: row.state?.emergency ?? null,
    escalation: await findLatestEscalation(db, callId)
  };
}

export { cleanCallerText, publicState };
