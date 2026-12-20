import { useEffect, useState } from 'react';
import { fetchCall } from '../api';
import {
  formatCost,
  formatLatency,
  formatTime,
  humanizeStatus,
  outcomeTone,
  sourceLabel,
  timeAgo
} from '../lib/format';
import type { CallDetail, Meta } from '../types';
import { Icon } from './Icons';
import { Transcript } from './Transcript';

export function CallDrawer({ callId, meta, onClose }: { callId: string; meta: Meta; onClose: () => void }) {
  const [detail, setDetail] = useState<CallDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setDetail(null);
    fetchCall(callId)
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((caught: Error) => {
        if (!cancelled) setError(caught.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [callId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const call = detail?.call;

  return (
    <div className="drawer-root" role="presentation">
      <button type="button" className="drawer-scrim" aria-label="Close call transcript" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Call transcript">
        <header className="drawer-head">
          <div>
            <p className="eyebrow">Call transcript</p>
            <h2 className="drawer-title">{call?.caller_name ?? 'Unknown caller'}</h2>
            <p className="drawer-sub">
              {call?.unit_label ?? 'Unit not on file'} · {call ? sourceLabel(call.source) : 'Loading'} ·{' '}
              {call ? timeAgo(call.started_at) : ''}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close transcript">
            <Icon name="x" size={18} />
          </button>
        </header>

        <div className="drawer-body">
          {loading ? (
            <div className="drawer-state">
              <span className="spinner" aria-hidden="true" />
              <p>Loading the transcript…</p>
            </div>
          ) : null}
          {error ? (
            <div className="inline-error" role="alert">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          ) : null}
          {detail && call ? (
            <>
              <section className="drawer-summary">
                <div className="drawer-summary-top">
                  <span className={`badge badge--${outcomeTone(call.status)}`}>{humanizeStatus(call.status)}</span>
                  {call.emergency_type ? (
                    <span className="badge badge--danger">Emergency: {call.emergency_type}</span>
                  ) : null}
                  {call.handoff ? <span className="badge badge--warn">Handoff</span> : null}
                </div>
                <p className="drawer-outcome">{call.summary ?? call.outcome?.summary ?? 'No outcome recorded yet.'}</p>
                <dl className="drawer-metrics">
                  <div>
                    <dt>Started</dt>
                    <dd>{formatTime(call.started_at)}</dd>
                  </div>
                  <div>
                    <dt>Ended</dt>
                    <dd>{call.ended_at ? formatTime(call.ended_at) : 'Still open'}</dd>
                  </div>
                  <div>
                    <dt>Model calls</dt>
                    <dd>{call.model_calls}</dd>
                  </div>
                  <div>
                    <dt>Model cost</dt>
                    <dd>{formatCost(call.cost_usd)}</dd>
                  </div>
                  <div>
                    <dt>Last latency</dt>
                    <dd>{formatLatency(call.latency_ms)}</dd>
                  </div>
                  <div>
                    <dt>Caller phone</dt>
                    <dd>{call.caller_phone ?? 'Not shared'}</dd>
                  </div>
                </dl>
              </section>

              {detail.workOrders.length > 0 || detail.messages.length > 0 || detail.escalations.length > 0 ? (
                <section className="drawer-tickets">
                  {detail.workOrders.map((order) => (
                    <div key={order.id} className="mini-ticket">
                      <span className="mono mono--accent">{order.code}</span>
                      <strong>{meta.trades[order.category] ?? order.category}</strong>
                      <span>{order.contractor}</span>
                      <span className="mini-ticket-meta">
                        {order.slot_label ?? 'Escalated to on-call'} · {humanizeStatus(order.status)}
                      </span>
                    </div>
                  ))}
                  {detail.messages.map((message) => (
                    <div key={message.id} className="mini-ticket">
                      <span className="mono mono--violet">{message.code}</span>
                      <strong>{message.topic}</strong>
                      <span className="mini-ticket-meta">Office message · {humanizeStatus(message.status)}</span>
                    </div>
                  ))}
                  {detail.escalations.map((escalation) => (
                    <div key={escalation.id} className="mini-ticket mini-ticket--alert">
                      <span className="mono mono--danger">{escalation.emergency_type ? 'EMERGENCY' : 'HANDOFF'}</span>
                      <strong>
                        {escalation.emergency_type ? humanizeStatus(escalation.emergency_type) : 'Asked for a person'}
                      </strong>
                      <span className="mini-ticket-meta">
                        {humanizeStatus(escalation.status)} · {escalation.on_call ?? 'On-call manager'}
                      </span>
                    </div>
                  ))}
                </section>
              ) : null}

              <section className="drawer-transcript">
                <h3 className="section-label">Transcript and tool calls</h3>
                <Transcript turns={detail.turns} meta={meta} compact />
              </section>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
