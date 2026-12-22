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

const PIPELINE: { n: string; icon: IconName; title: string }[] = [
  { n: '01', icon: 'shield', title: 'Screen first' },
  { n: '02', icon: 'wrench', title: 'Tools write facts' },
  { n: '03', icon: 'search', title: 'Check replies' },
  { n: '04', icon: 'refresh', title: 'Fallback' },
  { n: '05', icon: 'bolt', title: 'Limits' },
  { n: '06', icon: 'terminal', title: 'Audit log' }
];

const REPLY_BLOCKS: { line: string; codes: string[] }[] = [
  { line: "You're booked for tomorrow at 8 a.m.", codes: ['unbacked_booking', 'invented_time'] },
  { line: 'Work order WO-9999 is scheduled.', codes: ['invented_code'] },
  { line: "I've paged the on-call manager.", codes: ['unbacked_page'] },
  { line: "I'll text you the confirmation.", codes: ['unsupported_notify'] },
  { line: 'The lockbox code is 4821.', codes: ['secret_leak'] },
  { line: 'Open the breaker panel and reset the breaker.', codes: ['unsafe_advice'] },
  { line: 'Your refund is approved.', codes: ['unsupported_action'] }
];

const SCENARIOS: { caller: string; who: string; title: string }[] = [
  { caller: 'priya', who: 'Priya Nair · 5 Marlow Court, 4', title: 'Gas leak' },
  { caller: 'maya', who: 'Maya Chen · 14 Alder Street, 2B', title: 'Duplicate request' },
  { caller: 'sam', who: 'Sam Okafor · 14 Alder Street, 1A', title: 'Office question' },
  { caller: 'unknown', who: 'Unknown caller', title: 'Caller not on file' }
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
      setError(caught instanceof Error ? caught.message : 'Scan failed.');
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
        <h1 className="page-title">
          Code holds the <span className="ink-accent">keys.</span>
        </h1>
      </section>

      <div className="guard-grid guard-grid--top">
        <section className="card tester" aria-labelledby="tester-title">
          <div className="block-head">
            <div>
              <h2 id="tester-title" className="card-title">
                Safety scan
              </h2>
            </div>
            <span className="badge badge--info">
              <Icon name="shield" size={13} />
              Runs in code
            </span>
          </div>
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
              placeholder="I smell gas…"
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
                  <p className="scan-kicker">{isEmergency ? 'Emergency' : 'No emergency'}</p>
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
                    <span className="badge badge--info">Model reply</span>
                  </>
                )}
              </div>
              {isEmergency && result.script ? <blockquote className="scan-script">{result.script}</blockquote> : null}
              {isEmergency ? (
                <p className="scan-foot">
                  Matched in code: <span className="mono">"{String(result.matched)}"</span>
                </p>
              ) : null}
            </div>
          ) : (
            <div className="scan-empty">
              <span className="scan-empty-icon" aria-hidden="true">
                <Icon name="shield" size={22} />
              </span>
              <p>Pick an example or type a line.</p>
            </div>
          )}
        </section>

        <section className="card pipeline-card" aria-labelledby="pipeline-title">
          <div className="block-head">
            <div>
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
              <h2 id="reply-title" className="card-title">
                Blocked replies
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
                </div>
              </li>
            ))}
          </ul>
        </section>

        <div className="side-stack">
          <section className="card limits-card" aria-labelledby="limits-title">
            <div className="block-head">
              <div>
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
                <dd>Adaption</dd>
              </div>
              <div>
                <dt>Reply length</dt>
                <dd>{limits.max_reply_words} words</dd>
              </div>
              <div>
                <dt>Caller turns</dt>
                <dd>{limits.max_caller_turns} max</dd>
              </div>
              <div>
                <dt>Tool rounds</dt>
                <dd>{limits.max_tool_rounds} per turn</dd>
              </div>
              <div>
                <dt>Timeout</dt>
                <dd>{Math.round(limits.model_timeout_ms / 1000)} s</dd>
              </div>
              <div>
                <dt>Browser calls</dt>
                <dd>{limits.browser_calls_per_day} / day</dd>
              </div>
              <div>
                <dt>Model turns</dt>
                <dd>{limits.model_turns_per_day} / day</dd>
              </div>
              <div>
                <dt>Eval suite</dt>
                <dd>
                  <a href="/eval-results.json" target="_blank" rel="noreferrer">
                    19 / 19
                  </a>
                </dd>
              </div>
            </dl>
          </section>

          <section className="card scenarios-card" aria-labelledby="scenarios-title">
            <div className="block-head">
              <div>
                <h2 id="scenarios-title" className="card-title">
                  Four demo calls
                </h2>
              </div>
            </div>
            <div className="scenario-list">
              {SCENARIOS.map((scenario) => (
                <a key={scenario.caller} className="scenario" href={`#/call?caller=${scenario.caller}`}>
                  <span className="scenario-eyebrow">{scenario.who}</span>
                  <span className="scenario-title">{scenario.title}</span>
                  <span className="scenario-link">
                    Open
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
            <h2 id="twilio-title" className="card-title">
              {twilio.configured ? 'Phone line connected' : 'Phone line not connected'}
            </h2>
          </div>
          <span className={`badge ${twilio.configured ? 'badge--ok' : 'badge--warn'}`}>
            <span className="status-dot" aria-hidden="true" />
            {twilio.configured ? `Connected · ${twilio.phoneFormatted ?? twilio.phone}` : 'Not connected'}
          </span>
        </div>
        <p className="card-lead twilio-lead">
          {twilio.configured ? 'Calls route to the same engine.' : 'Relay deployed. No number attached.'}
        </p>

        <div className="twilio-grid">
          <div className="twilio-steps">
            <ol className="steps">
              <li>
                <span className="step-num mono">1</span>
                <div>
                  <h3>Use an upgraded account</h3>
                </div>
              </li>
              <li>
                <span className="step-num mono">2</span>
                <div>
                  <h3>Voice webhook</h3>
                  <p>
                    <span className="mono break">POST {origin}/twilio/voice</span>
                  </p>
                </div>
              </li>
              <li>
                <span className="step-num mono">3</span>
                <div>
                  <h3>Worker secrets</h3>
                  <p>
                    <span className="mono">TWILIO_ACCOUNT_SID</span> <span className="mono">TWILIO_AUTH_TOKEN</span>{' '}
                    <span className="mono">TWILIO_PHONE_NUMBER</span> <span className="mono">ONCALL_PHONE</span>
                  </p>
                </div>
              </li>
              <li>
                <span className="step-num mono">4</span>
                <div>
                  <h3>Call the number</h3>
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
                  {twilio.relayReady ? 'Loaded' : 'Not set'}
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
              <span className="mono">POST /twilio/voice</span>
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
              <code>{twilio.twimlPreview ?? 'No preview'}</code>
            </pre>
          </div>
        </div>
      </section>

      <section className="card honest-card" aria-labelledby="honest-title">
        <div className="block-head">
          <div>
            <h2 id="honest-title" className="card-title">
              Real, simulated, missing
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
              <li>Worker, D1, dispatch board</li>
              <li>Twilio relay and signatures</li>
              <li>Live model calls and code checks</li>
            </ul>
          </div>
          <div className="honest-col honest-col--sim">
            <h3>
              <Icon name="headset" size={16} />
              Simulated
            </h3>
            <ul>
              <li>Fictional tenants and calls</li>
              <li>Pages are D1 rows</li>
              <li>Browser handoff logs an escalation</li>
            </ul>
          </div>
          <div className="honest-col honest-col--missing">
            <h3>
              <Icon name="alert" size={16} />
              Not connected
            </h3>
            <ul>
              <li>No Twilio number</li>
              <li>No carrier call tested</li>
              <li>On-call dialing needs credentials</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
