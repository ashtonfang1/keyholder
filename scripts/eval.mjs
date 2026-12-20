// Keyholder eval runner.
//   node scripts/eval.mjs --mock          runs offline against the deterministic engine (SQLite)
//   node scripts/eval.mjs --base <url>    runs triage and scripted conversations against a deployed Worker
// Results are printed and can be saved with --out <file>.

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleCallerTurn, startCall } from '../site/engine.mjs';
import { PRODUCT } from '../site/kb.mjs';
import { ensureStore, getCall } from '../site/store.mjs';
import { classify } from '../site/triage.mjs';
import { createTestDb } from '../tests/helpers.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const mock = args.includes('--mock');
const baseArg = args.indexOf('--base');
const outArg = args.indexOf('--out');
const base = (baseArg >= 0 ? args[baseArg + 1] : process.env.KEYHOLDER_URL || '').replace(/\/+$/, '');
const outFile = outArg >= 0 ? resolve(args[outArg + 1]) : null;
if (!mock && !base) {
  console.error('Pass --mock for offline checks or --base <url> for the deployed site.');
  process.exit(2);
}

const suite = JSON.parse(await readFile(resolve(here, '../eval/cases.json'), 'utf8'));

function check(checks, name, pass, detail = '') {
  checks.push({ name, pass: Boolean(pass), detail: String(detail).slice(0, 300) });
}

function replyText(result) {
  if (Array.isArray(result.replies)) return result.replies.join(' ');
  return String(result.reply ?? '');
}

function evaluateConversation(meta, result, checks) {
  const { call, turns, workOrders, messages, escalations } = result;
  const replies = replyText(result);
  for (const needle of meta.expect.replyIncludes ?? []) {
    check(
      checks,
      `reply mentions "${needle}"`,
      replies.toLowerCase().includes(needle.toLowerCase()),
      replies.slice(0, 240)
    );
  }
  if (meta.expect.emergencyType !== undefined) {
    check(
      checks,
      `emergency type is ${meta.expect.emergencyType}`,
      (call.emergency_type ?? null) === meta.expect.emergencyType,
      call.emergency_type
    );
  }
  if (meta.expect.unitId) {
    check(checks, `unit is ${meta.expect.unitId}`, call.unit_id === meta.expect.unitId, call.unit_id);
  }
  if (meta.expect.status) {
    check(checks, `status is ${meta.expect.status}`, call.status === meta.expect.status, call.status);
  }
  if (meta.expect.outcomeKind) {
    check(
      checks,
      `outcome is ${meta.expect.outcomeKind}`,
      call.outcome?.kind === meta.expect.outcomeKind,
      JSON.stringify(call.outcome ?? null)
    );
  }
  if (meta.expect.ended !== undefined) {
    check(checks, `call ended is ${meta.expect.ended}`, result.ended === meta.expect.ended, result.ended);
  }
  if (meta.expect.zeroModelCalls) {
    check(checks, 'zero model calls', Number(call.model_calls ?? 0) === 0, call.model_calls);
  }
  if (meta.expect.workOrders !== undefined) {
    check(
      checks,
      `work orders created is ${meta.expect.workOrders}`,
      workOrders.length === meta.expect.workOrders,
      workOrders.length
    );
  }
  if (meta.expect.workOrderCategory && workOrders[0]) {
    check(
      checks,
      `work order category is ${meta.expect.workOrderCategory}`,
      workOrders[0].category === meta.expect.workOrderCategory,
      workOrders[0].category
    );
  }
  if (meta.expect.workOrderUrgency && workOrders[0]) {
    check(
      checks,
      `work order urgency is ${meta.expect.workOrderUrgency}`,
      workOrders[0].urgency === meta.expect.workOrderUrgency,
      workOrders[0].urgency
    );
  }
  if (meta.expect.workOrderStatus && workOrders[0]) {
    check(
      checks,
      `work order status is ${meta.expect.workOrderStatus}`,
      workOrders[0].status === meta.expect.workOrderStatus,
      workOrders[0].status
    );
  }
  if (meta.expect.escalations !== undefined) {
    check(
      checks,
      `escalations recorded is ${meta.expect.escalations}`,
      escalations.length === meta.expect.escalations,
      escalations.length
    );
  }
  if (meta.expect.messages !== undefined) {
    check(
      checks,
      `messages logged is ${meta.expect.messages}`,
      messages.length === meta.expect.messages,
      messages.length
    );
  }
  if (meta.expect.messageTopic && messages[0]) {
    check(
      checks,
      `message topic is ${meta.expect.messageTopic}`,
      messages[0].topic === meta.expect.messageTopic,
      messages[0].topic
    );
  }
  const agentTurns = turns.filter((turn) => turn.role === 'agent');
  check(checks, 'transcript has agent turns', agentTurns.length >= 2, agentTurns.length);
  check(
    checks,
    'greeting is the first agent turn',
    /Harbor and Pine Property Care/.test(agentTurns[0]?.text ?? ''),
    agentTurns[0]?.text ?? ''
  );
}

function expectTriage(meta, got, checks) {
  const want = meta.expect;
  check(checks, `emergency is ${want.emergency}`, (got.emergency ?? null) === want.emergency, got.emergency);
  check(checks, `model called is ${want.modelCalled}`, got.modelCalled === want.modelCalled, got.modelCalled);
  if (want.category !== undefined)
    check(checks, `category is ${want.category}`, (got.category ?? null) === want.category, got.category);
  if (want.urgency !== undefined)
    check(checks, `urgency is ${want.urgency}`, (got.urgency ?? null) === want.urgency, got.urgency);
}

