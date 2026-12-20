// Tool schemas and deterministic tool execution for Keyholder. Every work order code, slot, and
// appointment window in an agent reply must come from these functions.

import {
  addDays,
  CATEGORY_KEYS,
  isoAt,
  isWeekend,
  ONCALL,
  PROPERTIES,
  slotLabel,
  startOfUtcDay,
  TRADES
} from './kb.mjs';
import {
  findOpenWorkOrders,
  insertEscalation,
  insertMessage,
  insertWorkOrder,
  nextCounter,
  slotTaken
} from './store.mjs';
import { extractUnit } from './triage.mjs';

export const TOOL_SCHEMAS = [
  {
    type: 'function',
    name: 'lookup_unit',
    description:
      'Find a unit in the demo portfolio by street and apartment label. Use this when the caller is not already matched by phone. Call it once, then continue.',
    parameters: {
      type: 'object',
      properties: {
        street: { type: 'string', description: 'Street name or number, for example "14 Alder" or "Juniper".' },
        unit: { type: 'string', description: 'Apartment or unit label, for example "2B" or "C".' }
      },
      required: ['street', 'unit'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'find_slots',
    description:
      'Find the next available visit windows for a trade. Returns slot_id values, contractor, technician, and spoken slot_label values. Call before offering a time or creating a work order.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: CATEGORY_KEYS, description: 'The trade that fits the problem.' },
        urgency: {
          type: 'string',
          enum: ['urgent', 'routine'],
          description: 'Urgent for no heat, no water, no power, lockouts, or active leaks. Routine otherwise.'
        }
      },
      required: ['category', 'urgency'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'create_work_order',
    description:
      'Book a work order for the caller unit and the agreed slot. Only call after the caller agreed to a slot from find_slots and told you how the technician should get in. Never invent the slot_id.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: CATEGORY_KEYS },
        urgency: { type: 'string', enum: ['urgent', 'routine'] },
        summary: { type: 'string', description: 'One or two sentences describing the problem in the caller words.' },
        access_notes: {
          type: 'string',
          description: 'How the technician should get in, for example "Caller is home" or "Call first".'
        },
        slot_id: { type: 'string', description: 'The exact slot_id returned by find_slots that the caller agreed to.' }
      },
      required: ['category', 'urgency', 'summary', 'access_notes', 'slot_id'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'take_message',
    description:
      'Record an office message for rent, lease, deposit, parking, noise, or other non-repair questions. Do not use it for repairs.',
    parameters: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'Short topic, for example "Lease renewal".' },
        body: { type: 'string', description: 'One or two sentences the office needs to follow up on.' }
      },
      required: ['topic', 'body'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'handoff_to_human',
    description:
      'Transfer the caller to the on-call supervisor when the caller asks for a person or the desk cannot help.',
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'Short reason for the transfer.' }
      },
      required: ['reason'],
      additionalProperties: false
    }
  },
  {
    type: 'function',
    name: 'end_call',
    description: 'End the call after you have said a short goodbye and the caller is finished.',
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'Short reason, for example "Caller finished".' }
      },
      required: [],
      additionalProperties: false
    }
  }
];

export const TOOL_NAMES = TOOL_SCHEMAS.map((tool) => tool.name);

// Pure candidate windows. Booked slots are filtered out by findSlots().
export function candidateSlots(category, urgency, now = new Date()) {
  const trade = TRADES[category];
  if (!trade) return { error: 'unknown_category' };
  const requested = urgency === 'urgent' ? 'urgent' : 'routine';
  const effectiveUrgency = requested === 'urgent' && trade.urgent ? 'urgent' : 'routine';
  const baseDay = startOfUtcDay(now);
  const windows = [];
  if (effectiveUrgency === 'urgent') {
    if (now.getUTCHours() < 19) windows.push({ day: baseDay, startHour: 21, endHour: 23, evening: true });
    for (let offset = 1; offset <= 7; offset++) {
      const day = addDays(baseDay, offset);
      windows.push(
        { day, startHour: 7, endHour: 9 },
        { day, startHour: 11, endHour: 13 },
        { day, startHour: 15, endHour: 17 }
      );
    }
  } else {
    for (let offset = 1; offset <= 12; offset++) {
      const day = addDays(baseDay, offset);
      if (isWeekend(day)) continue;
      windows.push({ day, startHour: 8, endHour: 10 }, { day, startHour: 13, endHour: 15 });
    }
  }
  return {
    trade,
    requestedUrgency: requested,
    effectiveUrgency,
    windows: windows.map(({ day, startHour, endHour }) => {
      const start = isoAt(day, startHour);
      const end = isoAt(day, endHour);
      return {
        slot_id: `${category}|${start}`,
        start,
        end,
        slot_label: slotLabel(start, end),
        contractor: trade.company,
        technician: trade.tech,
        evening: startHour >= 21
      };
    })
  };
}

