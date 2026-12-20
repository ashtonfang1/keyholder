import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { endVoiceCall, sendVoiceTurn, startVoiceCall } from '../api';
import { Emblem, Icon } from '../components/Icons';
import { Transcript } from '../components/Transcript';
import { Waveform, type WaveMode } from '../components/Waveform';
import { useSpeech } from '../hooks/useSpeech';
import {
  clampText,
  formatCost,
  formatLatency,
  humanizeStatus,
  initials,
  outcomeTone,
  summarizeToolResult
} from '../lib/format';
import type { CallDetail, EmergencyState, Meta, Turn } from '../types';

type Stage = 'idle' | 'connecting' | 'active' | 'ended';

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function outcomeHeadline(kind: string): string {
  if (kind === 'work_order') return 'Work order booked';
  if (kind === 'emergency') return 'On-call manager paged';
  if (kind === 'message') return 'Office message logged';
  if (kind === 'handoff') return 'Transferred to a person';
  if (kind === 'duplicate') return 'Existing work order on file';
  return 'Call ended';
}

function lastAgentTurn(turns: Turn[]): Turn | null {
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    if (turns[i].role === 'agent' && turns[i].text) return turns[i];
  }
  return null;
}

export function CallView({
  meta,
  initialCaller,
  onDeskChanged
}: {
  meta: Meta;
  initialCaller: string | null;
  onDeskChanged: () => Promise<void>;
}) {
  const validInitial =
    initialCaller && meta.callers.some((caller) => caller.id === initialCaller) ? initialCaller : null;
  const [selectedCallerId, setSelectedCallerId] = useState<string>(validInitial ?? meta.callers[0]?.id ?? 'maya');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CallDetail | null>(null);
  const [emergency, setEmergency] = useState<EmergencyState | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [lastCaption, setLastCaption] = useState('');
  const [elapsed, setElapsed] = useState(0);

  const speech = useSpeech();
  const activeSessionRef = useRef<string | null>(null);
  const pendingInterruptRef = useRef(false);
  const sendTurnRef = useRef<(text: string, interrupted?: boolean) => Promise<void>>(async () => undefined);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const lastInitialRef = useRef<string | null>(initialCaller);
  const mountedRef = useRef(true);

  const selectedCaller = meta.callers.find((caller) => caller.id === selectedCallerId) ?? meta.callers[0];
  const call = detail?.call ?? null;
  const inCall = call?.status === 'in_progress';
  const ended = Boolean(call && call.status !== 'in_progress');
  const stage: Stage = connecting ? 'connecting' : !call ? 'idle' : inCall ? 'active' : 'ended';

  const turns = detail?.turns ?? [];
  const toolTurns = useMemo(() => turns.filter((turn) => turn.role === 'tool'), [turns]);
  const guardrailSaves = useMemo(
    () => turns.filter((turn) => turn.role === 'system' && (turn.text ?? '').includes('Reply check blocked')).length,
    [turns]
  );
  const fallbackUses = useMemo(
    () => turns.filter((turn) => turn.role === 'system' && /fallback/i.test(turn.text ?? '')).length,
    [turns]
  );
  const latestAgent = useMemo(() => lastAgentTurn(turns), [turns]);

  function resetToIdle() {
    speech.cancelSpeech();
    speech.stopListening();
    speech.clearVoiceError();
    activeSessionRef.current = null;
    pendingInterruptRef.current = false;
    setSessionId(null);
    setDetail(null);
    setEmergency(null);
    setConnecting(false);
    setBusy(false);
    setError(null);
    setInput('');
    setLastCaption('');
  }

  useEffect(() => {
    return () => {
      mountedRef.current = false;
      const sid = activeSessionRef.current;
      activeSessionRef.current = null;
      if (sid) void endVoiceCall({ sessionId: sid }).catch(() => undefined);
    };
  }, []);

  const activeStartedAt = call && call.status === 'in_progress' ? (call.started_at ?? null) : null;
  useEffect(() => {
    if (!activeStartedAt) {
      setElapsed(0);
      return;
    }
    const startedAt = new Date(activeStartedAt).getTime();
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [activeStartedAt]);

  const turnCount = detail?.turns.length ?? 0;
  useEffect(() => {
    const container = transcriptRef.current;
    if (container && turnCount >= 0) container.scrollTop = container.scrollHeight;
  }, [turnCount]);

  const { cancelSpeech, stopListening, clearVoiceError } = speech;
  useEffect(() => {
    if (lastInitialRef.current === initialCaller) return;
    lastInitialRef.current = initialCaller;
    if (activeSessionRef.current) return;
    if (initialCaller && meta.callers.some((caller) => caller.id === initialCaller)) {
      cancelSpeech();
      stopListening();
      clearVoiceError();
      pendingInterruptRef.current = false;
      setSessionId(null);
      setDetail(null);
      setEmergency(null);
      setConnecting(false);
      setBusy(false);
      setError(null);
      setInput('');
      setLastCaption('');
      setSelectedCallerId(initialCaller);
    }
  }, [initialCaller, meta.callers, cancelSpeech, stopListening, clearVoiceError]);

  async function handleStart() {
    if (busy || connecting) return;
    speech.cancelSpeech();
    speech.stopListening();
    speech.clearVoiceError();
    setError(null);
    setEmergency(null);
    setLastCaption('');
    setInput('');
    setConnecting(true);
    const sid = crypto.randomUUID();
    try {
      const result = await startVoiceCall({ callerId: selectedCaller.id, sessionId: sid });
      if (!mountedRef.current) {
        void endVoiceCall({ sessionId: sid }).catch(() => undefined);
        return;
      }
      activeSessionRef.current = sid;
      setSessionId(sid);
      setDetail(result.call);
      setLastCaption(result.greeting);
      speech.speak(result.greeting);
      void onDeskChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not start the call.');
    } finally {
      if (mountedRef.current) setConnecting(false);
    }
  }

  async function sendTurn(raw: string, interrupted = false) {
    const text = raw.trim();
    const sid = activeSessionRef.current;
    if (!text || !sid || busy) return;
    setBusy(true);
    setError(null);
    setInput('');
    if (interrupted) speech.cancelSpeech();
    try {
      const result = await sendVoiceTurn({ sessionId: sid, text, interrupted });
      if (!mountedRef.current) return;
      setDetail(result.call);
      if (result.emergency) {
        setEmergency(result.emergency);
      } else if (result.call.call.emergency_type) {
        const type = result.call.call.emergency_type;
        setEmergency((previous) => previous ?? { type, title: 'Emergency', stage: 'safe', script: '' });
      }
      const agent = lastAgentTurn(result.call.turns);
      if (agent?.text) setLastCaption(agent.text);
      if (result.ended || result.call.call.status !== 'in_progress') {
        activeSessionRef.current = null;
      }
      if (result.reply) speech.speak(result.reply);
      void onDeskChanged();
    } catch (caught) {
      if (!mountedRef.current) return;
      setError(caught instanceof Error ? caught.message : 'That turn did not go through. Try again.');
      setInput(text);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }
  sendTurnRef.current = sendTurn;

  async function handleEnd() {
    const sid = activeSessionRef.current;
    if (!sid) return;
    speech.cancelSpeech();
    speech.stopListening();
    setBusy(true);
    setError(null);
    try {
      const result = await endVoiceCall({ sessionId: sid });
      if (!mountedRef.current) return;
      activeSessionRef.current = null;
      setDetail(result.call);
      void onDeskChanged();
    } catch (caught) {
      if (mountedRef.current) setError(caught instanceof Error ? caught.message : 'Could not end the call.');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  function handleMic() {
    if (!inCall) return;
    if (speech.listening) {
      speech.stopListening();
      return;
    }
    if (busy) return;
    if (speech.speaking) {
      pendingInterruptRef.current = true;
      speech.cancelSpeech();
    }
    speech.startListening((text) => {
      const interrupted = pendingInterruptRef.current;
      pendingInterruptRef.current = false;
      void sendTurnRef.current(text, interrupted);
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inCall || busy) return;
    void sendTurn(input);
  }

  function handlePickCaller(callerId: string) {
    if (inCall || connecting || busy) return;
    if (detail && ended) resetToIdle();
    setSelectedCallerId(callerId);
  }

  const waveMode: WaveMode =
    stage === 'connecting'
      ? 'connecting'
      : stage === 'idle'
        ? 'idle'
        : stage === 'ended'
          ? 'ended'
          : emergency
            ? 'emergency'
            : speech.listening
              ? 'listening'
              : busy
                ? 'thinking'
                : speech.speaking
                  ? 'speaking'
                  : 'idle';

  const statusLabel =
    stage === 'connecting'
      ? 'Opening the line'
      : stage === 'idle'
        ? 'Ready'
        : stage === 'ended'
          ? 'Call ended'
          : busy
            ? 'Keyholder is thinking'
            : speech.listening
              ? 'Listening'
              : speech.speaking
                ? 'Keyholder is speaking'
                : 'On the line';

  const caption = speech.listening
    ? speech.interim || 'Listening to the caller…'
    : inCall
      ? speech.speaking || lastCaption
        ? lastCaption
        : 'Go ahead. Tap to speak or type below.'
      : '';

  const quickLines = useMemo(() => {
    const lines = [selectedCaller?.line, ...meta.suggested].filter((line): line is string => Boolean(line));
    return Array.from(new Set(lines)).slice(0, 6);
  }, [meta.suggested, selectedCaller?.line]);

  const outcome = call?.outcome ?? null;
  const outcomeKind = outcome?.kind ?? 'none';
  const outcomeNote =
    outcomeKind === 'handoff'
      ? `Browser demo: the handoff is recorded as an on-call escalation for ${meta.onCall.name}. With Twilio connected, the relay ends with a handoff event and Twilio dials the on-call number.`
      : outcomeKind === 'emergency'
        ? `Browser demo: the page is a recorded escalation row and an emergency work order in D1. In a live Twilio call the fixed script plays and the on-call number is dialed after the relay ends.`
        : outcomeKind === 'work_order'
          ? 'Saved in D1. The dispatch board shows it in the work orders lane as soon as the tool returns.'
          : outcomeKind === 'message'
            ? 'Saved in D1 for the office during business hours. No appointment or callback time is promised.'
            : outcomeKind === 'duplicate'
              ? 'No second work order was created. The existing order stays with the same crew, and the office can add a note for the caller.'
              : 'The call ended without a ticket. Nothing was invented.';

  return (
    <div className="view view--call">
      <section className="page-head page-head--compact">
        <p className="eyebrow">Browser call console</p>
        <h1 className="page-title">
          Talk to the desk. <span className="ink-accent">Watch it work.</span>
        </h1>
        <p className="page-lead">
          Pick a synthetic caller and start a call. This console sends each caller turn to the same Worker engine the
          Twilio relay uses. Voice runs through your browser's speech tools, and typing works at any point.
        </p>
      </section>

      <div className="call-grid">
        <div className="call-main">
          <section className="console card" aria-label="Call console">
            <header className="console-head">
              <div className="console-title-wrap">
                <span className={`live-dot${inCall ? ' live-dot--on' : ''}`} aria-hidden="true" />
                <h2>Call console</h2>
                <span className="console-mode mono">browser · text + speech</span>
              </div>
              <div className="console-tools">
                <span className={`timer-chip${inCall ? ' timer-chip--on' : ''}`} title="Call timer">
                  <Icon name="clock" size={14} />
                  <span className="mono">{formatElapsed(elapsed)}</span>
                </span>
                <button
                  type="button"
                  className={`btn btn--ghost btn--xs${speech.muted ? ' is-off' : ''}`}
                  onClick={speech.toggleMuted}
                  aria-pressed={speech.muted}
                  title={speech.muted ? 'Turn spoken replies on' : 'Mute spoken replies'}
                >
                  <Icon name={speech.muted ? 'volumeOff' : 'volume'} size={15} />
                  {speech.muted ? 'Voice off' : 'Voice on'}
                </button>
              </div>
            </header>

            <div className="persona-block">
              <div className="block-head">
                <h3 className="section-label">1. Pick a caller</h3>
                <span className="block-hint">Fictional tenants with synthetic phone numbers</span>
              </div>
              <fieldset className="personas" aria-label="Demo callers">
                {meta.callers.map((caller) => {
                  const active = caller.id === selectedCaller.id;
                  return (
                    <button
                      key={caller.id}
                      type="button"
                      className={`persona${active ? ' is-active' : ''}${caller.id === 'unknown' ? ' persona--unknown' : ''}`}
                      onClick={() => handlePickCaller(caller.id)}
                      disabled={inCall || connecting || busy}
                      aria-pressed={active}
                    >
                      <span className="persona-avatar" aria-hidden="true">
                        {caller.id === 'unknown' ? '?' : initials(caller.name)}
                      </span>
                      <span className="persona-text">
                        <span className="persona-name">{caller.name}</span>
                        <span className="persona-unit">
                          {caller.unitLabel
                            ? caller.unitLabel.replace(/, apartment /, ' · ')
                            : 'Not in the tenant list'}
                        </span>
                        <span className="persona-hint">{caller.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </fieldset>
            </div>

            <div
              className={`call-stage call-stage--${stage}${inCall && emergency ? ' call-stage--emergency' : ''}${call?.status === 'handoff' ? ' call-stage--handoff' : ''}`}
            >
              <div className="stage-top">
                <span className="stage-step">
                  {stage === 'idle' ? '2. Start the call' : stage === 'ended' ? 'Call complete' : '2. Live call'}
                </span>
                <span className={`stage-status stage-status--${stage}`}>
                  <span className="status-dot" aria-hidden="true" />
                  {statusLabel}
                </span>
              </div>

              {stage === 'idle' ? (
                <div className="stage-idle">
                  <Emblem size={54} className="brand-mark stage-emblem" />
                  <h3 className="stage-title">
                    The line is open,{' '}
                    {selectedCaller.name.split(' ')[0] === 'Unknown' ? 'caller' : selectedCaller.name.split(' ')[0]}.
                  </h3>
                  <p className="stage-copy">
                    Keyholder greets you, screens every sentence for emergencies in code, and either books a visit,
                    takes an office message, hands you to the on-call manager, or ends the call. The opening line for
                    this caller is ready in the chips below.
                  </p>
                  <button
                    type="button"
                    className="btn btn--primary btn--lg"
                    onClick={() => void handleStart()}
                    disabled={connecting}
                  >
                    <Icon name="phone" size={18} />
                    Start call
                    <Icon name="arrowRight" size={17} />
                  </button>
                </div>
              ) : null}

              {stage === 'connecting' ? (
                <div className="stage-live">
                  <Waveform mode="connecting" />
                  <p className="stage-title stage-title--sm">Opening the line…</p>
                  <p className="stage-copy">Creating the call session and loading the greeting.</p>
                </div>
              ) : null}

              {stage === 'active' ? (
                <div className="stage-live">
                  <Waveform mode={waveMode} />
                  {emergency ? (
                    <output className="emergency-strip">
                      <span className="emergency-beacon" aria-hidden="true">
                        <Icon name="alert" size={18} />
                      </span>
                      <div>
                        <p className="emergency-title">Emergency path: {emergency.title}</p>
                        <p className="emergency-sub">Fixed script active · 0 model calls · {meta.onCall.name} paged</p>
                      </div>
                    </output>
                  ) : null}
                  <p className={`stage-caption${speech.listening ? ' stage-caption--listening' : ''}`}>
                    {speech.listening && speech.interim ? <span className="caption-label">Caller:</span> : null}
                    {caption}
                  </p>
                  <div className="call-controls">
                    <button
                      type="button"
                      className={`btn btn--mic${speech.listening ? ' is-listening' : ''}`}
                      onClick={handleMic}
                      disabled={busy || !speech.sttSupported}
                      title={
                        !speech.sttSupported
                          ? 'Voice input is not available in this browser. Type below instead.'
                          : busy
                            ? 'Wait for the desk to finish this turn.'
                            : speech.speaking
                              ? 'Tap to interrupt and speak'
                              : 'Tap to speak'
                      }
                    >
                      <Icon name={speech.listening ? 'micOff' : 'mic'} size={18} />
                      {speech.listening
                        ? 'Listening… tap to stop'
                        : speech.speaking
                          ? 'Interrupt and speak'
                          : 'Tap to speak'}
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--danger-text"
                      onClick={() => void handleEnd()}
                      disabled={busy && !inCall}
                    >
                      <Icon name="phoneOff" size={17} />
                      End call
                    </button>
                  </div>
                  {!speech.sttSupported ? (
                    <p className="voice-note">
                      Voice input is not available in this browser. Type what the caller says below.
                    </p>
                  ) : null}
                  {!speech.ttsSupported ? (
                    <p className="voice-note">
                      Spoken replies are not available in this browser. Replies appear in the transcript.
                    </p>
                  ) : null}
                  {speech.speaking ? (
                    <p className="voice-note voice-note--soft">
                      Tap the microphone to interrupt and talk over the agent.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {stage === 'ended' && call ? (
                <div className="stage-ended">
                  <div className={`outcome outcome--${outcomeKind}`}>
                    <div className="outcome-head">
                      <span className={`outcome-icon outcome-icon--${outcomeTone(call.status)}`}>
                        <Icon
                          name={
                            outcomeKind === 'emergency' || outcomeKind === 'handoff'
                              ? 'alert'
                              : outcomeKind === 'work_order'
                                ? 'wrench'
                                : outcomeKind === 'message'
                                  ? 'message'
                                  : 'check'
                          }
                          size={20}
                        />
                      </span>
                      <div>
                        <p className="outcome-kicker">{outcomeHeadline(outcomeKind)}</p>
                        {outcome?.code ? <p className="outcome-code mono">{outcome.code}</p> : null}
                      </div>
                      <span className={`badge badge--${outcomeTone(call.status)} outcome-badge`}>
                        {humanizeStatus(call.status)}
                      </span>
                    </div>
                    <p className="outcome-summary">{outcome?.summary ?? 'The call ended.'}</p>
                    <p className="outcome-note">{outcomeNote}</p>
                  </div>
                  <div className="call-controls">
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => void handleStart()}
                      disabled={connecting || busy}
                    >
                      <Icon name="phone" size={16} />
                      Start another call
                    </button>
                    <button type="button" className="btn btn--ghost" onClick={resetToIdle}>
                      <Icon name="refresh" size={15} />
                      Change caller
                    </button>
                    <a className="btn btn--ghost" href="#/desk">
                      View dispatch board
                      <Icon name="arrowRight" size={15} />
                    </a>
                  </div>
                </div>
              ) : null}
            </div>

            {error ? (
              <div className="inline-error" role="alert">
                <Icon name="alert" size={16} />
                <span>{error}</span>
              </div>
            ) : null}
            {speech.voiceError ? (
              <div className="inline-error inline-error--soft" role="status">
                <Icon name="micOff" size={16} />
                <span>{speech.voiceError}</span>
                <button
                  type="button"
                  className="icon-btn icon-btn--xs"
                  onClick={speech.clearVoiceError}
                  aria-label="Dismiss voice message"
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
            ) : null}

            <div className="composer-block">
              <div className="block-head">
                <h3 className="section-label">3. Caller line</h3>
                <span className="block-hint">
                  {inCall
                    ? 'Type or pick a line. The desk replies out loud and in the transcript.'
                    : 'Available once the call starts'}
                </span>
              </div>
              <form className="composer" onSubmit={handleSubmit}>
                <label className="sr-only" htmlFor="caller-input">
                  What the caller says
                </label>
                <input
                  id="caller-input"
                  className="composer-input"
                  type="text"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  placeholder={inCall ? 'Type what the caller says…' : 'Start a call to talk to Keyholder'}
                  disabled={!inCall || busy}
                  maxLength={1000}
                  autoComplete="off"
                />
                <button type="submit" className="btn btn--primary" disabled={!inCall || busy || !input.trim()}>
                  Send
                  <Icon name="arrowRight" size={16} />
                </button>
              </form>
              <fieldset className="chips" aria-label="Suggested caller lines">
                {quickLines.map((line) => (
                  <button
                    key={line}
                    type="button"
                    className="chip"
                    disabled={!inCall || busy}
                    onClick={() => void sendTurn(line)}
                    title={line}
                  >
                    {clampText(line, 58)}
                  </button>
                ))}
              </fieldset>
            </div>

            <div className="transcript-card">
              <div className="block-head">
                <h3 className="section-label">Transcript</h3>
                <span className="block-hint">
                  {detail
                    ? `${turns.filter((turn) => turn.role === 'agent').length} agent turns · ${toolTurns.length} desk actions`
                    : 'Waiting for a call'}
                </span>
              </div>
              <div className="transcript-scroll" ref={transcriptRef} aria-live="polite">
                {detail ? (
                  <Transcript turns={turns} meta={meta} />
                ) : (
                  <p className="transcript-empty">
                    Every caller line, desk action, and agent reply appears here as the call runs.
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>

        <aside className="call-side" aria-label="Call inspector">
          <section className="card inspector">
            <div className="block-head">
              <h3 className="section-label">Call state</h3>
              {call ? (
                <span className={`badge badge--${outcomeTone(call.status)}`}>{humanizeStatus(call.status)}</span>
              ) : (
                <span className="badge badge--muted">Idle</span>
              )}
            </div>
            <dl className="kv">
              <div>
                <dt>Caller</dt>
                <dd>{call?.caller_name ?? selectedCaller.name}</dd>
              </div>
              <div>
                <dt>Unit on file</dt>
                <dd>{call?.unit_label ?? selectedCaller.unitLabel ?? 'Not on file yet'}</dd>
              </div>
              <div>
                <dt>Path</dt>
                <dd>{emergency && inCall ? 'Emergency script' : call ? humanizeStatus(call.status) : 'No call yet'}</dd>
              </div>
              <div>
                <dt>Model calls</dt>
                <dd className="mono">{call?.model_calls ?? 0}</dd>
              </div>
              <div>
                <dt>Model cost</dt>
                <dd className="mono">{formatCost(call?.cost_usd ?? 0)}</dd>
              </div>
              <div>
                <dt>Last model latency</dt>
                <dd className="mono">{formatLatency(call?.latency_ms ?? 0)}</dd>
              </div>
              <div>
                <dt>Guardrail saves</dt>
                <dd className="mono">{guardrailSaves}</dd>
              </div>
              <div>
                <dt>Fallback replies</dt>
                <dd className="mono">{fallbackUses}</dd>
              </div>
            </dl>
          </section>

          <section className="card actions-card">
            <div className="block-head">
              <h3 className="section-label">Desk actions</h3>
              <span className="block-hint">
                {toolTurns.length === 0
                  ? 'No tools yet'
                  : `${toolTurns.length} tool call${toolTurns.length === 1 ? '' : 's'}`}
              </span>
            </div>
            {toolTurns.length === 0 ? (
              <p className="side-empty">
                When Keyholder looks up a unit, checks a crew window, books a work order, pages on-call, or takes a
                message, the call shows up here.
              </p>
            ) : (
              <ol className="action-log">
                {toolTurns.map((turn) => {
                  const ok = turn.tool_result?.ok !== false;
                  return (
                    <li key={turn.id} className={`action-item${ok ? '' : ' action-item--warn'}`}>
                      <span className="action-mark" aria-hidden="true">
                        <Icon name={ok ? 'check' : 'alert'} size={13} />
                      </span>
                      <div className="action-text">
                        <span className="action-label">{meta.toolLabels[turn.tool ?? ''] ?? turn.text ?? 'Tool'}</span>
                        <span className={`action-result mono${ok ? '' : ' action-result--warn'}`}>
                          {summarizeToolResult(turn.tool_result)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <section className="card safety-card">
            <span className="safety-icon">
              <Icon name="shield" size={20} />
            </span>
            <h3>Code owns the sharp edges</h3>
            <p>
              Emergencies and requests for a person skip the model. Fixed scripts page the on-call manager, and every
              model reply is checked against the real tool results before it is spoken.
            </p>
            <a className="text-link" href="#/guardrails">
              See the guardrails
              <Icon name="arrowRight" size={15} />
            </a>
          </section>

          {!meta.twilio.configured ? (
            <section className="card side-twilio">
              <div className="block-head">
                <h3 className="section-label">Twilio line</h3>
                <span className="badge badge--warn">Not connected</span>
              </div>
              <p>
                No Twilio number is attached to this build, so calls run in this browser console. The TwiML webhook,
                WebSocket relay, and signature checks are deployed and wait for credentials.
              </p>
              <a className="text-link" href="#/guardrails">
                Twilio setup steps
                <Icon name="arrowRight" size={15} />
              </a>
            </section>
          ) : (
            <section className="card side-twilio">
              <div className="block-head">
                <h3 className="section-label">Twilio line</h3>
                <span className="badge badge--ok">Connected</span>
              </div>
              <p>
                Call <strong>{meta.twilio.phoneFormatted ?? meta.twilio.phone}</strong> to reach the same engine over
                Conversation Relay.
              </p>
              <a className="text-link" href="#/guardrails">
                Relay details
                <Icon name="arrowRight" size={15} />
              </a>
            </section>
          )}

          {latestAgent ? (
            <p className="side-footnote">
              Session <span className="mono">{sessionId ? sessionId.slice(0, 8) : 'none'}</span> · every turn is logged
              in D1
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
