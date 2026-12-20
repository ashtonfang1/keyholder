import type { CallDetail, DeskData, StartResult, TriageResult, TurnResult } from './types';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) }
    });
  } catch {
    throw new ApiError('Could not reach the desk server. Check your connection and try again.', 0, 'network');
  }
  const raw = await response.text();
  let data: unknown = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const body = (data ?? {}) as { message?: string; error?: string };
    throw new ApiError(
      body.message ?? `Request failed with status ${response.status}.`,
      response.status,
      body.error ?? 'http_error'
    );
  }
  return data as T;
}

export function fetchDesk(): Promise<DeskData> {
  return request<DeskData>('/api/desk');
}

export function fetchCall(callId: string): Promise<CallDetail> {
  return request<CallDetail>(`/api/calls/${encodeURIComponent(callId)}`);
}

export function startVoiceCall(body: { callerId: string; sessionId: string }): Promise<StartResult> {
  return request<StartResult>('/api/voice/start', { method: 'POST', body: JSON.stringify(body) });
}

export function sendVoiceTurn(body: { sessionId: string; text: string; interrupted?: boolean }): Promise<TurnResult> {
  return request<TurnResult>('/api/voice/turn', { method: 'POST', body: JSON.stringify(body) });
}

export function endVoiceCall(body: { sessionId: string }): Promise<{ ended: boolean; call: CallDetail }> {
  return request<{ ended: boolean; call: CallDetail }>('/api/voice/end', {
    method: 'POST',
    body: JSON.stringify(body)
  });
}

export function testTriage(text: string): Promise<TriageResult> {
  return request<TriageResult>('/api/triage/test', { method: 'POST', body: JSON.stringify({ text }) });
}
