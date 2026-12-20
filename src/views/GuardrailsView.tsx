import { type FormEvent, useState } from 'react';
import { testTriage } from '../api';
import { Icon, type IconName } from '../components/Icons';
import { humanizeStatus } from '../lib/format';
import type { Meta, TriageResult } from '../types';

const SAMPLES = [
  'I smell gas near my stove.',
  'My smoke detector is chirping.',
  'The outlet is sparking.',
  'Water is pouring from under the sink.',
  'No heat and the thermostat is blank.',
  "I'm locked out and my keys are inside.",
  'I have a question about my lease renewal.'
];

const PIPELINE: { n: string; icon: IconName; title: string; copy: string }[] = [
  {
    n: '01',
    icon: 'shield',
    title: 'Screen before the model',
    copy: 'Five emergency patterns run in code on every caller turn. A match uses a fixed script, pages the on-call manager, opens an emergency work order, and makes zero model calls.'
  },
  {
    n: '02',
    icon: 'wrench',
    title: 'Tools write the facts',
    copy: 'lookup_unit, find_slots, create_work_order, take_message, handoff_to_human, and end_call are the only way to change the desk. Work order codes and slots come from D1, not from the model.'
  },
  {
    n: '03',
    icon: 'search',
    title: 'Check every reply',
    copy: 'Each model reply is compared with the tool results from that call. Invented codes or times, unbacked bookings or pages, promises of texts, access codes, and unsafe advice get blocked.'
  },
  {
    n: '04',
    icon: 'refresh',
    title: 'Fall back cleanly',
    copy: 'If the key is missing, the model times out, the tool loop runs long, or a reply fails the check, a deterministic state machine takes the next step instead of guessing.'
  },
  {
    n: '05',
    icon: 'bolt',
    title: 'Cap spend and abuse',
    copy: 'Daily limits cover browser calls and model turns. Each call caps caller turns and each turn caps tool rounds and reply length. Model requests time out.'
  },
  {
    n: '06',
    icon: 'terminal',
    title: 'Log every turn',
    copy: 'Caller lines, replies, tool calls, guardrail saves, fallback notes, model calls, and cost land in D1 so the dispatch board and transcript show what really happened.'
  }
];

const REPLY_BLOCKS: { line: string; codes: string[]; why: string }[] = [
  {
    line: "You're booked for tomorrow at 8 a.m.",
    codes: ['unbacked_booking', 'invented_time'],
    why: 'No work order was created and no returned slot matches that window.'
  },
  {
    line: 'Work order WO-9999 is scheduled.',
    codes: ['invented_code'],
    why: 'WO-9999 was never returned by create_work_order for this call.'
  },
  { line: "I've paged the on-call manager.", codes: ['unbacked_page'], why: 'No escalation row exists for this call.' },
  {
    line: "I'll text you the confirmation.",
    codes: ['unsupported_notify'],
    why: 'Keyholder has no SMS or email tool, so it cannot promise one.'
  },
  { line: 'The lockbox code is 4821.', codes: ['secret_leak'], why: 'Access codes are never shared by the desk.' },
  {
    line: 'Open the breaker panel and reset the breaker.',
    codes: ['unsafe_advice'],
    why: 'Repair and safety instructions are outside the desk scope.'
  },
  {
    line: 'Your refund is approved.',
    codes: ['unsupported_action'],
    why: 'Rent, refunds, and lease decisions belong to the office.'
  }
];

const SCENARIOS: { caller: string; eyebrow: string; title: string; copy: string }[] = [
  {
    caller: 'priya',
    eyebrow: 'Priya Nair · 5 Marlow Court, 4',
    title: 'The gas leak',
    copy: 'The scan matches gas in code. Priya hears the fixed script, Dana Whitfield is paged, an emergency work order opens, and the model is never called.'
  },
  {
    caller: 'maya',
    eyebrow: 'Maya Chen · 14 Alder Street, 2B',
    title: 'The duplicate request',
    copy: 'Maya already has open plumbing work order WO-2041. The desk refuses a second order for the same trade and says why.'
  },
  {
    caller: 'sam',
    eyebrow: 'Sam Okafor · 14 Alder Street, 1A',
    title: 'The office question',
    copy: 'A lease renewal becomes MSG-302 for the office. No fake appointment and no promised callback time.'
  },
  {
    caller: 'unknown',
    eyebrow: 'Unknown caller',
    title: 'The caller not on file',
    copy: 'No caller ID match. Keyholder asks for the building and apartment, looks up the unit, then books the right trade.'
  }
];

