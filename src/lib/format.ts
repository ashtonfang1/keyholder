export function toSpeakable(text: string): string {
  return String(text ?? '')
    .replace(
      /\b(work order|message)\s+(?:WO|MSG)[-\s]?(\d+)\b/gi,
      (_, lead: string, digits: string) => `${lead} ${digits.split('').join(' ')}`
    )
    .replace(/\bWO[-\s]?(\d+)\b/gi, (_, digits: string) => `work order ${digits.split('').join(' ')}`)
    .replace(/\bMSG[-\s]?(\d+)\b/gi, (_, digits: string) => `message ${digits.split('').join(' ')}`)
    .replace(/\b911\b/g, 'nine one one')
    .replace(/\b(\d)([A-D])\b/g, '$1 $2')
    .replace(/\ba\.m\./gi, 'A M')
    .replace(/\bp\.m\./gi, 'P M')
    .replace(/&/g, ' and ')
    .replace(/[*_#`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const timeFormatter = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const dayFormatter = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export function formatTime(iso: string | null): string {
  if (!iso) return 'Not set';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Not set';
  return timeFormatter.format(date);
}

export function formatDayShort(iso: string | null): string {
  if (!iso) return 'Not set';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Not set';
  return dayFormatter.format(date);
}

export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return 'just now';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'just now';
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export function formatCost(value: number | null | undefined): string {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return '$0.0000';
  return `$${amount.toFixed(4)}`;
}

export function formatLatency(ms: number | null | undefined): string {
  const value = Number(ms ?? 0);
  if (!Number.isFinite(value) || value <= 0) return '0 ms';
  if (value >= 1000) return `${(value / 1000).toFixed(2)} s`;
  return `${Math.round(value)} ms`;
}

export function initials(name: string | null | undefined): string {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function humanizeStatus(value: string | null | undefined): string {
  const raw = String(value ?? '')
    .replace(/_/g, ' ')
    .trim();
  if (!raw) return 'Unknown';
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function sourceLabel(source: string | null | undefined): string {
  if (source === 'browser') return 'Browser call';
  if (source === 'twilio') return 'Twilio call';
  if (source === 'seed') return 'Sample call';
  return humanizeStatus(source);
}

export function outcomeTone(status: string | null | undefined): 'ok' | 'warn' | 'danger' | 'info' | 'muted' {
  if (status === 'escalated') return 'danger';
  if (status === 'handoff') return 'warn';
  if (status === 'completed') return 'ok';
  if (status === 'in_progress') return 'info';
  return 'muted';
}

export function summarizeToolResult(result: Record<string, unknown> | null | undefined): string {
  if (!result) return 'no result';
  if (result.ok === false) {
    const error = String(result.error ?? 'failed');
    if (error === 'duplicate_open') {
      const existing = result.existing as { code?: string } | undefined;
      return `already open${existing?.code ? `: ${existing.code}` : ''}`;
    }
    if (error === 'slot_taken') return 'slot just taken';
    if (error === 'no_slot_offered') return 'no window offered yet';
    return error.replace(/_/g, ' ');
  }
  if (typeof result.code === 'string') return result.code;
  if (Array.isArray(result.slots)) return `${result.slots.length} window${result.slots.length === 1 ? '' : 's'}`;
  if (typeof result.on_call === 'string') return `paged ${String(result.on_call).split(' ')[0]}`;
  if (typeof result.unit === 'string') return `unit ${result.unit}`;
  if (typeof result.emergency === 'string') return result.emergency;
  if (result.ok === true) return 'ok';
  return 'done';
}

export function clampText(text: string, max: number): string {
  const clean = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}
