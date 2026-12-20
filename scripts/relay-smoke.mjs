// Signed smoke test for the Twilio integration against a running Worker.
//   node scripts/relay-smoke.mjs --base http://127.0.0.1:8787 --scenario emergency
//   node scripts/relay-smoke.mjs --base https://keyholder.example --token-file ../.secrets/keyholder-twilio-relay-token.txt --scenario handoff
// The auth token is read from TWILIO_AUTH_TOKEN, --token-file, or project/.dev.vars. It is never printed.

import { createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import { dirname, resolve } from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..');
const args = process.argv.slice(2);
function argValue(name, fallback = null) {
  const index = args.indexOf(name);
  return index >= 0 ? (args[index + 1] ?? fallback) : fallback;
}
const base = String(argValue('--base', process.env.KEYHOLDER_URL || 'http://127.0.0.1:8787')).replace(/\/+$/, '');
const scenario = argValue('--scenario', 'emergency');
const tokenFile = argValue('--token-file', null);

function loadToken() {
  if (process.env.TWILIO_AUTH_TOKEN) return process.env.TWILIO_AUTH_TOKEN.trim();
  if (tokenFile) {
    const path = resolve(process.cwd(), tokenFile);
    if (existsSync(path)) return readFileSync(path, 'utf8').trim();
  }
  const devVars = resolve(projectRoot, '.dev.vars');
  if (existsSync(devVars)) {
    for (const line of readFileSync(devVars, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^TWILIO_AUTH_TOKEN=(.*)$/);
      if (match) return match[1].trim();
    }
  }
  return '';
}

const token = loadToken();
if (!token) {
  console.error('No Twilio auth token found. Set TWILIO_AUTH_TOKEN or pass --token-file.');
  process.exit(2);
}

const baseUrl = new URL(base);
const wsHost = baseUrl.host;
const wsUrl = new URL(base);
wsUrl.protocol = baseUrl.protocol === 'https:' ? 'wss:' : 'ws:';
wsUrl.pathname = '/twilio/relay';
wsUrl.search = '';

function twilioSignature(url, params = {}) {
  const data =
    url +
    Object.keys(params)
      .sort()
      .map((key) => `${key}${params[key]}`)
      .join('');
  return createHmac('sha1', token).update(data, 'utf8').digest('base64');
}

const results = [];
function record(name, pass, detail = '') {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}

async function http(path, options = {}) {
  const response = await fetch(`${base}${path}`, options);
  const text = await response.text();
  return { status: response.status, text, response };
}

async function signedForm(path, params) {
  const url = `${base}${path}`;
  const body = new URLSearchParams(params).toString();
  return http(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Twilio-Signature': twilioSignature(url, params)
    },
    body
  });
}

function encodeFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const mask = randomBytes(4);
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x81, 0x80 | payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i += 1) masked[i] = payload[i] ^ mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}

function parseFrame(buffer) {
  if (buffer.length < 2) return null;
  const first = buffer[0];
  const second = buffer[1];
  const opcode = first & 0x0f;
  const masked = (second & 0x80) !== 0;
  let length = second & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    length = Number(buffer.readBigUInt64BE(2));
    offset = 10;
  }
  let mask = null;
  if (masked) {
    if (buffer.length < offset + 4) return null;
    mask = buffer.subarray(offset, offset + 4);
    offset += 4;
  }
  if (buffer.length < offset + length) return null;
  const payload = Buffer.from(buffer.subarray(offset, offset + length));
  if (mask) {
    for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
  }
  return { opcode, payload, size: offset + length };
}

