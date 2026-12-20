export interface ProductInfo {
  name: string;
  tagline: string;
  manager: string;
  managerShort?: string;
  notice: string;
  model: string;
}

export interface Limits {
  browser_calls_per_day: number;
  model_turns_per_day: number;
  max_caller_turns: number;
  max_tool_rounds: number;
  max_reply_words: number;
  model_timeout_ms: number;
  max_callers_on_phone: number;
}

export interface TwilioMeta {
  configured: boolean;
  relayReady: boolean;
  phone: string | null;
  phoneFormatted: string | null;
  onCallConfigured: boolean;
  twimlPreview: string | null;
}

export interface DemoCallerMeta {
  id: string;
  name: string;
  phone: string;
  phoneFormatted: string;
  hint: string;
  line: string;
  unitId: string | null;
  unitLabel: string | null;
}

export interface Meta {
  product: ProductInfo;
  onCall: { name: string; role: string };
  notice: string;
  model: string;
  limits: Limits;
  twilio: TwilioMeta;
  callers: DemoCallerMeta[];
  suggested: string[];
  trades: Record<string, string>;
  toolLabels: Record<string, string>;
}

export interface Outcome {
  kind: string;
  code: string | null;
  summary: string;
}

export interface CallRecord {
  id: string;
  session_id: string | null;
  external_id?: string | null;
  source: string;
  caller_phone: string | null;
  caller_name: string | null;
  tenant_id: string | null;
  unit_id: string | null;
  unit_label: string | null;
  started_at: string;
  ended_at: string | null;
  status: string;
  outcome: Outcome | null;
  summary: string | null;
  emergency_type: string | null;
  handoff: boolean;
  escalated: boolean;
  model: string | null;
  model_calls: number;
  cost_usd: number;
  latency_ms: number;
  turn_count: number;
  created_at: string;
}

export interface WorkOrder {
  id: number;
  code: string;
  call_id: string | null;
  unit_id: string;
  unit_label: string | null;
  category: string;
  urgency: string;
  summary: string;
  access_notes: string | null;
  status: string;
  contractor: string | null;
  technician: string | null;
  slot_start: string | null;
  slot_end: string | null;
  slot_label: string | null;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface DeskMessage {
  id: number;
  code: string;
  call_id: string | null;
  unit_id: string | null;
  unit_label: string | null;
  topic: string;
  body: string;
  status: string;
  created_at: string;
}

export interface Escalation {
  id: number;
  call_id: string | null;
  unit_id: string | null;
  unit_label: string | null;
  emergency_type: string | null;
  reason: string;
  script: string | null;
  on_call: string | null;
  status: string;
  created_at: string;
}

export interface DeskStats {
  totalCalls: number;
  totalWorkOrders: number;
  scheduledWorkOrders: number;
  escalatedWorkOrders: number;
  emergencyCalls: number;
  handoffCalls: number;
  messageCount: number;
  callsToday: number;
  browserCallsToday: number;
}

export interface DeskData {
  calls: CallRecord[];
  workOrders: WorkOrder[];
  messages: DeskMessage[];
  escalations: Escalation[];
  stats: DeskStats;
  serverTime: string;
  meta: Meta;
}

export interface Turn {
  id: number;
  call_id: string;
  seq: number;
  role: 'agent' | 'caller' | 'tool' | 'system' | string;
  text: string | null;
  tool: string | null;
  tool_args: Record<string, unknown> | null;
  tool_result: Record<string, unknown> | null;
  model: string | null;
  latency_ms: number | null;
  interrupted: boolean;
  created_at: string;
}

export interface CallDetail {
  call: CallRecord;
  turns: Turn[];
  workOrders: WorkOrder[];
  messages: DeskMessage[];
  escalations: Escalation[];
}

export interface ToolEvent {
  name: string;
  label: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  ok: boolean;
  pending?: boolean;
}

export interface EmergencyState {
  type: string;
  title: string;
  stage: string;
  script: string;
}

export interface TurnResult {
  reply: string;
  events: ToolEvent[];
  ended: boolean;
  handoff: boolean;
  emergency: EmergencyState | null;
  blocked?: boolean;
  fallback?: boolean;
  outcome?: Outcome | null;
  status?: string;
  call: CallDetail;
}

export interface StartResult {
  sessionId: string;
  callId: string;
  greeting: string;
  caller: {
    name: string | null;
    firstName: string | null;
    unitId: string | null;
    unitLabel: string | null;
  };
  call: CallDetail;
}

export interface TriageResult {
  emergency: string | null;
  label: string | null;
  title: string | null;
  script: string | null;
  category: string | null;
  urgency: string | null;
  matched: unknown;
  modelCalled: boolean;
  summary: string;
  scriptSpoken: string | null;
}

export type ThemeId = 'dusk' | 'harbor' | 'ember';
export type ViewId = 'desk' | 'call' | 'guardrails';
