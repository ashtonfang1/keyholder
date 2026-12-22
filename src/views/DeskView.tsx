import { useEffect, useMemo, useRef, useState } from 'react';
import { SwitchboardArt } from '../components/Art';
import { CallDrawer } from '../components/CallDrawer';
import { Icon } from '../components/Icons';
import {
  formatCost,
  formatDayShort,
  formatTime,
  humanizeStatus,
  outcomeTone,
  sourceLabel,
  timeAgo
} from '../lib/format';
import type { DeskData, Escalation, Meta } from '../types';

const EMERGENCY_TITLES: Record<string, string> = {
  gas: 'Gas or carbon monoxide',
  fire: 'Fire or smoke',
  electrical: 'Electrical danger',
  sewage: 'Sewage backup',
  flood: 'Uncontrolled water'
};

function escalationTitle(escalation: Escalation): string {
  if (escalation.emergency_type)
    return EMERGENCY_TITLES[escalation.emergency_type] ?? humanizeStatus(escalation.emergency_type);
  return 'Asked for a person';
}

export function DeskView({ desk, meta, onRefresh }: { desk: DeskData; meta: Meta; onRefresh: () => Promise<void> }) {
  const { stats } = desk;
  const [openCallId, setOpenCallId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const keys = useMemo(
    () => [
      ...desk.workOrders.map((order) => `wo:${order.code}`),
      ...desk.escalations.map((escalation) => `esc:${escalation.id}`),
      ...desk.messages.map((message) => `msg:${message.code}`)
    ],
    [desk.workOrders, desk.escalations, desk.messages]
  );
  const seenRef = useRef<Set<string> | null>(null);
  const [flash, setFlash] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (seenRef.current === null) {
      seenRef.current = new Set(keys);
      return;
    }
    const fresh = keys.filter((key) => !seenRef.current?.has(key));
    seenRef.current = new Set(keys);
    if (fresh.length === 0) return;
    setFlash(new Set(fresh));
    const timer = window.setTimeout(() => setFlash(new Set()), 7000);
    return () => window.clearTimeout(timer);
  }, [keys]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="view view--desk">
      <section className="hero">
        <div className="hero-copy">
          <h1 className="hero-title">
            Tenant calls become <span className="ink-accent">booked visits.</span>
          </h1>
          <div className="hero-ctas">
            <a className="btn btn--primary btn--lg" href="#/call">
              <Icon name="phone" size={18} />
              Try a call
              <Icon name="arrowRight" size={17} />
            </a>
            <a className="btn btn--ghost btn--lg" href="#/guardrails">
              <Icon name="shield" size={17} />
              Guardrails
            </a>
          </div>
          <ul className="hero-facts" aria-label="Demo facts">
            <li>
              <Icon name="spark" size={15} />
              Live model <span className="mono">qwen4-35b-a3b</span>
            </li>
            <li>
              <Icon name="headset" size={15} />
              Browser call
            </li>
            <li>
              <Icon name="lock" size={15} />
              Demo data
            </li>
          </ul>
          {!meta.twilio.configured ? (
            <p className="hero-note">
              <Icon name="alert" size={15} />
              <a href="#/guardrails">No phone number yet</a>
            </p>
          ) : null}
        </div>
        <div className="hero-art">
          <SwitchboardArt />
        </div>
      </section>

      <section className="stats" aria-label="Desk totals">
        <div className="stat">
          <span className="stat-icon">
            <Icon name="phone" size={18} />
          </span>
          <div>
            <p className="stat-value">{stats.totalCalls}</p>
            <p className="stat-label">Calls</p>
          </div>
        </div>
        <div className="stat">
          <span className="stat-icon stat-icon--ok">
            <Icon name="wrench" size={18} />
          </span>
          <div>
            <p className="stat-value">{stats.totalWorkOrders}</p>
            <p className="stat-label">Work orders</p>
          </div>
        </div>
        <div className="stat">
          <span className="stat-icon stat-icon--danger">
            <Icon name="alert" size={18} />
          </span>
          <div>
            <p className="stat-value">{stats.escalatedWorkOrders + stats.handoffCalls}</p>
            <p className="stat-label">Pages &amp; transfers</p>
          </div>
        </div>
        <div className="stat">
          <span className="stat-icon stat-icon--violet">
            <Icon name="message" size={18} />
          </span>
          <div>
            <p className="stat-value">{stats.messageCount}</p>
            <p className="stat-label">Messages</p>
          </div>
        </div>
      </section>

      <section className="board-section" aria-labelledby="board-title">
        <div className="section-head">
          <div>
            <h2 id="board-title" className="section-title">
              Dispatch board
            </h2>
          </div>
          <div className="section-tools">
            <span className="updated-note">
              <Icon name="clock" size={14} />
              {timeAgo(desk.serverTime)}
            </span>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
            >
              <Icon name="refresh" size={15} className={refreshing ? 'spin' : undefined} />
              {refreshing ? 'Refreshing' : 'Refresh'}
            </button>
          </div>
        </div>

        <div className="lanes">
          <article className="lane lane--orders">
            <header className="lane-head">
              <span className="lane-icon lane-icon--accent">
                <Icon name="wrench" size={17} />
              </span>
              <h3>Work orders</h3>
              <span className="count-pill">{desk.workOrders.length}</span>
            </header>
            <div className="lane-body">
              {desk.workOrders.length === 0 ? <p className="lane-empty">No work orders</p> : null}
              {desk.workOrders.map((order) => {
                const isNew = flash.has(`wo:${order.code}`);
                return (
                  <div key={order.code} className={`ticket ticket--${order.urgency}${isNew ? ' ticket--new' : ''}`}>
                    <div className="ticket-top">
                      <span className="mono ticket-code">{order.code}</span>
                      <span className={`badge badge--urgent-${order.urgency}`}>
                        {order.urgency === 'emergency' ? 'Emergency' : humanizeStatus(order.urgency)}
                      </span>
                      <span
                        className={`badge badge--${order.status === 'escalated' ? 'danger' : order.status === 'scheduled' ? 'ok' : 'info'}`}
                      >
                        {humanizeStatus(order.status)}
                      </span>
                    </div>
                    <p className="ticket-unit" title={order.summary}>
                      {order.unit_label ?? order.unit_id} · {meta.trades[order.category] ?? order.category}
                    </p>
                    <div className="ticket-foot">
                      <span className="ticket-contractor">
                        <Icon name="key" size={13} />
                        {order.contractor ?? 'On-call manager'}
                      </span>
                      <span className="ticket-when">{order.slot_label ?? 'No window · paged on-call'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </article>

          <article className="lane lane--escalations">
            <header className="lane-head">
              <span className="lane-icon lane-icon--danger">
                <Icon name="alert" size={17} />
              </span>
              <h3>On-call &amp; transfers</h3>
              <span className="count-pill">{desk.escalations.length}</span>
            </header>
            <div className="lane-body">
              {desk.escalations.length === 0 ? <p className="lane-empty">Nothing pending</p> : null}
              {desk.escalations.map((escalation) => {
                const isNew = flash.has(`esc:${escalation.id}`);
                const isEmergency = Boolean(escalation.emergency_type);
                return (
                  <div key={escalation.id} className={`ticket ticket--escalation${isNew ? ' ticket--new' : ''}`}>
                    <div className="ticket-top">
                      <span className={`badge ${isEmergency ? 'badge--danger' : 'badge--warn'}`}>
                        {isEmergency ? 'Emergency' : 'Handoff'}
                      </span>
                      <span className="badge badge--info">{humanizeStatus(escalation.status)}</span>
                      <span className="ticket-time">{timeAgo(escalation.created_at)}</span>
                    </div>
                    <p className="ticket-unit" title={escalation.reason}>
                      {escalationTitle(escalation)} · {escalation.unit_label ?? 'Unit not given'}
                    </p>
                    <div className="ticket-foot">
                      <span className="ticket-contractor">
                        <Icon name="headset" size={13} />
                        {escalation.on_call ?? meta.onCall.name}
                      </span>
                      <span className="ticket-when">{isEmergency ? '0 model calls' : 'Code handoff'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </article>

          <article className="lane lane--messages">
            <header className="lane-head">
              <span className="lane-icon lane-icon--violet">
                <Icon name="message" size={17} />
              </span>
              <h3>Office messages</h3>
              <span className="count-pill">{desk.messages.length}</span>
            </header>
            <div className="lane-body">
              {desk.messages.length === 0 ? <p className="lane-empty">No messages</p> : null}
              {desk.messages.map((message) => {
                const isNew = flash.has(`msg:${message.code}`);
                return (
                  <div key={message.code} className={`ticket ticket--message${isNew ? ' ticket--new' : ''}`}>
                    <div className="ticket-top">
                      <span className="mono ticket-code ticket-code--violet">{message.code}</span>
                      <span className="badge badge--info">For the office</span>
                      <span className="ticket-time">{timeAgo(message.created_at)}</span>
                    </div>
                    <p className="ticket-unit" title={message.body}>
                      {message.topic} · {message.unit_label ?? 'Unit not given'}
                    </p>
                  </div>
                );
              })}
            </div>
          </article>
        </div>
      </section>

      <section className="calls-section" aria-labelledby="calls-title">
        <div className="section-head">
          <div>
            <h2 id="calls-title" className="section-title">
              Recent calls
            </h2>
          </div>
          <a className="btn btn--ghost btn--sm" href="#/call">
            <Icon name="phone" size={15} />
            Start a call
          </a>
        </div>

        <div className="calls-table card">
          <div className="calls-row calls-row--head" aria-hidden="true">
            <span>When</span>
            <span>Caller</span>
            <span>Outcome</span>
            <span>Source</span>
            <span className="num">Model calls</span>
            <span className="num">Cost</span>
            <span />
          </div>
          {desk.calls.map((call) => (
            <div key={call.id} className="calls-row">
              <div className="calls-when">
                <span className="calls-time">{formatTime(call.started_at)}</span>
                <span className="calls-day">{formatDayShort(call.started_at)}</span>
              </div>
              <div className="calls-caller">
                <span className="calls-name">{call.caller_name ?? 'Unknown caller'}</span>
                <span className="calls-unit">{call.unit_label ?? 'Unknown unit'}</span>
              </div>
              <div className="calls-outcome">
                <span className={`badge badge--${outcomeTone(call.status)}`}>{humanizeStatus(call.status)}</span>
                <span className="calls-summary">{call.summary ?? 'In progress'}</span>
              </div>
              <div className="calls-source">
                <span className={`source-chip source-chip--${call.source}`}>{sourceLabel(call.source)}</span>
              </div>
              <div className="calls-num num">{call.model_calls}</div>
              <div className="calls-cost num">{formatCost(call.cost_usd)}</div>
              <div className="calls-action">
                <button type="button" className="btn btn--ghost btn--xs" onClick={() => setOpenCallId(call.id)}>
                  View
                  <Icon name="chevron" size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {openCallId ? <CallDrawer callId={openCallId} meta={meta} onClose={() => setOpenCallId(null)} /> : null}
    </div>
  );
}