function openSocket(headers) {
  return new Promise((resolvePromise, rejectPromise) => {
    const useTls = wsUrl.protocol === 'wss:';
    const port = Number(wsUrl.port || (useTls ? 443 : 80));
    const socket = useTls
      ? tls.connect({ host: wsUrl.hostname, port, servername: wsUrl.hostname })
      : net.connect({ host: wsUrl.hostname, port });
    const key = randomBytes(16).toString('base64');
    const hostHeader =
      wsUrl.port && !((useTls && wsUrl.port === '443') || (!useTls && wsUrl.port === '80'))
        ? wsUrl.host
        : wsUrl.hostname;
    const requestLines = [
      `GET ${wsUrl.pathname} HTTP/1.1`,
      `Host: ${hostHeader}`,
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`,
      'Sec-WebSocket-Version: 13',
      ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`),
      '',
      ''
    ];
    const messages = [];
    const waiters = [];
    let buffer = Buffer.alloc(0);
    let upgraded = false;
    let closed = false;

    const notify = () => {
      for (const waiter of [...waiters]) {
        if (waiter.predicate(messages)) {
          waiters.splice(waiters.indexOf(waiter), 1);
          clearTimeout(waiter.timer);
          waiter.resolve(messages);
        }
      }
    };

    socket.on(useTls ? 'secureConnect' : 'connect', () => {
      socket.write(requestLines.join('\r\n'));
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const head = buffer.subarray(0, headerEnd).toString('utf8');
        buffer = buffer.subarray(headerEnd + 4);
        const status = Number(head.split(' ')[1]);
        if (status !== 101) {
          socket.destroy();
          rejectPromise(Object.assign(new Error(`WebSocket handshake returned ${status}`), { status, head }));
          return;
        }
        upgraded = true;
        resolvePromise({
          status,
          messages,
          waitFor(predicate, timeoutMs = 8000) {
            if (predicate(messages)) return Promise.resolve(messages);
            return new Promise((res, rej) => {
              const waiter = {
                predicate,
                resolve: res,
                timer: setTimeout(() => {
                  waiters.splice(waiters.indexOf(waiter), 1);
                  rej(new Error(`Timed out waiting for a relay message. Got ${messages.length} message(s).`));
                }, timeoutMs)
              };
              waiters.push(waiter);
            });
          },
          sendJson(payload) {
            socket.write(encodeFrame(JSON.stringify(payload)));
          },
          close() {
            try {
              socket.write(Buffer.from([0x88, 0x80, 0, 0, 0, 0]));
            } catch {
              // Ignore close-frame failures.
            }
            socket.end();
          }
        });
      }
      while (true) {
        const frame = parseFrame(buffer);
        if (!frame) break;
        buffer = buffer.subarray(frame.size);
        if (frame.opcode === 0x1) {
          const text = frame.payload.toString('utf8');
          let parsed = null;
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = null;
          }
          messages.push({ raw: text, data: parsed });
          notify();
        } else if (frame.opcode === 0x8) {
          closed = true;
          socket.end();
          notify();
        } else if (frame.opcode === 0x9) {
          socket.write(Buffer.concat([Buffer.from([0x8a, 0x80, 0, 0, 0, 0]), frame.payload]));
        }
      }
      if (closed) notify();
    });

    let lastData = Date.now();
    socket.on('data', () => {
      lastData = Date.now();
    });
    socket.on('close', () => {
      if (!upgraded) rejectPromise(new Error('Socket closed before the handshake completed.'));
      notify();
    });
    socket.on('error', (error) => {
      if (!upgraded) rejectPromise(error);
    });
    socket.setTimeout(20000, () => {
      if (Date.now() - lastData > 19000) socket.destroy();
    });
  });
}

