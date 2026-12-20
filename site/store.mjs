// D1 persistence for Keyholder. The same module runs on Cloudflare D1 and on a small Node SQLite
// adapter in tests and eval, so the Worker path and the test path share every query.

import { buildSeed, slotLabel, unitInfo, unitLabel } from './kb.mjs';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, value INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS calls (
    id TEXT PRIMARY KEY,
    session_id TEXT,
    external_id TEXT,
    source TEXT NOT NULL,
    caller_phone TEXT,
    caller_name TEXT,
    tenant_id TEXT,
    unit_id TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    status TEXT NOT NULL,
    outcome TEXT,
    summary TEXT,
    emergency_type TEXT,
    handoff INTEGER NOT NULL DEFAULT 0,
    escalated INTEGER NOT NULL DEFAULT 0,
    model TEXT,
    model_calls INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    turn_count INTEGER NOT NULL DEFAULT 0,
    state_json TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_calls_session ON calls(session_id)`,
  `CREATE TABLE IF NOT EXISTS turns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    call_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    role TEXT NOT NULL,
    text TEXT,
    tool TEXT,
    tool_args TEXT,
    tool_result TEXT,
    model TEXT,
    latency_ms INTEGER,
    tokens_in INTEGER,
    tokens_out INTEGER,
    interrupted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_turns_call ON turns(call_id, seq)`,
  `CREATE TABLE IF NOT EXISTS work_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    call_id TEXT,
    unit_id TEXT NOT NULL,
    category TEXT NOT NULL,
    urgency TEXT NOT NULL,
    summary TEXT NOT NULL,
    access_notes TEXT,
    status TEXT NOT NULL,
    contractor TEXT,
    technician TEXT,
    slot_start TEXT,
    slot_end TEXT,
    slot_label TEXT,
    source TEXT NOT NULL DEFAULT 'browser',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_work_orders_call ON work_orders(call_id)`,
  `CREATE INDEX IF NOT EXISTS idx_work_orders_unit ON work_orders(unit_id, status)`,
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    call_id TEXT,
    unit_id TEXT,
    topic TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_messages_call ON messages(call_id)`,
  `CREATE TABLE IF NOT EXISTS escalations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    call_id TEXT,
    unit_id TEXT,
    emergency_type TEXT,
    reason TEXT NOT NULL,
    script TEXT,
    on_call TEXT,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_escalations_call ON escalations(call_id)`
];

