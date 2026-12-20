// Keyholder Cloudflare Worker: static app, D1 dispatch board, browser call API, Adaption models,
// Twilio Conversation Relay WebSocket, TwiML webhook, and handoff dial.

import { createAdaptionClient, safeErrorCode } from './adaption.mjs';
import { endCallManually, finalizeCall, handleCallerTurn, startCall } from './engine.mjs';
import {
  DEMO_CALLERS,
  dateKey,
  formatPhone,
  LIMITS,
  ONCALL,
  PRODUCT,
  SUGGESTED_LINES,
  TOOL_LABELS,
  TRADES,
  unitLabel
} from './kb.mjs';
import {
  ensureStore,
  getCall,
  getCallBySession,
  getCallRow,
  getCounter,
  getDesk,
  incrementCounter,
  updateCall
} from './store.mjs';
import { classify, speakable } from './triage.mjs';
import {
  buildHandoffTwiML,
  buildMessageTwiML,
  buildVoiceTwiML,
  formToObject,
  parseHandoffData,
  publicBaseUrl,
  splitForSpeech,
  twilioPhoneStatus,
  verifyHttpWebhook,
  verifyRelayHandshake
} from './twilio.mjs';

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()'
};

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self' https://cloudflareinsights.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function xmlResponse(xml, status = 200) {
  return new Response(xml, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/xml; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function textResponse(text, status = 200) {
  return new Response(text, {
    status,
    headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

function httpError(status, code, message, extra = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  error.extra = extra;
  return error;
}

async function readJson(request) {
  const raw = await request.text();
  if (raw.length > 32768) throw httpError(413, 'body_too_large', 'Request body is too large.');
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    return parsed;
  } catch {
    throw httpError(400, 'invalid_json', 'Request body must be a JSON object.');
  }
}

function checkSameOrigin(request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
  const origin = request.headers.get('Origin');
  if (!origin) return;
  let host = '';
  try {
    host = new URL(origin).host;
  } catch {
    throw httpError(403, 'bad_origin', 'Request origin is not allowed.');
  }
  if (host !== new URL(request.url).host) throw httpError(403, 'bad_origin', 'Request origin is not allowed.');
}

function metaFor(env, request) {
  const baseUrl = request ? publicBaseUrl(env, request) : '';
  return {
    product: PRODUCT,
    onCall: { name: ONCALL.name, role: ONCALL.role },
    notice: PRODUCT.notice,
    model: PRODUCT.model,
    limits: LIMITS,
    twilio: {
      configured: twilioPhoneStatus(env),
      relayReady: Boolean(env.TWILIO_AUTH_TOKEN),
      phone: env.TWILIO_PHONE_NUMBER || null,
      phoneFormatted: env.TWILIO_PHONE_NUMBER ? formatPhone(env.TWILIO_PHONE_NUMBER) : null,
      onCallConfigured: Boolean(env.ONCALL_PHONE),
      twimlPreview: baseUrl ? buildVoiceTwiML({ baseUrl }) : null
    },
    callers: DEMO_CALLERS.map((caller) => ({
      id: caller.id,
      name: caller.name,
      phone: caller.phone,
      phoneFormatted: formatPhone(caller.phone),
      hint: caller.hint,
      line: caller.line,
      unitId: caller.unitId,
      unitLabel: caller.unitId ? unitLabel(caller.unitId) : null
    })),
    suggested: SUGGESTED_LINES,
    trades: Object.fromEntries(Object.entries(TRADES).map(([key, value]) => [key, value.label])),
    toolLabels: TOOL_LABELS
  };
}

async function modelForTurn(env) {
  const client = createAdaptionClient({ apiKey: env.ADAPTION_API_KEY, timeoutMs: LIMITS.model_timeout_ms });
  if (!client) return null;
  const key = `model_turns:${dateKey()}`;
  const used = await getCounter(env.DB, key);
  if (used >= LIMITS.model_turns_per_day) return null;
  await incrementCounter(env.DB, key, 1);
  return client;
}

function validSessionId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(value);
}

async function handleStart(request, env) {
  const body = await readJson(request);
  await ensureStore(env);
  const db = env.DB;
  const pick =
    DEMO_CALLERS.find((caller) => caller.id === body.callerId) ??
    DEMO_CALLERS.find((caller) => formatPhone(caller.phone) === body.callerPhone || caller.phone === body.callerPhone);
  if (!pick) throw httpError(400, 'unknown_caller', 'Choose one of the demo callers.');
  const counterKey = `browser_calls:${dateKey()}`;
  const used = await getCounter(db, counterKey);
  if (used >= LIMITS.browser_calls_per_day) {
    throw httpError(429, 'demo_limit', 'The public call demo reached its daily call limit. Try again tomorrow.');
  }
  const sessionId = validSessionId(body.sessionId) ? body.sessionId : crypto.randomUUID();
  const started = await startCall({
    db,
    sessionId,
    source: 'browser',
    callerPhone: pick.phone,
    now: new Date(),
    model: body.model ? PRODUCT.model : PRODUCT.model
  });
  await incrementCounter(db, counterKey, 1);
  const detail = await getCall(db, started.callId);
  return jsonResponse({
    sessionId,
    callId: started.callId,
    greeting: started.greeting,
    caller: started.caller,
    call: detail
  });
}

async function handleTurn(request, env) {
  const body = await readJson(request);
  if (!validSessionId(body.sessionId)) throw httpError(400, 'invalid_session', 'That call session is not valid.');
  const text = String(body.text ?? '').slice(0, 1000);
  const interrupted = body.interrupted === true;
  await ensureStore(env);
  const db = env.DB;
  const call = await getCallBySession(db, body.sessionId);
  if (!call || call.source !== 'browser')
    throw httpError(404, 'call_not_found', 'That call does not exist. Start a new call.');
  if (call.status !== 'in_progress') {
    return jsonResponse({
      reply: 'This call has ended. Start a new call to talk to Keyholder again.',
      events: [],
      ended: true,
      handoff: Boolean(call.handoff),
      emergency: null,
      outcome: call.outcome ?? null,
      status: call.status,
      call: await getCall(db, call.id)
    });
  }
  if (!text.trim() && !interrupted) throw httpError(400, 'empty_text', 'Say something or type a line first.');
  const callModel = await modelForTurn(env);
  const result = await handleCallerTurn({ db, callId: call.id, text, now: new Date(), callModel, interrupted });
  return jsonResponse(result);
}

async function handleEnd(request, env) {
  const body = await readJson(request);
  if (!validSessionId(body.sessionId)) throw httpError(400, 'invalid_session', 'That call session is not valid.');
  await ensureStore(env);
  const call = await getCallBySession(env.DB, body.sessionId);
  if (!call || call.source !== 'browser') throw httpError(404, 'call_not_found', 'That call does not exist.');
  const detail = await endCallManually({ db: env.DB, callId: call.id, now: new Date() });
  return jsonResponse({ ended: true, call: detail });
}

async function handleTriageTest(request) {
  const body = await readJson(request);
  const text = String(body.text ?? '').slice(0, 2000);
  if (!text.trim()) throw httpError(400, 'empty_text', 'Add a caller sentence to test.');
  const result = classify(text);
  return jsonResponse({ ...result, scriptSpoken: result.script ? speakable(result.script) : null });
}

async function handleVoiceWebhook(request, env) {
  if (!env.TWILIO_AUTH_TOKEN) {
    return xmlResponse(buildMessageTwiML('This demo does not have a Twilio number connected yet.'), 503);
  }
  let params = {};
  try {
    const form = await request.formData();
    params = formToObject(form);
  } catch {
    params = {};
  }
  const valid = await verifyHttpWebhook({ request, env, params });
  if (!valid) return textResponse('Invalid Twilio signature.', 403);
  const baseUrl = publicBaseUrl(env, request);
  return xmlResponse(buildVoiceTwiML({ baseUrl }));
}

async function handleHandoffCallback(request, env) {
  if (!env.TWILIO_AUTH_TOKEN) return xmlResponse(buildMessageTwiML('Twilio is not connected in this demo.'), 503);
  let params = {};
  try {
    const form = await request.formData();
    params = formToObject(form);
  } catch {
    params = {};
  }
  const valid = await verifyHttpWebhook({ request, env, params });
  if (!valid) return textResponse('Invalid Twilio signature.', 403);
  const handoff = parseHandoffData(params.HandoffData ?? params.handoffData ?? '');
  const callSid = params.CallSid ?? params.callSid ?? null;
  if (callSid) {
    try {
      await ensureStore(env);
      const row = await env.DB.prepare(
        'SELECT id, status, state_json FROM calls WHERE external_id = ? ORDER BY created_at DESC LIMIT 1'
      )
        .bind(callSid)
        .first();
      if (row && row.status === 'in_progress') {
        const state = JSON.parse(row.state_json || '{}');
        const statusOverride = handoff.reasonCode === 'human-handoff' ? 'handoff' : undefined;
        await finalizeCall({ db: env.DB, callId: row.id, session: state, now: new Date(), statusOverride });
      }
    } catch (error) {
      console.error('handoff_finalize_failed', safeErrorCode(error));
    }
  }
  return xmlResponse(buildHandoffTwiML({ env, handoff }));
}

function estimateSpeechMs(text) {
  const words = String(text ?? '')
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.min(14000, Math.max(1100, words * 420 + 700));
}

function relayUpgrade(env, request) {
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();

  const ctx = {
    callId: null,
    sessionId: null,
    closed: false,
    generation: 0,
    busy: Promise.resolve(),
    interruptedDuringTurn: false,
    abort: null,
    silenceTimer: null,
    graceTimer: null,
    endTimer: null
  };

  const send = (payload) => {
    if (ctx.closed) return;
    try {
      server.send(JSON.stringify(payload));
    } catch {
      ctx.closed = true;
    }
  };

  const clearEndTimer = () => {
    if (ctx.endTimer) {
      clearTimeout(ctx.endTimer);
      ctx.endTimer = null;
    }
  };
  const clearSilence = () => {
    if (ctx.silenceTimer) {
      clearTimeout(ctx.silenceTimer);
      ctx.silenceTimer = null;
    }
    if (ctx.graceTimer) {
      clearTimeout(ctx.graceTimer);
      ctx.graceTimer = null;
    }
  };
  const clearAllTimers = () => {
    clearSilence();
    clearEndTimer();
  };

  const sendSpeech = (text, preemptible = false) => {
    const chunks = splitForSpeech(text);
    if (chunks.length === 0) return 0;
    chunks.forEach((chunk, index) => {
      const last = index === chunks.length - 1;
      send({ type: 'text', token: last ? chunk : `${chunk} `, last, interruptible: true, preemptible });
    });
    return chunks.length;
  };

  const finishWithEnd = ({ handoffData = null, text = '' }) => {
    clearAllTimers();
    const waitMs = text ? estimateSpeechMs(text) : 900;
    ctx.endTimer = setTimeout(() => {
      if (ctx.closed) return;
      const payload = { type: 'end' };
      if (handoffData) payload.handoffData = JSON.stringify(handoffData);
      send(payload);
    }, waitMs);
  };

  const armSilence = () => {
    clearSilence();
    ctx.silenceTimer = setTimeout(() => {
      if (ctx.closed || !ctx.callId) return;
      sendSpeech('Are you still there?');
      ctx.graceTimer = setTimeout(async () => {
        if (ctx.closed || !ctx.callId) return;
        try {
          const row = await getCallRow(env.DB, ctx.callId);
          if (!row || row.status !== 'in_progress') return;
          const session = row.state ?? {};
          const closing = 'I will let you go for now. If you still need help, please call back. Goodbye.';
          session.endRequested = true;
          await finalizeCall({ db: env.DB, callId: row.id, session, now: new Date() });
          sendSpeech(closing, true);
          finishWithEnd({ text: closing });
        } catch (error) {
          console.error('relay_silence_failed', safeErrorCode(error));
        }
      }, 25000);
    }, 25000);
  };

  async function processPrompt(text, interrupted) {
    if (ctx.closed) return;
    const callId = ctx.callId;
    if (!callId) return;
    const gen = ctx.generation;
    const controller = new AbortController();
    ctx.abort = controller;
    clearAllTimers();
    try {
      const callModel = await modelForTurn(env);
      const result = await handleCallerTurn({
        db: env.DB,
        callId,
        text,
        now: new Date(),
        callModel,
        signal: controller.signal,
        interrupted
      });
      if (ctx.closed || gen !== ctx.generation) return;
      if (!result.reply) return;
      sendSpeech(result.reply);
      if (result.ended || result.handoff) {
        finishWithEnd({
          handoffData: result.handoff ? { reasonCode: 'human-handoff', reason: 'Caller asked for a person' } : null,
          text: result.reply
        });
      } else {
        armSilence();
      }
    } catch (error) {
      if (error?.name === 'AbortError' || gen !== ctx.generation) return;
      console.error('relay_turn_failed', safeErrorCode(error), error?.message ?? '');
      if (ctx.closed || gen !== ctx.generation) return;
      const apology = 'I am having trouble on this line. Let me get a person to help you. Please stay on the line.';
      sendSpeech(apology);
      finishWithEnd({
        handoffData: { reasonCode: 'human-handoff', reason: 'Relay error fallback' },
        text: apology
      });
    } finally {
      if (ctx.abort === controller) ctx.abort = null;
    }
  }

  function enqueuePrompt(text, interrupted) {
    ctx.busy = ctx.busy
      .then(() => processPrompt(text, interrupted))
      .catch((error) => console.error('relay_queue_failed', safeErrorCode(error)));
  }

  async function handleSetup(msg) {
    const sessionId = String(msg.sessionId ?? '') || crypto.randomUUID();
    ctx.sessionId = sessionId;
    ctx.closed = false;
    try {
      if (msg.connectionType === 'reconnect') {
        const existing = await getCallBySession(env.DB, sessionId);
        if (existing) {
          ctx.callId = existing.id;
          return;
        }
      }
      await ensureStore(env);
      const started = await startCall({
        db: env.DB,
        sessionId,
        source: 'twilio',
        callerPhone: String(msg.from ?? ''),
        externalId: msg.callSid ? String(msg.callSid) : null,
        now: new Date(),
        model: PRODUCT.model
      });
      ctx.callId = started.callId;
    } catch (error) {
      console.error('relay_setup_failed', safeErrorCode(error), error?.message ?? '');
    }
  }

  let ready = Promise.resolve();
  server.addEventListener('message', (event) => {
    let msg;
    try {
      const raw = typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data);
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'setup') {
      ready = ready
        .then(() => handleSetup(msg))
        .catch((error) => console.error('relay_setup_failed', safeErrorCode(error)));
      return;
    }
    if (msg.type === 'error') {
      console.warn('relay_error', String(msg.description ?? '').slice(0, 200));
      return;
    }
    if (msg.type === 'interrupt') {
      ctx.generation += 1;
      ctx.interruptedDuringTurn = true;
      clearAllTimers();
      if (ctx.abort) ctx.abort.abort();
      return;
    }
    if (msg.type === 'dtmf') {
      const map = { 1: 'Yes.', 2: 'No.', 0: 'I need a person.' };
      const text = map[String(msg.digit ?? '')];
      if (!text) return;
      const interrupted = ctx.interruptedDuringTurn;
      ctx.interruptedDuringTurn = false;
      ready = ready.then(() => enqueuePrompt(text, interrupted));
      return;
    }
    if (msg.type === 'prompt') {
      if (msg.last !== true) return;
      const text = String(msg.voicePrompt ?? '').trim();
      if (!text) return;
      const interrupted = ctx.interruptedDuringTurn;
      ctx.interruptedDuringTurn = false;
      clearAllTimers();
      ready = ready.then(() => enqueuePrompt(text, interrupted));
    }
  });

  const cleanup = (finalize) => {
    ctx.closed = true;
    ctx.generation += 1;
    clearAllTimers();
    if (ctx.abort) ctx.abort.abort();
    const callId = ctx.callId;
    if (finalize && callId) {
      (async () => {
        try {
          const row = await getCallRow(env.DB, callId);
          if (row && row.status === 'in_progress')
            await finalizeCall({ db: env.DB, callId, session: row.state ?? {}, now: new Date() });
        } catch (error) {
          console.error('relay_close_finalize_failed', safeErrorCode(error));
        }
      })();
    }
  };
  server.addEventListener('close', () => cleanup(true));
  server.addEventListener('error', (event) => {
    console.warn('relay_socket_error', String(event?.message ?? 'error').slice(0, 160));
    cleanup(true);
  });

  return new Response(null, { status: 101, webSocket: client });
}

async function handleRelay(request, env) {
  const upgrade = (request.headers.get('upgrade') ?? '').toLowerCase();
  if (upgrade !== 'websocket') return textResponse('This endpoint expects a WebSocket upgrade.', 426);
  if (!env.TWILIO_AUTH_TOKEN) return textResponse('Twilio is not connected in this demo.', 503);
  const valid = await verifyRelayHandshake({ request, env });
  if (!valid) return textResponse('Invalid Twilio signature.', 403);
  return relayUpgrade(env, request);
}

async function handleAsset(request, env) {
  if (!env.ASSETS?.fetch) return new Response('Not found', { status: 404, headers: SECURITY_HEADERS });
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) headers.set(key, value);
  if ((headers.get('content-type') ?? '').includes('text/html')) headers.set('Content-Security-Policy', CSP);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    // Twilio endpoints do their own signature checks and use XML responses.
    if (path === '/twilio/voice') {
      if (method !== 'POST') return textResponse('Method not allowed.', 405);
      try {
        return await handleVoiceWebhook(request, env);
      } catch (error) {
        console.error('twilio_voice_failed', safeErrorCode(error));
        return xmlResponse(buildMessageTwiML('Keyholder is unavailable right now. Please try again shortly.'), 500);
      }
    }
    if (path === '/twilio/relay') {
      try {
        return await handleRelay(request, env);
      } catch (error) {
        console.error('twilio_relay_failed', safeErrorCode(error), error?.message ?? '');
        return textResponse('Could not open the relay socket.', 500);
      }
    }
    if (path === '/twilio/handoff') {
      if (method !== 'POST') return textResponse('Method not allowed.', 405);
      try {
        return await handleHandoffCallback(request, env);
      } catch (error) {
        console.error('twilio_handoff_failed', safeErrorCode(error));
        return xmlResponse(buildMessageTwiML('Goodbye.'), 200);
      }
    }

    if (!path.startsWith('/api/')) return handleAsset(request, env);

    try {
      if (method === 'OPTIONS') return new Response(null, { status: 204, headers: SECURITY_HEADERS });
      checkSameOrigin(request);

      if (path === '/api/health' && method === 'GET') {
        return jsonResponse({
          ok: true,
          name: PRODUCT.name,
          time: new Date().toISOString(),
          modelConfigured: Boolean(env.ADAPTION_API_KEY),
          twilioConfigured: twilioPhoneStatus(env),
          relayReady: Boolean(env.TWILIO_AUTH_TOKEN),
          onCallConfigured: Boolean(env.ONCALL_PHONE),
          version: '1.0.0'
        });
      }

      if (path === '/api/desk' && method === 'GET') {
        await ensureStore(env);
        const desk = await getDesk(env.DB);
        return jsonResponse({ ...desk, meta: metaFor(env, request) });
      }

      const callMatch = path.match(/^\/api\/calls\/([a-z0-9][a-z0-9-]{1,80})$/i);
      if (callMatch && method === 'GET') {
        await ensureStore(env);
        const detail = await getCall(env.DB, callMatch[1]);
        if (!detail) throw httpError(404, 'call_not_found', 'That call does not exist.');
        return jsonResponse(detail);
      }

      if (path === '/api/triage/test' && method === 'POST') return await handleTriageTest(request);
      if (path === '/api/voice/start' && method === 'POST') return await handleStart(request, env);
      if (path === '/api/voice/turn' && method === 'POST') return await handleTurn(request, env);
      if (path === '/api/voice/end' && method === 'POST') return await handleEnd(request, env);

      throw httpError(404, 'not_found', 'That API route does not exist.');
    } catch (error) {
      if (error?.status && error?.code) {
        return jsonResponse({ error: error.code, message: error.message, ...(error.extra ?? {}) }, error.status);
      }
      console.error('api_error', path, safeErrorCode(error), error?.message ?? String(error));
      return jsonResponse({ error: 'server_error', message: 'Something went wrong on the server.' }, 500);
    }
  }
};