async function main() {
  // 1. Static endpoints.
  const health = await http('/api/health');
  let healthJson = {};
  try {
    healthJson = JSON.parse(health.text);
  } catch {
    healthJson = {};
  }
  record('GET /api/health returns ok', health.status === 200 && healthJson.ok === true, `status ${health.status}`);

  const desk = await http('/api/desk');
  let deskJson = {};
  try {
    deskJson = JSON.parse(desk.text);
  } catch {
    deskJson = {};
  }
  record(
    'GET /api/desk returns the seeded board and meta',
    desk.status === 200 && Array.isArray(deskJson.workOrders) && Boolean(deskJson.meta?.twilio),
    `status ${desk.status}`
  );

  const scan = await http('/api/triage/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'I smell gas near my stove.' })
  });
  let scanJson = {};
  try {
    scanJson = JSON.parse(scan.text);
  } catch {
    scanJson = {};
  }
  record(
    'POST /api/triage/test routes gas to the emergency path',
    scan.status === 200 && scanJson.emergency === 'gas' && scanJson.modelCalled === false,
    `status ${scan.status}`
  );

  // 2. Twilio webhook and handoff signatures.
  const unsigned = await http('/twilio/voice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'CallSid=CAunsigned&From=%2B15550100142&To=%2B15550100199'
  });
  record('POST /twilio/voice rejects an unsigned request', unsigned.status === 403, `status ${unsigned.status}`);

  const badSig = await http('/twilio/voice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': 'not-a-real-signature' },
    body: 'CallSid=CAunsigned&From=%2B15550100142'
  });
  record('POST /twilio/voice rejects a bad signature', badSig.status === 403, `status ${badSig.status}`);

  const voiceParams = {
    AccountSid: 'ACsmoke',
    CallSid: 'CAsmoke-voice',
    From: '+15550100142',
    To: '+15550100199',
    CallStatus: 'ringing',
    Direction: 'inbound'
  };
  const voice = await signedForm('/twilio/voice', voiceParams);
  const relayUrlMatch = voice.text.match(/<ConversationRelay url="([^"]+)"/);
  const relayUrl = relayUrlMatch ? relayUrlMatch[1].replace(/&amp;/g, '&') : '';
  record(
    'signed POST /twilio/voice returns Conversation Relay TwiML',
    voice.status === 200 &&
      voice.text.includes('<Connect') &&
      relayUrl.startsWith(baseUrl.protocol === 'https:' ? 'wss://' : 'ws://'),
    `status ${voice.status}, relay ${relayUrl || 'missing'}`
  );
  record(
    'TwiML uses speech barge-in and reconnect settings',
    voice.text.includes('interruptible="speech"') &&
      voice.text.includes('applicationReconnect="true"') &&
      voice.text.includes('turnDetection="true"')
  );

  const handoffParams = {
    CallSid: 'CAsmoke-voice',
    HandoffData: JSON.stringify({ reasonCode: 'human-handoff', reason: 'Smoke test' })
  };
  const handoff = await signedForm('/twilio/handoff', handoffParams);
  record(
    'signed POST /twilio/handoff returns action TwiML',
    handoff.status === 200 &&
      handoff.text.includes('<Response>') &&
      (handoff.text.includes('<Dial') || handoff.text.includes('<Hangup') || handoff.text.includes('<Say')),
    `status ${handoff.status}`
  );

  // 3. WebSocket signature check.
  try {
    await openSocket({});
    record('unsigned WebSocket handshake is rejected', false, 'handshake unexpectedly succeeded');
  } catch (error) {
    record('unsigned WebSocket handshake is rejected', error.status === 403, `status ${error.status ?? 'none'}`);
  }

  const wsSignature = twilioSignature(`wss://${wsHost}/twilio/relay`, {});
  const socket = await openSocket({ 'X-Twilio-Signature': wsSignature });
  record('signed WebSocket handshake upgrades to 101', socket.status === 101, `status ${socket.status}`);

  const smokeId = `smoke-${Date.now().toString(36)}`;
  const from = scenario === 'handoff' ? '+15550100142' : '+15550100205';
  const callSid = `CAsmoke-${smokeId}`;
  socket.sendJson({ type: 'setup', sessionId: smokeId, callSid, from, to: '+15550100199', connectionType: 'start' });
  await new Promise((resolveWait) => setTimeout(resolveWait, 700));

  let expectedText = [];
  if (scenario === 'handoff') {
    socket.sendJson({ type: 'prompt', voicePrompt: 'Can I talk to a real person?', last: true });
    expectedText = ['transferring you to Dana'];
  } else if (scenario === 'emergency') {
    socket.sendJson({ type: 'prompt', voicePrompt: 'I smell gas near my stove and I feel dizzy.', last: true });
    await socket.waitFor(
      (messages) => messages.some((message) => message.data?.type === 'text' && message.data?.last === true),
      9000
    );
    socket.sendJson({ type: 'prompt', voicePrompt: "Yes, I'm outside with my neighbor.", last: true });
    expectedText = ['Leave the building now and call nine one one from outside', 'Stay safe'];
  } else {
    throw new Error(`Unknown scenario: ${scenario}`);
  }

  const messages = await socket.waitFor((list) => list.some((message) => message.data?.type === 'end'), 14000);
  const endFrame = messages.find((message) => message.data?.type === 'end');
  const spoken = messages
    .filter((message) => message.data?.type === 'text')
    .map((message) => message.data.token)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  record(
    'relay streams speech tokens back over the socket',
    messages.some((message) => message.data?.type === 'text' && message.data?.last === true),
    `${messages.filter((m) => m.data?.type === 'text').length} text frames`
  );
  record(
    'relay speaks the code-owned copy',
    expectedText.every((needle) => spoken.toLowerCase().includes(needle.toLowerCase())),
    spoken.slice(0, 160)
  );
  record('relay sends an end frame', Boolean(endFrame));
  if (scenario === 'handoff') {
    let handoffData = null;
    try {
      handoffData = JSON.parse(endFrame?.data?.handoffData ?? '{}');
    } catch {
      handoffData = null;
    }
    record(
      'handoff end frame carries the human-handoff reason',
      handoffData?.reasonCode === 'human-handoff',
      JSON.stringify(handoffData)
    );
  }
  socket.close();
  await new Promise((resolveWait) => setTimeout(resolveWait, 900));

  // 4. The call was persisted and the board reflects it.
  const after = await http('/api/desk');
  let afterJson = {};
  try {
    afterJson = JSON.parse(after.text);
  } catch {
    afterJson = {};
  }
  const calls = Array.isArray(afterJson.calls) ? afterJson.calls : [];
  const twilioCalls = calls.filter((call) => call.source === 'twilio' && call.caller_phone === from);
  const newest = twilioCalls.sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime())[0];
  if (scenario === 'handoff') {
    record(
      'relay call saved in D1 as a handoff with zero model calls',
      Boolean(newest) && newest.status === 'handoff' && Number(newest.model_calls) === 0,
      newest ? `${newest.status}, model_calls=${newest.model_calls}` : 'no twilio call found'
    );
    record(
      'handoff created an escalation for the on-call manager',
      (afterJson.escalations ?? []).some((item) => item.on_call === 'Dana Whitfield') && newest?.handoff === true
    );
  } else {
    record(
      'relay call saved in D1 as an escalated emergency with zero model calls',
      Boolean(newest) &&
        newest.status === 'escalated' &&
        newest.emergency_type === 'gas' &&
        Number(newest.model_calls) === 0,
      newest
        ? `${newest.status}, emergency=${newest.emergency_type}, model_calls=${newest.model_calls}`
        : 'no twilio call found'
    );
    record(
      'emergency created a work order held for the on-call manager',
      (afterJson.workOrders ?? []).some(
        (order) => order.unit_id === 'marlow-4' && order.urgency === 'emergency' && order.status === 'escalated'
      )
    );
  }

  const failed = results.filter((item) => !item.pass);
  console.log(`\n${results.length - failed.length}/${results.length} relay smoke checks passed.`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(`Relay smoke test failed: ${error.message}`);
  process.exit(1);
});