function parseJson(value, fallback = null) {
  if (typeof value !== 'string' || !value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function hydrateCall(row) {
  if (!row) return null;
  return {
    ...row,
    outcome: parseJson(row.outcome, null),
    state: parseJson(row.state_json, {}) ?? {},
    handoff: Boolean(row.handoff),
    escalated: Boolean(row.escalated),
    unit_label: row.unit_id ? unitLabel(row.unit_id) : null
  };
}

function hydrateTurn(row) {
  if (!row) return null;
  return {
    ...row,
    tool_args: parseJson(row.tool_args, null),
    tool_result: parseJson(row.tool_result, null),
    interrupted: Boolean(row.interrupted)
  };
}

function hydrateWorkOrder(row) {
  if (!row) return null;
  return { ...row, unit_label: unitLabel(row.unit_id) };
}

export async function ensureStore(env) {
  const db = env.DB;
  if (!db) throw new Error('D1 binding DB is missing.');
  for (const statement of SCHEMA) {
    await db.prepare(statement).run();
  }
  const seeded = await getSetting(db, 'seeded_v1', null);
  if (!seeded) await seedDemo(db);
}

async function seedDemo(db) {
  const now = new Date();
  const seed = buildSeed(now);
  for (const call of seed.calls) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO calls (id, session_id, source, caller_phone, caller_name, tenant_id, unit_id, started_at, ended_at, status, outcome, summary, emergency_type, handoff, escalated, model, model_calls, cost_usd, latency_ms, turn_count, state_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        call.id,
        call.sessionId,
        call.source,
        call.callerPhone,
        call.callerName,
        call.tenantId,
        call.unitId,
        call.startedAt,
        call.endedAt,
        call.status,
        JSON.stringify(call.outcome ?? null),
        call.summary,
        call.emergencyType,
        call.handoff ? 1 : 0,
        call.escalated ? 1 : 0,
        call.model,
        call.modelCalls,
        call.costUsd,
        call.latencyMs,
        call.turnCount,
        JSON.stringify({ seeded: true }),
        call.startedAt
      )
      .run();
    let seq = 0;
    for (const turn of call.turns) {
      seq += 1;
      await db
        .prepare(
          `INSERT INTO turns (call_id, seq, role, text, tool, tool_args, tool_result, model, latency_ms, tokens_in, tokens_out, interrupted, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          call.id,
          seq,
          turn.role,
          turn.text ?? null,
          turn.tool ?? null,
          turn.toolArgs ? JSON.stringify(turn.toolArgs) : null,
          turn.toolResult ? JSON.stringify(turn.toolResult) : null,
          turn.model ?? null,
          turn.latencyMs ?? null,
          turn.tokensIn ?? null,
          turn.tokensOut ?? null,
          0,
          turn.createdAt ?? call.startedAt
        )
        .run();
    }
  }
  for (const workOrder of seed.workOrders) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO work_orders (code, call_id, unit_id, category, urgency, summary, access_notes, status, contractor, technician, slot_start, slot_end, slot_label, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        workOrder.code,
        workOrder.callId,
        workOrder.unitId,
        workOrder.category,
        workOrder.urgency,
        workOrder.summary,
        workOrder.accessNotes,
        workOrder.status,
        workOrder.contractor,
        workOrder.technician,
        workOrder.slotStart,
        workOrder.slotEnd,
        workOrder.slotLabel,
        workOrder.source,
        workOrder.createdAt,
        workOrder.createdAt
      )
      .run();
  }
  for (const message of seed.messages) {
    await db
      .prepare(
        `INSERT OR IGNORE INTO messages (code, call_id, unit_id, topic, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        message.code,
        message.callId,
        message.unitId,
        message.topic,
        message.body,
        message.status,
        message.createdAt
      )
      .run();
  }
  for (const escalation of seed.escalations) {
    await db
      .prepare(
        `INSERT INTO escalations (call_id, unit_id, emergency_type, reason, script, on_call, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        escalation.callId,
        escalation.unitId,
        escalation.emergencyType,
        escalation.reason,
        escalation.script,
        escalation.onCall,
        escalation.status,
        escalation.createdAt
      )
      .run();
  }
  await setSetting(db, 'seeded_v1', '1');
  await setSetting(db, 'seeded_at', now.toISOString());
  await db
    .prepare(
      `INSERT INTO counters (key, value) VALUES ('wo_seq', (SELECT COALESCE(MAX(CAST(SUBSTR(code, 4) AS INTEGER)), 2040) FROM work_orders)) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run();
  await db
    .prepare(
      `INSERT INTO counters (key, value) VALUES ('msg_seq', (SELECT COALESCE(MAX(CAST(SUBSTR(code, 5) AS INTEGER)), 300) FROM messages)) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run();
}

export async function getSetting(db, key, fallback = null) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return row ? row.value : fallback;
}

export async function setSetting(db, key, value) {
  await db
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, String(value))
    .run();
}

export async function getCounter(db, key) {
  const row = await db.prepare('SELECT value FROM counters WHERE key = ?').bind(key).first();
  return row ? Number(row.value) : 0;
}

export async function incrementCounter(db, key, amount = 1) {
  const row = await db
    .prepare(
      'INSERT INTO counters (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = value + ? RETURNING value'
    )
    .bind(key, amount, amount)
    .all();
  const first = row.results?.[0] ?? row[0] ?? null;
  return first ? Number(first.value) : amount;
}

// Returns the next number after `lastUsed`. Creates the counter if missing.
export async function nextCounter(db, key, lastUsed) {
  const inserted = Number(lastUsed) + 1;
  const row = await db
    .prepare(
      'INSERT INTO counters (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value'
    )
    .bind(key, inserted)
    .all();
  const first = row.results?.[0] ?? row[0] ?? null;
  return first ? Number(first.value) : inserted;
}

export async function createCall(db, call) {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO calls (id, session_id, external_id, source, caller_phone, caller_name, tenant_id, unit_id, started_at, status, model, state_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_progress', ?, ?, ?)`
    )
    .bind(
      call.id,
      call.sessionId,
      call.externalId ?? null,
      call.source,
      call.callerPhone ?? null,
      call.callerName ?? null,
      call.tenantId ?? null,
      call.unitId ?? null,
      call.startedAt ?? now,
      call.model ?? null,
      JSON.stringify(call.state ?? {}),
      now
    )
    .run();
  return getCallRow(db, call.id);
}

const CALL_PATCH_COLUMNS = {
  status: 'status',
  endedAt: 'ended_at',
  unitId: 'unit_id',
  tenantId: 'tenant_id',
  callerName: 'caller_name',
  summary: 'summary',
  outcome: 'outcome',
  emergencyType: 'emergency_type',
  handoff: 'handoff',
  escalated: 'escalated',
  model: 'model',
  modelCalls: 'model_calls',
  costUsd: 'cost_usd',
  latencyMs: 'latency_ms',
  turnCount: 'turn_count',
  state: 'state_json',
  externalId: 'external_id'
};

export async function updateCall(db, callId, patch) {
  const sets = [];
  const values = [];
  for (const [key, value] of Object.entries(patch)) {
    const column = CALL_PATCH_COLUMNS[key];
    if (!column) continue;
    sets.push(`${column} = ?`);
    if (key === 'state') values.push(JSON.stringify(value ?? {}));
    else if (key === 'outcome') values.push(value == null ? null : JSON.stringify(value));
    else if (key === 'handoff' || key === 'escalated') values.push(value ? 1 : 0);
    else values.push(value ?? null);
  }
  if (sets.length === 0) return;
  values.push(callId);
  await db
    .prepare(`UPDATE calls SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();
}

export async function getCallRow(db, callId) {
  const row = await db.prepare('SELECT * FROM calls WHERE id = ?').bind(callId).first();
  return hydrateCall(row);
}

export async function getCallBySession(db, sessionId) {
  const row = await db
    .prepare('SELECT * FROM calls WHERE session_id = ? ORDER BY created_at DESC LIMIT 1')
    .bind(sessionId)
    .first();
  return hydrateCall(row);
}

export async function addTurn(db, turn) {
  const row = await db
    .prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM turns WHERE call_id = ?')
    .bind(turn.callId)
    .first();
  const seq = Number(row?.seq ?? 0) + 1;
  await db
    .prepare(
      `INSERT INTO turns (call_id, seq, role, text, tool, tool_args, tool_result, model, latency_ms, tokens_in, tokens_out, interrupted, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      turn.callId,
      seq,
      turn.role,
      turn.text ?? null,
      turn.tool ?? null,
      turn.toolArgs ? JSON.stringify(turn.toolArgs) : null,
      turn.toolResult ? JSON.stringify(turn.toolResult) : null,
      turn.model ?? null,
      turn.latencyMs ?? null,
      turn.tokensIn ?? null,
      turn.tokensOut ?? null,
      turn.interrupted ? 1 : 0,
      turn.createdAt ?? new Date().toISOString()
    )
    .run();
  return seq;
}

export async function listTurns(db, callId, limit = 80) {
  const result = await db
    .prepare('SELECT * FROM turns WHERE call_id = ? ORDER BY seq ASC LIMIT ?')
    .bind(callId, limit)
    .all();
  return (result.results ?? []).map(hydrateTurn);
}

export async function insertWorkOrder(db, workOrder) {
  const result = await db
    .prepare(
      `INSERT INTO work_orders (code, call_id, unit_id, category, urgency, summary, access_notes, status, contractor, technician, slot_start, slot_end, slot_label, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      workOrder.code,
      workOrder.callId ?? null,
      workOrder.unitId,
      workOrder.category,
      workOrder.urgency,
      workOrder.summary,
      workOrder.accessNotes ?? null,
      workOrder.status,
      workOrder.contractor ?? null,
      workOrder.technician ?? null,
      workOrder.slotStart ?? null,
      workOrder.slotEnd ?? null,
      workOrder.slotLabel ?? null,
      workOrder.source ?? 'browser',
      workOrder.createdAt,
      workOrder.createdAt
    )
    .run();
  return result?.meta?.last_row_id ?? result?.lastInsertRowid ?? null;
}

export async function insertMessage(db, message) {
  await db
    .prepare(
      'INSERT INTO messages (code, call_id, unit_id, topic, body, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(
      message.code,
      message.callId ?? null,
      message.unitId ?? null,
      message.topic,
      message.body,
      message.status,
      message.createdAt
    )
    .run();
}

export async function insertEscalation(db, escalation) {
  const result = await db
    .prepare(
      'INSERT INTO escalations (call_id, unit_id, emergency_type, reason, script, on_call, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(
      escalation.callId ?? null,
      escalation.unitId ?? null,
      escalation.emergencyType ?? null,
      escalation.reason,
      escalation.script ?? null,
      escalation.onCall ?? null,
      escalation.status ?? 'paged',
      escalation.createdAt
    )
    .run();
  return result?.meta?.last_row_id ?? result?.lastInsertRowid ?? null;
}

export async function updateEscalation(db, id, patch) {
  const allowed = { unitId: 'unit_id', status: 'status', reason: 'reason', emergencyType: 'emergency_type' };
  const sets = [];
  const values = [];
  for (const [key, value] of Object.entries(patch)) {
    const column = allowed[key];
    if (!column) continue;
    sets.push(`${column} = ?`);
    values.push(value ?? null);
  }
  if (sets.length === 0) return;
  values.push(id);
  await db
    .prepare(`UPDATE escalations SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();
}

export async function updateWorkOrder(db, workOrderId, patch) {
  const allowed = {
    status: 'status',
    summary: 'summary',
    accessNotes: 'access_notes',
    contractor: 'contractor',
    technician: 'technician'
  };
  const sets = [];
  const values = [];
  for (const [key, value] of Object.entries(patch)) {
    const column = allowed[key];
    if (!column) continue;
    sets.push(`${column} = ?`);
    values.push(value ?? null);
  }
  if (sets.length === 0) return;
  sets.push('updated_at = ?');
  values.push(new Date().toISOString(), workOrderId);
  await db
    .prepare(`UPDATE work_orders SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();
}

export async function findOpenWorkOrders(db, unitId, category) {
  const result = await db
    .prepare(
      "SELECT * FROM work_orders WHERE unit_id = ? AND category = ? AND status IN ('scheduled', 'in_progress', 'escalated') ORDER BY created_at DESC LIMIT 3"
    )
    .bind(unitId, category)
    .all();
  return (result.results ?? []).map(hydrateWorkOrder);
}

export async function slotTaken(db, contractor, slotStart) {
  const row = await db
    .prepare(
      "SELECT code FROM work_orders WHERE contractor = ? AND slot_start = ? AND status IN ('scheduled', 'in_progress') LIMIT 1"
    )
    .bind(contractor, slotStart)
    .first();
  return row ? row.code : null;
}

export async function findWorkOrderByCode(db, code) {
  const row = await db.prepare('SELECT * FROM work_orders WHERE code = ?').bind(code).first();
  return hydrateWorkOrder(row);
}

export async function getDesk(db) {
  const [callsResult, workOrdersResult, messagesResult, escalationsResult] = await Promise.all([
    db.prepare('SELECT * FROM calls ORDER BY started_at DESC LIMIT 40').all(),
    db.prepare('SELECT * FROM work_orders ORDER BY created_at DESC, id DESC LIMIT 40').all(),
    db.prepare('SELECT * FROM messages ORDER BY created_at DESC, id DESC LIMIT 20').all(),
    db.prepare('SELECT * FROM escalations ORDER BY created_at DESC, id DESC LIMIT 20').all()
  ]);
  const calls = (callsResult.results ?? []).map((row) => {
    const hydrated = hydrateCall(row);
    const { state_json, state, external_id, ...rest } = hydrated;
    return rest;
  });
  const workOrders = (workOrdersResult.results ?? []).map(hydrateWorkOrder);
  const messages = (messagesResult.results ?? []).map((row) => ({
    ...row,
    unit_label: row.unit_id ? unitLabel(row.unit_id) : null
  }));
  const escalations = (escalationsResult.results ?? []).map((row) => ({
    ...row,
    unit_label: row.unit_id ? unitLabel(row.unit_id) : null
  }));

  const today = new Date().toISOString().slice(0, 10);
  const countRow = async (sql, ...params) => {
    const row = await db
      .prepare(sql)
      .bind(...params)
      .first();
    return Number(row?.count ?? 0);
  };
  const [
    totalCalls,
    totalWorkOrders,
    scheduledWorkOrders,
    escalatedWorkOrders,
    emergencyCalls,
    handoffCalls,
    messageCount,
    callsToday,
    browserCallsToday
  ] = await Promise.all([
    countRow('SELECT COUNT(*) AS count FROM calls'),
    countRow('SELECT COUNT(*) AS count FROM work_orders'),
    countRow("SELECT COUNT(*) AS count FROM work_orders WHERE status = 'scheduled'"),
    countRow("SELECT COUNT(*) AS count FROM work_orders WHERE status = 'escalated'"),
    countRow('SELECT COUNT(*) AS count FROM calls WHERE escalated = 1'),
    countRow('SELECT COUNT(*) AS count FROM calls WHERE handoff = 1'),
    countRow('SELECT COUNT(*) AS count FROM messages'),
    countRow('SELECT COUNT(*) AS count FROM calls WHERE started_at >= ?', `${today}T00:00:00.000Z`),
    countRow(
      "SELECT COUNT(*) AS count FROM calls WHERE source = 'browser' AND started_at >= ?",
      `${today}T00:00:00.000Z`
    )
  ]);

  return {
    calls,
    workOrders,
    messages,
    escalations,
    stats: {
      totalCalls,
      totalWorkOrders,
      scheduledWorkOrders,
      escalatedWorkOrders,
      emergencyCalls,
      handoffCalls,
      messageCount,
      callsToday,
      browserCallsToday
    },
    serverTime: new Date().toISOString()
  };
}

export async function getCall(db, callId) {
  const call = await getCallRow(db, callId);
  if (!call) return null;
  const [turns, workOrders, messages, escalations] = await Promise.all([
    listTurns(db, callId),
    db.prepare('SELECT * FROM work_orders WHERE call_id = ? ORDER BY id ASC').bind(callId).all(),
    db.prepare('SELECT * FROM messages WHERE call_id = ? ORDER BY id ASC').bind(callId).all(),
    db.prepare('SELECT * FROM escalations WHERE call_id = ? ORDER BY id ASC').bind(callId).all()
  ]);
  return {
    call: { ...call, state: undefined, state_json: undefined },
    turns,
    workOrders: (workOrders.results ?? []).map(hydrateWorkOrder),
    messages: (messages.results ?? []).map((row) => ({
      ...row,
      unit_label: row.unit_id ? unitLabel(row.unit_id) : null
    })),
    escalations: (escalations.results ?? []).map((row) => ({
      ...row,
      unit_label: row.unit_id ? unitLabel(row.unit_id) : null
    }))
  };
}

export async function findLatestEscalation(db, callId) {
  const row = await db
    .prepare('SELECT * FROM escalations WHERE call_id = ? ORDER BY id DESC LIMIT 1')
    .bind(callId)
    .first();
  return row ?? null;
}

export { slotLabel, unitInfo };
