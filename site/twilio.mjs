// Twilio Conversation Relay helpers: TwiML, webhook and WebSocket signature checks, handoff TwiML,
// and speech-sized text chunks. Uses Web Crypto so it runs on Workers and Node.

import { GREETING } from './kb.mjs';
import { speakable } from './triage.mjs';

export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function publicBaseUrl(env, request) {
  if (env.PUBLIC_BASE_URL) return String(env.PUBLIC_BASE_URL).replace(/\/+$/, '');
  const url = new URL(request.url);
  const forwardedProto = request.headers.get('x-forwarded-proto');
  const proto = forwardedProto ? forwardedProto.split(',')[0].trim() : url.protocol.replace(':', '');
  const forwardedHost = request.headers.get('x-forwarded-host');
  const host = forwardedHost ? forwardedHost.split(',')[0].trim() : request.headers.get('host') || url.host;
  return `${proto}://${host}`;
}

export function buildVoiceTwiML({ baseUrl }) {
  const relayUrl = `${String(baseUrl).replace(/^http/i, 'ws')}/twilio/relay`;
  const actionUrl = `${String(baseUrl).replace(/\/+$/, '')}/twilio/handoff`;
  const hints = [
    'Alder Street',
    'Juniper Row',
    'Marlow Court',
    'work order',
    'carbon monoxide',
    'water heater',
    'breaker',
    'lockout',
    'no heat',
    'leaking',
    'thermostat',
    'Keyholder'
  ].join(', ');
  const attrs = [
    `url="${escapeXml(relayUrl)}"`,
    `welcomeGreeting="${escapeXml(GREETING)}"`,
    'welcomeGreetingInterruptible="speech"',
    'language="en-US"',
    'turnDetection="true"',
    'eotThreshold="0.7"',
    'turnMinSilence="350"',
    'speechTimeout="auto"',
    'interruptible="speech"',
    'interruptSensitivity="medium"',
    'reportInputDuringAgentSpeech="any"',
    'ignoreBackchannel="true"',
    'echoPromptFiltering="true"',
    'dtmfDetection="true"',
    'applicationReconnect="true"',
    `hints="${escapeXml(hints)}"`
  ].join(' ');
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect action="${escapeXml(actionUrl)}" method="POST"><ConversationRelay ${attrs} /></Connect></Response>`;
}

export function buildHandoffTwiML({ env, handoff }) {
  const reasonCode = handoff?.reasonCode ?? '';
  const transfer = reasonCode === 'human-handoff' || reasonCode === 'live-agent-handoff';
  if (transfer && env.ONCALL_PHONE) {
    const callerId = env.TWILIO_PHONE_NUMBER ? ` callerId="${escapeXml(env.TWILIO_PHONE_NUMBER)}"` : '';
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Dial${callerId} timeout="25" answerOnBridge="true"><Number>${escapeXml(env.ONCALL_PHONE)}</Number></Dial><Say voice="alice">The on-call manager did not pick up. Please call back and we will try again.</Say><Hangup /></Response>`;
  }
  if (transfer) {
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice">The on-call manager has your details and will call you back. Goodbye.</Say><Hangup /></Response>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Hangup /></Response>`;
}

export function buildMessageTwiML(message) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice">${escapeXml(message)}</Say><Hangup /></Response>`;
}

export function formToObject(formData) {
  const params = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === 'string') params[key] = value;
  }
  return params;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function timingSafeEqual(a, b) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export async function computeTwilioSignature({ authToken, url, params = {} }) {
  const data =
    url +
    Object.keys(params)
      .sort()
      .map((key) => `${key}${params[key]}`)
      .join('');
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(authToken), { name: 'HMAC', hash: 'SHA-1' }, false, [
    'sign'
  ]);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return bytesToBase64(signature);
}

export async function verifyTwilioSignature({ authToken, signature, url, params = {} }) {
  if (!authToken || !signature) return false;
  const expected = await computeTwilioSignature({ authToken, url, params });
  return timingSafeEqual(expected, signature);
}

// HTTP webhooks: Twilio signs the full URL including its query string plus sorted form params.
export async function verifyHttpWebhook({ request, env, params }) {
  const authToken = env.TWILIO_AUTH_TOKEN;
  const signature = request.headers.get('x-twilio-signature');
  if (!authToken || !signature) return false;
  const base = publicBaseUrl(env, request);
  const url = new URL(request.url);
  const candidates = new Set([`${base}${url.pathname}${url.search}`, `${request.url}`]);
  if (!url.search) candidates.add(`${base}${url.pathname}`);
  for (const candidate of candidates) {
    if (await verifyTwilioSignature({ authToken, signature, url: candidate, params })) return true;
  }
  return false;
}

// WebSocket handshake: Twilio signs the wss:// URL from TwiML with query params passed separately (not appended).
export async function verifyRelayHandshake({ request, env }) {
  const authToken = env.TWILIO_AUTH_TOKEN;
  const signature = request.headers.get('x-twilio-signature');
  if (!authToken || !signature) return false;
  const url = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host');
  const hosts = new Set(
    [forwardedHost ? forwardedHost.split(',')[0].trim() : '', request.headers.get('host') || '', url.host].filter(
      Boolean
    )
  );
  const params = {};
  for (const [key, value] of url.searchParams.entries()) params[key] = value;
  for (const host of hosts) {
    const candidate = `wss://${host}${url.pathname}`;
    if (await verifyTwilioSignature({ authToken, signature, url: candidate, params })) return true;
  }
  return false;
}

export function splitForSpeech(text, maxLen = 220) {
  const clean = speakable(
    String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
  );
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+["']?|[^.!?]+$/g) ?? [clean];
  const chunks = [];
  let current = '';
  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (current && `${current} ${piece}`.length > maxLen) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? `${current} ${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function parseHandoffData(value) {
  if (value && typeof value === 'object') return value;
  const raw = String(value ?? '').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function twilioPhoneStatus(env) {
  return Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_PHONE_NUMBER);
}