export async function findSlots(db, category, urgency, now = new Date()) {
  const candidates = candidateSlots(category, urgency, now);
  if (candidates.error) return candidates;
  const available = [];
  for (const slot of candidates.windows) {
    if (await slotTaken(db, slot.contractor, slot.start)) continue;
    available.push({
      slot_id: slot.slot_id,
      start: slot.start,
      end: slot.end,
      slot_label: slot.slot_label,
      contractor: slot.contractor,
      technician: slot.technician
    });
    if (available.length >= 3) break;
  }
  return {
    trade: candidates.trade,
    requestedUrgency: candidates.requestedUrgency,
    effectiveUrgency: candidates.effectiveUrgency,
    urgentCapable: candidates.trade.urgent,
    slots: available
  };
}

function clean(value, max) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function parseArgs(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      return {};
    }
  }
  return {};
}

export async function executeTool({ db, session, callId, name, args, now = new Date() }) {
  const input = parseArgs(args);
  switch (name) {
    case 'lookup_unit': {
      const street = clean(input.street, 80);
      const unit = clean(input.unit, 16);
      const unitId = extractUnit(`${street} apartment ${unit}`);
      if (!unitId) {
        return {
          ok: false,
          error: 'unit_not_found',
          known_buildings: PROPERTIES.map((property) => property.name),
          message: 'No matching unit. Ask the caller to confirm the street and apartment.'
        };
      }
      session.unitId = unitId;
      const found = extractUnitDetails(unitId);
      return {
        ok: true,
        unit_id: unitId,
        property: found.property,
        unit: found.label,
        tenant_first_name: found.tenant ? found.tenant.split(' ')[0] : null,
        note: 'Unit matched. Continue the call.'
      };
    }

    case 'find_slots': {
      const category = clean(input.category, 24).toLowerCase();
      if (!CATEGORY_KEYS.includes(category)) {
        return {
          ok: false,
          error: 'unknown_category',
          categories: CATEGORY_KEYS,
          message: 'Pick a category from the list.'
        };
      }
      const urgency = input.urgency === 'urgent' ? 'urgent' : 'routine';
      const found = await findSlots(db, category, urgency, now);
      session.offeredSlots = found.slots ?? [];
      const note = !found.urgentCapable
        ? `${found.trade.label} does not run after-hours urgent visits. Offer the next business windows instead.`
        : found.effectiveUrgency !== urgency
          ? 'Offering the next available windows.'
          : 'Offer one of these windows and wait for a clear yes.';
      return {
        ok: (found.slots ?? []).length > 0,
        error: (found.slots ?? []).length > 0 ? undefined : 'no_slots',
        category,
        category_label: found.trade.label,
        urgency: found.effectiveUrgency,
        slots: found.slots ?? [],
        note
      };
    }

    case 'create_work_order': {
      const unitId = session.unitId;
      if (!unitId) {
        return {
          ok: false,
          error: 'no_unit',
          message: 'Ask for the street and apartment, then call lookup_unit first.'
        };
      }
      const category = clean(input.category, 24).toLowerCase();
      if (!CATEGORY_KEYS.includes(category)) {
        return {
          ok: false,
          error: 'unknown_category',
          categories: CATEGORY_KEYS,
          message: 'Pick a category from the list.'
        };
      }
      const offered = Array.isArray(session.offeredSlots) ? session.offeredSlots : [];
      if (offered.length === 0) {
        return {
          ok: false,
          error: 'no_slot_offered',
          message: 'Call find_slots and offer a window before creating the work order.'
        };
      }
      const slot = offered.find((item) => item.slot_id === clean(input.slot_id, 80));
      if (!slot) {
        return {
          ok: false,
          error: 'slot_not_offered',
          message: 'That slot_id was not returned by find_slots. Offer one of the returned windows.',
          slots: offered
        };
      }
      const summary = clean(input.summary, 240);
      if (summary.length < 6) {
        return { ok: false, error: 'summary_too_short', message: 'Write a short summary of the problem first.' };
      }
      const accessNotes = clean(input.access_notes, 200) || 'Call ahead';
      const urgency = input.urgency === 'urgent' ? 'urgent' : 'routine';

      const existing = await findOpenWorkOrders(db, unitId, category);
      if (existing.length > 0) {
        const open = existing[0];
        session.duplicate = {
          code: open.code,
          category: open.category,
          status: open.status,
          slot_label: open.slot_label,
          contractor: open.contractor
        };
        return {
          ok: false,
          error: 'duplicate_open',
          existing: {
            code: open.code,
            category: open.category,
            status: open.status,
            slot_label: open.slot_label,
            contractor: open.contractor
          },
          message:
            'This unit already has an open work order for this trade. Tell the caller, and offer take_message for a note instead of creating a second order.'
        };
      }
      const takenBy = await slotTaken(db, slot.contractor, slot.start);
      if (takenBy) {
        session.offeredSlots = offered.filter((item) => item.slot_id !== slot.slot_id);
        return {
          ok: false,
          error: 'slot_taken',
          message: 'That window was just booked. Offer another returned window.',
          slots: session.offeredSlots
        };
      }

      const sequence = await nextCounter(db, 'wo_seq', 2040);
      const code = `WO-${sequence}`;
      const createdAt = now.toISOString();
      await insertWorkOrder(db, {
        code,
        callId,
        unitId,
        category,
        urgency,
        summary,
        accessNotes,
        status: 'scheduled',
        contractor: slot.contractor,
        technician: slot.technician,
        slotStart: slot.start,
        slotEnd: slot.end,
        slotLabel: slot.slot_label,
        source: session.source ?? 'browser',
        createdAt
      });
      session.workOrder = {
        code,
        unitId,
        category,
        urgency,
        summary,
        accessNotes,
        contractor: slot.contractor,
        technician: slot.technician,
        slot_label: slot.slot_label,
        slot_start: slot.start,
        slot_end: slot.end
      };
      return {
        ok: true,
        code,
        category,
        category_label: TRADES[category].label,
        urgency,
        summary,
        access_notes: accessNotes,
        contractor: slot.contractor,
        technician: slot.technician,
        slot_label: slot.slot_label,
        slot_start: slot.start,
        slot_end: slot.end,
        status: 'scheduled',
        note: 'Work order created. Tell the caller the code, contractor, and window from this result, in one short sentence.'
      };
    }

    case 'take_message': {
      const unitId = session.unitId;
      if (!unitId) {
        return { ok: false, error: 'no_unit', message: 'Ask for the street and apartment first.' };
      }
      const topic = clean(input.topic, 80);
      const body = clean(input.body, 320);
      if (topic.length < 2 || body.length < 4) {
        return { ok: false, error: 'message_incomplete', message: 'Add a short topic and a sentence for the office.' };
      }
      const sequence = await nextCounter(db, 'msg_seq', 300);
      const code = `MSG-${sequence}`;
      const createdAt = now.toISOString();
      await insertMessage(db, { code, callId, unitId, topic, body, status: 'queued_for_office', createdAt });
      session.message = { code, unitId, topic, body };
      return {
        ok: true,
        code,
        topic,
        status: 'queued_for_office',
        note: 'Message logged for the office. Say the code and that the office will follow up during business hours. Do not promise a time.'
      };
    }

    case 'handoff_to_human': {
      const reason = clean(input.reason, 160) || 'Caller asked for a person';
      const createdAt = now.toISOString();
      const id = await insertEscalation(db, {
        callId,
        unitId: session.unitId ?? null,
        emergencyType: null,
        reason,
        script: null,
        onCall: ONCALL.name,
        status: 'queued',
        createdAt
      });
      session.handoff = true;
      session.escalationIds = [...(session.escalationIds ?? []), id];
      return {
        ok: true,
        on_call: ONCALL.name,
        status: 'queued',
        note: 'Handoff recorded. The call transfers now. In a live Twilio call the on-call number is dialed; in the browser demo the handoff is shown on screen.'
      };
    }

    case 'end_call': {
      session.endRequested = true;
      return { ok: true, note: 'End the call after this reply.' };
    }

    default:
      return { ok: false, error: 'unknown_tool', message: 'That tool does not exist.' };
  }
}

function extractUnitDetails(unitId) {
  for (const property of PROPERTIES) {
    const unit = property.units.find((item) => item.id === unitId);
    if (unit) {
      return { property: property.name, label: unit.label };
    }
  }
  return { property: '', label: '' };
}
