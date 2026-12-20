// The model loop and the deterministic fallback. The model proposes tool calls and wording.
// Code executes every tool, checks every reply against tool facts, and falls back when needed.

import { firstName, LIMITS, ONCALL, PRODUCT, SYSTEM_PROMPT, TOOL_LABELS, TRADES, unitLabel } from './kb.mjs';
import { addTurn, listTurns } from './store.mjs';
import { executeTool, TOOL_SCHEMAS } from './tools.mjs';
import { classify, enforceReply, extractUnit, normalizeText } from './triage.mjs';

function cleanText(value, max = 800) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function slotText(slot) {
  return String(slot?.slot_label ?? '').replace(/\.+$/, '');
}

function parseArgs(raw) {
  if (typeof raw !== 'string') return raw && typeof raw === 'object' ? raw : {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function transcriptFrom(turns) {
  const lines = [];
  for (const turn of turns) {
    if (turn.role === 'caller' && turn.text) lines.push(`Caller: ${cleanText(turn.text, 320)}`);
    else if (turn.role === 'agent' && turn.text && turn.tool !== 'greeting')
      lines.push(`Keyholder: ${cleanText(turn.text, 320)}`);
  }
  return lines.slice(-12).join('\n');
}

function stateBlock(session, now) {
  const lines = [];
  lines.push(`Demo clock: ${now.toISOString()} (UTC).`);
  lines.push(
    `Caller: ${session.callerName ? `${firstName(session.callerName)} (matched by caller ID)` : 'Unknown caller, not matched by caller ID'}.`
  );
  lines.push(`Unit on file: ${session.unitId ? unitLabel(session.unitId) : 'none yet'}.`);
  if (session.offeredSlots?.length) {
    lines.push(
      `Slots currently offered: ${session.offeredSlots
        .map((slot) => `${slot.slot_id} (${slot.contractor}, ${slot.slot_label})`)
        .join('; ')}.`
    );
  } else {
    lines.push('Slots currently offered: none.');
  }
  if (session.workOrder)
    lines.push(
      `Work order already created: ${session.workOrder.code} with ${session.workOrder.contractor}, ${session.workOrder.slot_label}.`
    );
  if (session.message)
    lines.push(`Office message already logged: ${session.message.code}, topic ${session.message.topic}.`);
  if (session.handoff) lines.push('Handoff to a person is already recorded.');
  if (session.fb?.step && session.fb.step !== 'start') lines.push(`Fallback notes: ${JSON.stringify(session.fb)}`);
  return lines.join('\n');
}

export async function callFacts(db, callId, session) {
  const [workOrders, messages, escalations, toolRows] = await Promise.all([
    db
      .prepare(
        'SELECT code, contractor, technician, slot_label, slot_start, category, urgency FROM work_orders WHERE call_id = ?'
      )
      .bind(callId)
      .all(),
    db.prepare('SELECT code, topic FROM messages WHERE call_id = ?').bind(callId).all(),
    db.prepare('SELECT id, emergency_type, status FROM escalations WHERE call_id = ?').bind(callId).all(),
    db
      .prepare("SELECT tool_result FROM turns WHERE call_id = ? AND role = 'tool' AND tool = 'create_work_order'")
      .bind(callId)
      .all()
  ]);
  // A refused duplicate returns a real existing work order. Treat its code and window as facts so the
  // model can tell the caller about it, while still requiring a new work order for any booking claim.
  const duplicateOpen = [];
  for (const row of toolRows.results ?? []) {
    try {
      const parsed = JSON.parse(row.tool_result || '{}');
      if (parsed?.error === 'duplicate_open' && parsed.existing?.code) duplicateOpen.push(parsed.existing);
    } catch {
      // Ignore malformed tool results.
    }
  }
  const offered = Array.isArray(session.offeredSlots) ? session.offeredSlots : [];
  const knownSlots = duplicateOpen
    .filter((item) => item.slot_label)
    .map((item) => ({ slot_label: item.slot_label, contractor: item.contractor }));
  return {
    workOrders: workOrders.results ?? [],
    messages: messages.results ?? [],
    escalations: escalations.results ?? [],
    slots: [...offered, ...knownSlots],
    knownCodes: duplicateOpen.map((item) => item.code),
    duplicateOpen,
    handoff: Boolean(session.handoff)
  };
}

export async function logToolTurn(db, callId, { name, args, result, now, pending = false, errorCode = null }) {
  const label = TOOL_LABELS[name] ?? name;
  await addTurn(db, {
    callId,
    role: 'tool',
    text: label,
    tool: name,
    toolArgs: args ?? {},
    toolResult: errorCode ? { ok: false, error: errorCode } : (result ?? {}),
    createdAt: (now ?? new Date()).toISOString()
  });
  return {
    name,
    label,
    args: args ?? {},
    result: errorCode ? { ok: false, error: errorCode } : (result ?? {}),
    ok: !errorCode && result?.ok !== false,
    pending
  };
}

async function runTool(db, callId, session, name, args, now, toolEvents) {
  let result;
  try {
    result = await executeTool({ db, session, callId, name, args, now });
  } catch (error) {
    result = { ok: false, error: 'tool_failed', message: String(error?.message ?? 'Tool failed') };
  }
  const event = await logToolTurn(db, callId, { name, args, result, now });
  toolEvents.push(event);
  return result;
}

export async function runAgentTurn({ db, callId, session, text, now = new Date(), callModel, signal = null }) {
  if (!callModel) {
    const fallbackResult = await runFallbackTurn({ db, callId, session, text, now, reason: 'no_model_key' });
    return { ...fallbackResult, failure: 'no_model_key' };
  }
  const startedAt = Date.now();
  const turns = await listTurns(db, callId, 80);
  const history = transcriptFrom(turns);
  const userContent = `${stateBlock(session, now)}\n\nConversation so far:\n${history || '(no earlier turns)'}\n\nCaller just said: "${cleanText(text, 500)}"`;
  const toolItems = [];
  const toolEvents = [];
  let modelCalls = 0;
  let costUsd = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let finalText = '';
  let failure = null;

  try {
    for (let round = 0; round < LIMITS.max_tool_rounds; round++) {
      const response = await callModel.respond({
        model: PRODUCT.model,
        instructions: SYSTEM_PROMPT,
        input: [{ role: 'user', content: userContent }, ...toolItems],
        tools: TOOL_SCHEMAS,
        maxTokens: 260,
        temperature: 0.3,
        signal
      });
      modelCalls += 1;
      tokensIn += response.usage.input_tokens;
      tokensOut += response.usage.output_tokens;
      costUsd += response.usage.cost_usd;
      if (response.toolCalls.length === 0) {
        finalText = cleanText(response.text, 1200);
        break;
      }
      for (const call of response.toolCalls) {
        const args = parseArgs(call.arguments);
        const result = await runTool(db, callId, session, call.name, args, now, toolEvents);
        toolItems.push({ type: 'function_call', call_id: call.callId, name: call.name, arguments: call.arguments });
        toolItems.push({ type: 'function_call_output', call_id: call.callId, output: JSON.stringify(result) });
      }
    }
    if (!finalText) failure = 'tool_loop_limit';
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    failure = error?.code ?? 'model_error';
  }

  const latencyMs = Date.now() - startedAt;
  if (failure) {
    const fallbackResult = await runFallbackTurn({ db, callId, session, text, now, reason: failure });
    return {
      ...fallbackResult,
      toolEvents: [...toolEvents, ...fallbackResult.toolEvents],
      modelCalls,
      costUsd,
      tokensIn,
      tokensOut,
      latencyMs,
      failure
    };
  }

  const facts = await callFacts(db, callId, session);
  const enforcement = enforceReply(finalText, facts);
  if (enforcement.ok) {
    return {
      reply: finalText,
      toolEvents,
      blocked: false,
      guardrail: null,
      modelCalls,
      costUsd,
      tokensIn,
      tokensOut,
      latencyMs,
      failure: null,
      fallback: false
    };
  }

  // The model reply failed the fact check. Use a deterministic reply built from the real state.
  const safe = await safeReplyFromState({ db, callId, session, text, now, facts });
  return {
    reply: safe.reply,
    toolEvents: [...toolEvents, ...(safe.toolEvents ?? [])],
    blocked: true,
    guardrail: enforcement.issues,
    modelCalls,
    costUsd,
    tokensIn,
    tokensOut,
    latencyMs,
    failure: null,
    fallback: safe.fallback === true
  };
}

async function safeReplyFromState({ db, callId, session, text, now, facts }) {
  if (session.workOrder) {
    const wo = session.workOrder;
    return {
      reply: `You're booked. Work order ${wo.code} with ${wo.contractor}, ${slotText(wo)}. They'll call before arriving. Anything else?`,
      fallback: false
    };
  }
  if (session.message) {
    const msg = session.message;
    return {
      reply: `Thanks. I've logged message ${msg.code} for the office. They'll follow up during business hours. Anything else?`,
      fallback: false
    };
  }
  if (session.handoff) {
    return {
      reply: `Of course. I'm transferring you to ${ONCALL.name}, the on-call supervisor. Please stay on the line.`,
      fallback: false
    };
  }
  const openExisting =
    Array.isArray(facts.duplicateOpen) && facts.duplicateOpen.length > 0
      ? facts.duplicateOpen[facts.duplicateOpen.length - 1]
      : null;
  if (openExisting) {
    return {
      reply: `There's already an open work order for this, ${openExisting.code}, with ${openExisting.contractor ?? 'our crew'}. I won't create a second one. I can leave a note for the office instead. Would you like that?`,
      fallback: false
    };
  }
  const toolEvents = [];
  const fallback = await runFallbackTurn({ db, callId, session, text, now, reason: 'reply_blocked', toolEvents });
  // A model reply that failed checks is replaced by the deterministic next step, even if no ticket exists yet.
  if (!session.workOrder && !session.message && !session.handoff) {
    const fresh = await callFacts(db, callId, session);
    const check = enforceReply(fallback.reply, fresh);
    if (check.ok) return { ...fallback, fallback: true };
    return {
      reply:
        'I want to make sure I get this right. I can have the on-call supervisor call you back about this. Does that work?',
      fallback: true,
      toolEvents
    };
  }
  return { ...fallback, fallback: true };
}

function messageTopic(text) {
  const rules = [
    [/\b(lease|renewal)\b/i, 'Lease renewal'],
    [/\brent\b/i, 'Rent question'],
    [/\bdeposit\b/i, 'Deposit question'],
    [/\bparking\b/i, 'Parking'],
    [/\b(noise|neighbor)\b/i, 'Noise concern'],
    [/\btrash\b/i, 'Trash'],
    [/\b(move[- ]?out|moving out)\b/i, 'Move-out'],
    [/\bsublet\b/i, 'Sublet'],
    [/\bpet policy\b/i, 'Pet policy'],
    [/\b(late fee|payment|receipt)\b/i, 'Payment question']
  ];
  for (const [pattern, label] of rules) {
    if (pattern.test(text)) return label;
  }
  return 'Office follow-up';
}

function callerTexts(turns) {
  return turns.filter((turn) => turn.role === 'caller' && turn.text).map((turn) => cleanText(turn.text, 320));
}

function yesAnswer(text) {
  return /\b(yes|yeah|yep|yup|sure|okay|ok\b|that works|works for me|book it|please book|sounds good|go ahead|please do)\b/i.test(
    text
  );
}

function noAnswer(text) {
  return /\b(no\b|nope|not really|another|different|later|doesn'?t work|won'?t work|can'?t)\b/i.test(text);
}

function doneTalking(text) {
  return /\b(no,? (?:thanks|thank you)|that'?s all|that is all|nothing else|thanks,? bye|thank you,? bye|goodbye|bye\b|done\b)\b/i.test(
    text
  );
}

// Deterministic state machine used when the model is unavailable, fails, or its reply fails checks.
export async function runFallbackTurn({
  db,
  callId,
  session,
  text,
  now = new Date(),
  reason = 'fallback',
  toolEvents = []
}) {
  let fb = session.fb;
  if (!fb) {
    fb = {
      step: 'start',
      category: null,
      urgency: null,
      summary: '',
      access: 'Call ahead',
      slots: [],
      slotId: null,
      awaiting: false
    };
    session.fb = fb;
  }
  const caller = cleanText(text, 500);
  const turns = await listTurns(db, callId, 80);
  const allCaller = callerTexts(turns).join(' ');
  const run = (name, args) => runTool(db, callId, session, name, args, now, toolEvents);

  if (session.handoff) {
    return {
      reply: `You're being transferred to ${ONCALL.name}. Please stay on the line.`,
      toolEvents,
      modelCalls: 0,
      costUsd: 0,
      fallback: true,
      failure: reason,
      ended: true,
      handoff: true,
      blocked: false
    };
  }

  if (session.workOrder) {
    const wo = session.workOrder;
    if (doneTalking(caller) || (fb.step === 'done' && !/\?/.test(caller))) {
      session.endRequested = true;
      fb.step = 'done';
      return {
        reply: "You're welcome. Goodbye.",
        toolEvents,
        modelCalls: 0,
        costUsd: 0,
        fallback: true,
        failure: reason,
        ended: true,
        handoff: false,
        blocked: false
      };
    }
    fb.step = 'done';
    return {
      reply: `Work order ${wo.code} is booked with ${wo.contractor} for ${slotText(wo)}. They'll call before arriving. Anything else?`,
      toolEvents,
      modelCalls: 0,
      costUsd: 0,
      fallback: true,
      failure: reason,
      ended: false,
      handoff: false,
      blocked: false
    };
  }

  if (session.message) {
    const msg = session.message;
    if (doneTalking(caller) || (fb.step === 'done' && !/\?/.test(caller))) {
      session.endRequested = true;
      fb.step = 'done';
      return {
        reply: "You're welcome. Goodbye.",
        toolEvents,
        modelCalls: 0,
        costUsd: 0,
        fallback: true,
        failure: reason,
        ended: true,
        handoff: false,
        blocked: false
      };
    }
    fb.step = 'done';
    return {
      reply: `Message ${msg.code} is with the office. They'll follow up during business hours. Anything else?`,
      toolEvents,
      modelCalls: 0,
      costUsd: 0,
      fallback: true,
      failure: reason,
      ended: false,
      handoff: false,
      blocked: false
    };
  }

  if (!session.unitId) {
    const unitId = extractUnit(caller) ?? extractUnit(allCaller);
    if (unitId) {
      session.unitId = unitId;
      fb.step = 'unit_found';
    } else {
      fb.step = 'need_unit';
      return {
        reply: 'I can help with that. Which building and apartment are you in? For example, 14 Alder, apartment 2B.',
        toolEvents,
        modelCalls: 0,
        costUsd: 0,
        fallback: true,
        failure: reason,
        ended: false,
        handoff: false,
        blocked: false
      };
    }
  }

  const guess = classify(allCaller.length > 400 ? allCaller.slice(-400) : allCaller);
  if (!fb.category) {
    if (guess.emergency) {
      // Emergencies never reach the fallback; this guard keeps the flow safe if one slips through.
      return {
        reply: 'If you are in danger, leave the building and call 911 now.',
        toolEvents,
        modelCalls: 0,
        costUsd: 0,
        fallback: true,
        failure: reason,
        ended: false,
        handoff: true,
        blocked: false
      };
    }
    if (guess.category === 'message') {
      const result = await run('take_message', {
        topic: messageTopic(allCaller),
        body: cleanText(allCaller.slice(-280) || 'Caller asked for an office follow-up.', 300)
      });
      fb.step = 'done';
      return {
        reply: result.ok
          ? `Thanks. I've logged message ${result.code} for the office. They'll follow up during business hours. Anything else?`
          : 'I can pass that to the office. They will follow up during business hours.',
        toolEvents,
        modelCalls: 0,
        costUsd: 0,
        fallback: true,
        failure: reason,
        ended: false,
        handoff: false,
        blocked: false
      };
    }
    if (!guess.category) {
      return {
        reply: "I'm here. Can you tell me a little more about what's going on?",
        toolEvents,
        modelCalls: 0,
        costUsd: 0,
        fallback: true,
        failure: reason,
        ended: false,
        handoff: false,
        blocked: false
      };
    }
    fb.category = guess.category;
    fb.urgency = guess.urgency === 'urgent' ? 'urgent' : 'routine';
    fb.summary = cleanText(
      callerTexts(turns)
        .filter((line) => line.length > 6)
        .slice(-2)
        .join(' ')
        .slice(0, 240) || 'Repair request reported by phone.',
      240
    );
    fb.step = 'triaged';
  }

  if (fb.awaiting && fb.slotId) {
    if (yesAnswer(caller) && !noAnswer(caller)) {
      const result = await run('create_work_order', {
        category: fb.category,
        urgency: fb.urgency,
        summary: fb.summary,
        access_notes: fb.access,
        slot_id: fb.slotId
      });
      if (result.ok) {
        fb.awaiting = false;
        fb.step = 'done';
        return {
          reply: `You're booked. Work order ${result.code} with ${result.contractor}, ${slotText(result)}. They'll call before arriving. Anything else?`,
          toolEvents,
          modelCalls: 0,
          costUsd: 0,
          fallback: true,
          failure: reason,
          ended: false,
          handoff: false,
          blocked: false
        };
      }
      if (result.error === 'slot_taken' && result.slots?.length) {
        fb.slots = result.slots;
        fb.slotId = result.slots[0].slot_id;
        return {
          reply: `That window was just taken. I can book ${result.slots[0].contractor} for ${slotText(result.slots[0])} instead. Does that work?`,
          toolEvents,
          modelCalls: 0,
          costUsd: 0,
          fallback: true,
          failure: reason,
          ended: false,
          handoff: false,
          blocked: false
        };
      }
      if (result.error === 'duplicate_open') {
        fb.awaiting = false;
        fb.step = 'done';
        return {
          reply: `There's already an open work order for this, ${result.existing.code}, with ${result.existing.contractor}. I won't create a second one. I can leave a note for the office instead. Would you like that?`,
          toolEvents,
          modelCalls: 0,
          costUsd: 0,
          fallback: true,
          failure: reason,
          ended: false,
          handoff: false,
          blocked: false
        };
      }
      fb.awaiting = false;
      const message = await run('take_message', {
        topic: `${TRADES[fb.category]?.label ?? 'Repair'} follow-up`,
        body: cleanText(
          `${fb.summary}. Booking did not complete: ${result.message ?? result.error ?? 'unknown error'}`,
          300
        )
      });
      return {
        reply: message.ok
          ? `I couldn't finish the booking, so I logged message ${message.code} for the office. They'll follow up during business hours.`
          : "I couldn't finish the booking. The office will follow up during business hours.",
        toolEvents,
        modelCalls: 0,
        costUsd: 0,
        fallback: true,
        failure: reason,
        ended: false,
        handoff: false,
        blocked: false
      };
    }
    if (noAnswer(caller) || !yesAnswer(caller)) {
      const remaining = (fb.slots ?? []).filter((slot) => slot.slot_id !== fb.slotId);
      if (remaining.length > 0) {
        fb.slotId = remaining[0].slot_id;
        return {
          reply: `No problem. I can also offer ${remaining[0].contractor} for ${slotText(remaining[0])}. Does that work?`,
          toolEvents,
          modelCalls: 0,
          costUsd: 0,
          fallback: true,
          failure: reason,
          ended: false,
          handoff: false,
          blocked: false
        };
      }
      fb.awaiting = false;
      const message = await run('take_message', {
        topic: `${TRADES[fb.category]?.label ?? 'Repair'} scheduling`,
        body: cleanText(`${fb.summary}. Caller wants a different time than the offered windows.`, 300)
      });
      return {
        reply: message.ok
          ? `No problem. I logged message ${message.code} so the office can find a time that works. They'll follow up during business hours.`
          : 'No problem. The office will follow up to find a time that works.',
        toolEvents,
        modelCalls: 0,
        costUsd: 0,
        fallback: true,
        failure: reason,
        ended: false,
        handoff: false,
        blocked: false
      };
    }
  }

  if (!fb.slots?.length) {
    const result = await run('find_slots', { category: fb.category, urgency: fb.urgency });
    if (!result.ok || !result.slots?.length) {
      const message = await run('take_message', {
        topic: `${TRADES[fb.category]?.label ?? 'Repair'} request`,
        body: cleanText(`${fb.summary}. No visit window was available.`, 300)
      });
      return {
        reply: message.ok
          ? `I couldn't find an open visit window, so I logged message ${message.code} for the office. They'll follow up during business hours.`
          : "I couldn't find an open visit window. The office will follow up during business hours.",
        toolEvents,
        modelCalls: 0,
        costUsd: 0,
        fallback: true,
        failure: reason,
        ended: false,
        handoff: false,
        blocked: false
      };
    }
    fb.slots = result.slots;
    fb.slotId = result.slots[0].slot_id;
    fb.awaiting = true;
    return {
      reply: `I can book ${result.slots[0].contractor} for ${slotText(result.slots[0])}. Does that work?`,
      toolEvents,
      modelCalls: 0,
      costUsd: 0,
      fallback: true,
      failure: reason,
      ended: false,
      handoff: false,
      blocked: false
    };
  }

  fb.awaiting = true;
  fb.slotId = fb.slotId ?? fb.slots[0].slot_id;
  const slot = fb.slots.find((item) => item.slot_id === fb.slotId) ?? fb.slots[0];
  return {
    reply: `I can book ${slot.contractor} for ${slotText(slot)}. Does that work?`,
    toolEvents,
    modelCalls: 0,
    costUsd: 0,
    fallback: true,
    failure: reason,
    ended: false,
    handoff: false,
    blocked: false
  };
}

export { normalizeText };