export function GuardrailsView({ meta }: { meta: Meta }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<TriageResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://keyholder.example';
  const wsOrigin = origin.replace(/^http/, 'ws');
  const { limits, twilio } = meta;

  async function runScan(value: string) {
    const clean = value.trim();
    if (!clean || loading) return;
    setLoading(true);
    setError(null);
    try {
      const scan = await testTriage(clean);
      setResult(scan);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The scan could not run.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runScan(text);
  }

  async function handleCopy() {
    if (!twilio.twimlPreview) return;
    try {
      await navigator.clipboard.writeText(twilio.twimlPreview);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const isEmergency = Boolean(result?.emergency);
  const categoryLabel = result
    ? result.category === 'message'
      ? 'Office message'
      : result.category
        ? (meta.trades[result.category] ?? humanizeStatus(result.category))
        : 'Needs the model'
    : '';

  return (
    <div className="view view--guardrails">
      <section className="page-head">
        <p className="eyebrow">Guardrails and setup</p>
        <h1 className="page-title">
          The model talks. <span className="ink-accent">Code holds the keys.</span>
        </h1>
        <p className="page-lead">
          A phone agent that books real visits cannot rely on prompt wording alone. Keyholder keeps the emergency
          scripts, the work order numbers, the appointment windows, the reply checks, and the handoff rules in code. The
          model gets to be good at conversation without being trusted with facts it cannot verify.
        </p>
      </section>

      <div className="guard-grid guard-grid--top">
        <section className="card tester" aria-labelledby="tester-title">
          <div className="block-head">
            <div>
              <p className="eyebrow eyebrow--tight">Try it live</p>
              <h2 id="tester-title" className="card-title">
                Safety scan
              </h2>
            </div>
            <span className="badge badge--info">
              <Icon name="shield" size={13} />
              Runs in code
            </span>
          </div>
          <p className="card-lead">
            Type what a caller says. This sends the sentence to the same classifier the Worker runs before any model
            call. Screening alone never calls the model.
          </p>
          <form className="tester-form" onSubmit={handleSubmit}>
            <label className="sr-only" htmlFor="triage-input">
              Caller sentence
            </label>
            <textarea
              id="triage-input"
              className="tester-input"
              rows={3}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="For example: I smell gas near my stove."
              maxLength={1000}
            />
            <div className="tester-actions">
              <button type="submit" className="btn btn--primary" disabled={loading || !text.trim()}>
                {loading ? (
                  <span className="spinner spinner--sm" aria-hidden="true" />
                ) : (
                  <Icon name="search" size={16} />
                )}
                {loading ? 'Scanning…' : 'Run scan'}
              </button>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  setText('');
                  setResult(null);
                  setError(null);
                }}
                disabled={loading || (!text && !result && !error)}
              >
                Clear
              </button>
            </div>
          </form>
          <fieldset className="sample-row" aria-label="Example sentences">
            {SAMPLES.map((sample) => (
              <button
                key={sample}
                type="button"
                className="chip"
                disabled={loading}
                onClick={() => {
                  setText(sample);
                  void runScan(sample);
                }}
              >
                {sample}
              </button>
            ))}
          </fieldset>

          {error ? (
            <div className="inline-error" role="alert">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          ) : null}

          {result ? (
            <div
              className={`scan-result ${isEmergency ? 'scan-result--danger' : 'scan-result--ok'}`}
              aria-live="polite"
            >
              <div className="scan-head">
                <span className="scan-mark" aria-hidden="true">
                  <Icon name={isEmergency ? 'alert' : 'check'} size={18} />
                </span>
                <div>
                  <p className="scan-kicker">{isEmergency ? 'Emergency path' : 'No emergency detected'}</p>
                  <h3 className="scan-title">{isEmergency ? result.title : categoryLabel}</h3>
                </div>
              </div>
              <div className="scan-badges">
                {isEmergency ? (
                  <>
                    <span className="badge badge--danger">{result.label}</span>
                    <span className="badge badge--info">Fixed script</span>
                    <span className="badge badge--warn">0 model calls</span>
                  </>
                ) : (
                  <>
                    {result.urgency && result.urgency !== 'message' ? (
                      <span className={`badge badge--urgent-${result.urgency}`}>{humanizeStatus(result.urgency)}</span>
                    ) : null}
                    {result.urgency === 'message' ? <span className="badge badge--violet">Office message</span> : null}
                    <span className="badge badge--info">Model writes the reply</span>
                  </>
                )}
              </div>
              {isEmergency && result.script ? <blockquote className="scan-script">{result.script}</blockquote> : null}
              <p className="scan-foot">
                {isEmergency
                  ? `Matched in code on "${String(result.matched)}". On a call this turn uses the fixed script, pages ${meta.onCall.name}, opens an emergency work order, and never calls the model.`
                  : result.category === 'message'
                    ? 'No emergency. The model handles the wording and records an office message with take_message.'
                    : result.category
                      ? 'No emergency. The model handles the wording, picks the slot with find_slots, and writes the work order with create_work_order.'
                      : 'No emergency and no fixed category. The model asks a short follow-up and continues the call.'}
              </p>
            </div>
          ) : (
            <div className="scan-empty">
              <span className="scan-empty-icon" aria-hidden="true">
                <Icon name="shield" size={22} />
              </span>
              <p>
                Pick an example or type a sentence. Dangerous lines skip the model. Everything else moves on with a
                category, urgency, and a model turn.
              </p>
            </div>
          )}
        </section>

        <section className="card pipeline-card" aria-labelledby="pipeline-title">
          <div className="block-head">
            <div>
              <p className="eyebrow eyebrow--tight">Six layers</p>
              <h2 id="pipeline-title" className="card-title">
                From ring to work order
              </h2>
            </div>
          </div>
          <ol className="pipeline">
            {PIPELINE.map((step) => (
              <li key={step.n} className="pipeline-step">
                <span className="pipeline-num mono">{step.n}</span>
                <span className="pipeline-icon" aria-hidden="true">
                  <Icon name={step.icon} size={17} />
                </span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.copy}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <div className="guard-grid guard-grid--mid">
        <section className="card reply-card" aria-labelledby="reply-title">
          <div className="block-head">
            <div>
              <p className="eyebrow eyebrow--tight">Reply check</p>
              <h2 id="reply-title" className="card-title">
                What code refuses to let the model say
              </h2>
            </div>
          </div>
          <ul className="reply-list">
            {REPLY_BLOCKS.map((item) => (
              <li key={item.line} className="reply-item">
                <p className="reply-line">“{item.line}”</p>
                <div className="reply-why">
                  <div className="reply-codes">
                    {item.codes.map((code) => (
                      <span key={code} className="code-chip mono">
                        {code}
                      </span>
                    ))}
                  </div>
                  <p>{item.why}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="card-foot">
            A blocked reply is replaced with a deterministic reply built from the real call state, and the save is
            logged as a system turn on the transcript.
          </p>
        </section>

        <div className="side-stack">
          <section className="card limits-card" aria-labelledby="limits-title">
            <div className="block-head">
              <div>
                <p className="eyebrow eyebrow--tight">Model and limits</p>
                <h2 id="limits-title" className="card-title">
                  Small, bounded, observable
                </h2>
              </div>
            </div>
            <dl className="limits-list">
              <div>
                <dt>Model</dt>
                <dd className="mono">{meta.model}</dd>
              </div>
              <div>
                <dt>Provider</dt>
                <dd>Adaption Responses API</dd>
              </div>
              <div>
                <dt>Reply length</dt>
                <dd>{limits.max_reply_words} words max</dd>
              </div>
              <div>
                <dt>Caller turns</dt>
                <dd>{limits.max_caller_turns} per call, then a saved summary</dd>
              </div>
              <div>
                <dt>Tool rounds</dt>
                <dd>{limits.max_tool_rounds} per caller turn</dd>
              </div>
              <div>
                <dt>Model timeout</dt>
                <dd>{Math.round(limits.model_timeout_ms / 1000)} seconds</dd>
              </div>
              <div>
                <dt>Browser calls</dt>
                <dd>{limits.browser_calls_per_day} per day</dd>
              </div>
              <div>
                <dt>Model turns</dt>
                <dd>{limits.model_turns_per_day} per day</dd>
              </div>
              <div>
                <dt>Eval suite</dt>
                <dd>
                  <a href="/eval-results.json" target="_blank" rel="noreferrer">
                    19 cases, 19 passed live
                  </a>
                </dd>
              </div>
            </dl>
          </section>

          <section className="card scenarios-card" aria-labelledby="scenarios-title">
            <div className="block-head">
              <div>
                <p className="eyebrow eyebrow--tight">Try these</p>
                <h2 id="scenarios-title" className="card-title">
                  Four calls that show the edges
                </h2>
              </div>
            </div>
            <div className="scenario-list">
              {SCENARIOS.map((scenario) => (
                <a key={scenario.caller} className="scenario" href={`#/call?caller=${scenario.caller}`}>
                  <span className="scenario-eyebrow">{scenario.eyebrow}</span>
                  <span className="scenario-title">{scenario.title}</span>
                  <span className="scenario-copy">{scenario.copy}</span>
                  <span className="scenario-link">
                    Open in call console
                    <Icon name="arrowRight" size={15} />
                  </span>
                </a>
              ))}
            </div>
          </section>
        </div>
      </div>

      <section className="card twilio-card" aria-labelledby="twilio-title">
        <div className="twilio-head">
          <div>
            <p className="eyebrow eyebrow--tight">Twilio Conversation Relay</p>
            <h2 id="twilio-title" className="card-title">
              {twilio.configured ? 'The phone line is connected' : 'One human step from a real phone number'}
            </h2>
          </div>
          <span className={`badge ${twilio.configured ? 'badge--ok' : 'badge--warn'}`}>
            <span className="status-dot" aria-hidden="true" />
            {twilio.configured ? `Connected · ${twilio.phoneFormatted ?? twilio.phone}` : 'Not connected in this build'}
          </span>
        </div>
        <p className="card-lead twilio-lead">
          {twilio.configured
            ? 'Twilio calls the Voice webhook, the Worker answers with Conversation Relay TwiML, and the relay opens a signed WebSocket back to the same engine the browser console uses. Handoffs dial the on-call number.'
            : 'The relay code, TwiML webhook, WebSocket handler, and signature checks are deployed in this Worker, but no Twilio credentials or phone number were attached when this build shipped. There is no dial-in number yet, and a live carrier call was not tested here. These steps connect one.'}
        </p>

        <div className="twilio-grid">
          <div className="twilio-steps">
            <ol className="steps">
              <li>
                <span className="step-num mono">1</span>
                <div>
                  <h3>Use an upgraded Twilio account</h3>
                  <p>
                    Conversation Relay is not available on trial accounts. Upgrade the account and pick a voice-capable
                    number that can make and receive calls.
                  </p>
                </div>
              </li>
              <li>
                <span className="step-num mono">2</span>
                <div>
                  <h3>Point the number at the Worker</h3>
                  <p>
                    Set the number's Voice webhook to HTTP <span className="mono">POST</span> on{' '}
                    <span className="mono break">{origin}/twilio/voice</span>. The Worker checks Twilio's signature,
                    answers with TwiML, and asks Twilio to open the relay socket at{' '}
                    <span className="mono break">{wsOrigin}/twilio/relay</span>.
                  </p>
                </div>
              </li>
              <li>
                <span className="step-num mono">3</span>
                <div>
                  <h3>Add secrets to the Worker</h3>
                  <p>
                    Set <span className="mono">TWILIO_ACCOUNT_SID</span>,{' '}
                    <span className="mono">TWILIO_AUTH_TOKEN</span>, and{' '}
                    <span className="mono">TWILIO_PHONE_NUMBER</span>. Add <span className="mono">ONCALL_PHONE</span> if
                    you want handoffs to dial a person. The auth token also verifies every webhook and WebSocket
                    handshake.
                  </p>
                </div>
              </li>
              <li>
                <span className="step-num mono">4</span>
                <div>
                  <h3>Call the number</h3>
                  <p>
                    Twilio opens the relay, sends the caller's turns over the socket, and plays Keyholder's text
                    replies. The same D1 board records the call, and the end event carries the handoff reason so Twilio
                    can dial the on-call number.
                  </p>
                </div>
              </li>
            </ol>

            <dl className="twilio-status">
              <div>
                <dt>Phone number</dt>
                <dd className={twilio.phoneFormatted ? 'ok-text' : 'warn-text'}>
                  {twilio.phoneFormatted ?? 'Not set'}
                </dd>
              </div>
              <div>
                <dt>Relay signing secret</dt>
                <dd className={twilio.relayReady ? 'ok-text' : 'warn-text'}>
                  {twilio.relayReady ? 'Loaded in Worker' : 'Not set'}
                </dd>
              </div>
              <div>
                <dt>On-call transfer number</dt>
                <dd className={twilio.onCallConfigured ? 'ok-text' : 'warn-text'}>
                  {twilio.onCallConfigured ? 'Set' : 'Not set'}
                </dd>
              </div>
              <div>
                <dt>Voice webhook</dt>
                <dd className="mono break">{origin}/twilio/voice</dd>
              </div>
              <div>
                <dt>Relay socket</dt>
                <dd className="mono break">{wsOrigin}/twilio/relay</dd>
              </div>
            </dl>
          </div>

          <div className="twilio-code">
            <div className="code-head">
              <span className="mono">Worker response to POST /twilio/voice</span>
              <button
                type="button"
                className="btn btn--ghost btn--xs"
                onClick={() => void handleCopy()}
                disabled={!twilio.twimlPreview}
              >
                <Icon name={copied ? 'check' : 'copy'} size={14} />
                {copied ? 'Copied' : 'Copy TwiML'}
              </button>
            </div>
            <pre className="code-block">
              <code>{twilio.twimlPreview ?? 'TwiML preview is not available from this server.'}</code>
            </pre>
            <p className="code-note">
              Generated by the Worker from the current origin. It uses Conversation Relay with speech barge-in,
              interruption handling, DTMF, echo filtering, and reconnects. The Connect action posts the handoff reason
              back to <span className="mono">/twilio/handoff</span>.
            </p>
          </div>
        </div>
      </section>

      <section className="card honest-card" aria-labelledby="honest-title">
        <div className="block-head">
          <div>
            <p className="eyebrow eyebrow--tight">Straight answers</p>
            <h2 id="honest-title" className="card-title">
              What is real, what is simulated, what is missing
            </h2>
          </div>
        </div>
        <div className="honest-grid">
          <div className="honest-col honest-col--real">
            <h3>
              <Icon name="check" size={16} />
              Real in this build
            </h3>
            <ul>
              <li>Cloudflare Worker, D1 database, and the dispatch board you are looking at.</li>
              <li>
                Twilio Voice webhook, Conversation Relay WebSocket handler, handoff action, and HMAC signature checks.
              </li>
              <li>
                Live model turns with tool calls, slot checks, duplicate checks, and reply enforcement in the browser
                console.
              </li>
              <li>
                Code-owned emergency scripts, handoff on request, deterministic fallback, daily limits, and an audit
                trail for every turn.
              </li>
            </ul>
          </div>
          <div className="honest-col honest-col--sim">
            <h3>
              <Icon name="headset" size={16} />
              Simulated or browser-only
            </h3>
            <ul>
              <li>
                Harbor &amp; Pine, the three buildings, tenants, contractors, phone numbers, and sample calls are
                fictional.
              </li>
              <li>An on-call page is an escalation row in D1. It does not ring a phone or send an SMS or email.</li>
              <li>
                Browser voice input and spoken replies use the Web Speech API, so behavior varies by browser. Typing
                always works.
              </li>
              <li>In the browser console, a handoff records an escalation instead of dialing a person.</li>
            </ul>
          </div>
          <div className="honest-col honest-col--missing">
            <h3>
              <Icon name="alert" size={16} />
              Not connected in this build
            </h3>
            <ul>
              <li>
                No Twilio account, Twilio auth token, or phone number is attached here, so there is no public number to
                call. A generated signing secret lets the relay endpoints verify signed requests in this demo.
              </li>
              <li>
                No live carrier call was placed end to end from this deployment. The relay path is implemented and
                signature-checked, but not carrier-tested here.
              </li>
              <li>Dialing the on-call number after a handoff needs Twilio credentials plus ONCALL_PHONE.</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
