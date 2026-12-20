import { useCallback, useEffect, useState } from 'react';
import { fetchDesk } from './api';
import { Emblem, Icon } from './components/Icons';
import { useHashRoute } from './hooks/useHashRoute';
import { THEME_OPTIONS, useTheme } from './hooks/useTheme';
import type { DeskData, ThemeId, ViewId } from './types';
import { CallView } from './views/CallView';
import { DeskView } from './views/DeskView';
import { GuardrailsView } from './views/GuardrailsView';

const NAV: { id: ViewId; label: string; hash: string }[] = [
  { id: 'desk', label: 'Dispatch board', hash: '#/desk' },
  { id: 'call', label: 'Call console', hash: '#/call' },
  { id: 'guardrails', label: 'Guardrails', hash: '#/guardrails' }
];

const SWATCHES: Record<ThemeId, string> = {
  dusk: '#ff7a45',
  harbor: '#0f6b5c',
  ember: '#f2b33d'
};

export default function App() {
  const route = useHashRoute();
  const [theme, setTheme] = useTheme();
  const [desk, setDesk] = useState<DeskData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await fetchDesk();
      setDesk(data);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load the dispatch board.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (route.view) void refresh();
  }, [route.view, refresh]);

  useEffect(() => {
    if (route.view !== 'desk') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [route.view, refresh]);

  useEffect(() => {
    document.title =
      route.view === 'call'
        ? 'Call console · Keyholder'
        : route.view === 'guardrails'
          ? 'Guardrails and Twilio setup · Keyholder'
          : 'Keyholder: The after-hours phone desk that turns tenant calls into work orders.';
  }, [route.view]);

  const meta = desk?.meta ?? null;
  const twilio = meta?.twilio;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="shell topbar-inner">
          <a className="brand" href="#/desk" aria-label="Keyholder home">
            <Emblem size={38} className="brand-mark" />
            <span className="brand-text">
              <span className="brand-name">Keyholder</span>
              <span className="brand-sub">after-hours desk</span>
            </span>
          </a>

          <nav className="nav" aria-label="Primary">
            {NAV.map((item) => (
              <a
                key={item.id}
                className={`nav-link${route.view === item.id ? ' is-active' : ''}`}
                href={item.hash}
                aria-current={route.view === item.id ? 'page' : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="top-actions">
            <a
              className={`status-chip ${twilio?.configured ? 'status-chip--ok' : 'status-chip--warn'}`}
              href="#/guardrails"
              title={
                twilio?.configured
                  ? 'A Twilio number is connected to the relay.'
                  : 'No Twilio number is connected in this build. The browser console runs the same engine.'
              }
            >
              <span className="status-dot" aria-hidden="true" />
              {twilio?.configured ? 'Twilio connected' : 'Browser demo'}
            </a>

            <fieldset className="theme-switch" aria-label="Color theme">
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`theme-btn${theme === option.id ? ' is-active' : ''}`}
                  onClick={() => setTheme(option.id)}
                  aria-pressed={theme === option.id}
                  aria-label={`${option.label} theme: ${option.note}`}
                  title={`${option.label}: ${option.note}`}
                >
                  <span className="theme-swatch" style={{ background: SWATCHES[option.id] }} />
                </button>
              ))}
            </fieldset>

            <a className="ghost-link" href="https://github.com/ashtonfang1/keyholder" target="_blank" rel="noreferrer">
              <span className="ghost-link-text">Source</span>
              <Icon name="arrowUpRight" size={15} />
            </a>
          </div>
        </div>
      </header>

      <main id="main" className="shell main" tabIndex={-1}>
        {loading && !desk ? (
          <section className="boot card">
            <Emblem size={52} className="brand-mark boot-mark" />
            <span className="spinner" aria-hidden="true" />
            <p>Opening the after-hours desk…</p>
          </section>
        ) : null}

        {!loading && !desk ? (
          <section className="boot card boot--error" role="alert">
            <span className="boot-icon">
              <Icon name="alert" size={26} />
            </span>
            <h1>The desk did not answer</h1>
            <p>{error ?? 'The dispatch board could not load.'}</p>
            <button type="button" className="btn btn--primary" onClick={() => void refresh()}>
              <Icon name="refresh" size={16} />
              Try again
            </button>
          </section>
        ) : null}

        {desk && meta ? (
          <>
            {error ? (
              <output className="banner banner--warn">
                <Icon name="alert" size={16} />
                <span>{error} Showing the last data loaded.</span>
                <button type="button" className="btn btn--ghost btn--xs" onClick={() => void refresh()}>
                  Retry
                </button>
              </output>
            ) : null}
            {route.view === 'desk' ? <DeskView desk={desk} meta={meta} onRefresh={refresh} /> : null}
            {route.view === 'call' ? (
              <CallView meta={meta} initialCaller={route.params.get('caller')} onDeskChanged={refresh} />
            ) : null}
            {route.view === 'guardrails' ? <GuardrailsView meta={meta} /> : null}
          </>
        ) : null}
      </main>

      <footer className="footer">
        <div className="shell footer-inner">
          <div className="footer-brand">
            <Emblem size={22} className="brand-mark brand-mark--small" />
            <span>Keyholder</span>
          </div>
          <p className="footer-note">
            Synthetic demo portfolio for Harbor &amp; Pine Property Care. Every tenant, property, contractor, and call
            is fictional.
          </p>
          <p className="footer-meta">
            <span className="mono">qwen4-35b-a3b</span> via Adaption · Cloudflare Worker + D1 · MIT License
          </p>
        </div>
      </footer>
    </div>
  );
}