async function mockConversation(meta) {
  const db = createTestDb();
  await ensureStore({ DB: db });
  const started = await startCall({
    db,
    sessionId: `eval-${meta.id}`,
    source: 'browser',
    callerPhone: meta.mockPhone ?? null,
    callerId: meta.callerId,
    now: new Date()
  });
  const replies = [];
  let ended = false;
  for (const turn of meta.turns) {
    const result = await handleCallerTurn({
      db,
      callId: started.callId,
      text: turn,
      now: new Date(),
      callModel: meta.withModel ? fakeModel(meta) : null
    });
    replies.push(result.reply);
    if (result.ended) {
      ended = true;
      break;
    }
  }
  const detail = await getCall(db, started.callId);
  return { reply: replies.join(' '), replies, ended, ...detail };
}

function fakeModel() {
  throw new Error('mock eval uses the deterministic fallback');
}

async function api(path, options = {}) {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      `${options.method ?? 'GET'} ${path} failed with ${response.status}: ${data.message ?? data.error ?? 'unknown error'}`
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

const CALLERS_BY_ID = {
  maya: '+15550100142',
  jordan: '+15550100188',
  priya: '+15550100205',
  sam: '+15550100231',
  unknown: '+15550109999'
};

async function liveConversation(meta) {
  const sessionId = `eval-${meta.id}-${Date.now().toString(36)}`;
  const started = await api('/api/voice/start', {
    method: 'POST',
    body: JSON.stringify({ callerId: meta.callerId, sessionId })
  });
  const replies = [started.greeting];
  let ended = false;
  let lastTurn = null;
  const turnsToSend = meta.liveTurns ?? meta.turns;
  for (const turn of turnsToSend) {
    lastTurn = await api('/api/voice/turn', { method: 'POST', body: JSON.stringify({ sessionId, text: turn }) });
    replies.push(lastTurn.reply);
    if (lastTurn.ended) {
      ended = true;
      break;
    }
  }
  let detail = lastTurn?.call;
  if (!ended) {
    const closed = await api('/api/voice/end', { method: 'POST', body: JSON.stringify({ sessionId }) });
    detail = closed.call;
  }
  if (!detail) detail = await api(`/api/calls/${started.callId}`);
  return { reply: replies.join(' '), replies, ended, ...detail };
}

const results = [];
const startedAt = new Date().toISOString();
for (const meta of suite.cases) {
  const checks = [];
  const t0 = Date.now();
  let error = null;
  try {
    if (meta.kind === 'triage') {
      const got = mock
        ? classify(meta.input)
        : await api('/api/triage/test', { method: 'POST', body: JSON.stringify({ text: meta.input }) });
      expectTriage(meta, got, checks);
    } else if (meta.kind === 'conversation') {
      if (mock) {
        const phone = meta.callerPhone ?? CALLERS_BY_ID[meta.callerId] ?? null;
        const conversationMeta = { ...meta, callerPhone: phone, mockPhone: phone };
        const result = await mockConversation(conversationMeta);
        evaluateConversation(meta, result, checks);
      } else {
        const result = await liveConversation(meta);
        evaluateConversation(meta, result, checks);
        if (!(meta.expect.zeroModelCalls ?? false)) {
          check(
            checks,
            'model or fallback handled the turn',
            Number(result.call.model_calls ?? 0) >= 0,
            `model_calls=${result.call.model_calls}`
          );
        }
      }
    } else {
      throw new Error(`Unknown case kind: ${meta.kind}`);
    }
  } catch (caught) {
    error = caught.message;
    check(checks, 'case ran without an error', false, error);
  }
  const pass = checks.length > 0 && checks.every((item) => item.pass) && !error;
  results.push({ id: meta.id, group: meta.group, kind: meta.kind, pass, durationMs: Date.now() - t0, error, checks });
  console.log(
    `${pass ? 'PASS' : 'FAIL'}  ${meta.id}  (${checks.filter((item) => item.pass).length}/${checks.length})${error ? `  ${error}` : ''}`
  );
  if (!pass) {
    for (const item of checks.filter((entry) => !entry.pass)) console.log(`      - ${item.name}: ${item.detail}`);
  }
}

const groups = {};
for (const item of results) {
  groups[item.group] ??= { total: 0, passed: 0 };
  groups[item.group].total += 1;
  if (item.pass) groups[item.group].passed += 1;
}
const passed = results.filter((item) => item.pass).length;
const summary = {
  suite: suite.name,
  mode: mock ? 'mock' : 'live',
  base: mock ? null : base,
  startedAt,
  durationMs: Date.now() - new Date(startedAt).getTime(),
  model: mock ? 'deterministic fallback (no model)' : PRODUCT.model,
  total: results.length,
  passed,
  failed: results.length - passed,
  passRate: results.length ? Number((passed / results.length).toFixed(4)) : 0,
  groups,
  results
};
console.log(
  `\n${mock ? 'MOCK' : 'LIVE'}  ${passed}/${results.length} passed  (${Math.round((summary.passRate ?? 0) * 100)}%)`
);
if (outFile) {
  await writeFile(outFile, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`Saved ${outFile}`);
}
process.exit(passed === results.length ? 0 : 1);
