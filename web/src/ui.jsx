import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, ApiError } from './api.js';

export function Field({ label, hint, error, children }) {
  return (
    <label className={`field${error ? ' has-error' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Button({ kind = 'primary', busy = false, children, ...props }) {
  return (
    <button className={`btn btn-${kind}`} disabled={busy || props.disabled} {...props}>
      {busy ? <span className="spinner" aria-hidden /> : null}
      {children}
    </button>
  );
}

export function Card({ title, description, actions, children }) {
  return (
    <section className="card">
      {(title || actions) && (
        <header className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p className="muted">{description}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function Badge({ tone = 'neutral', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Copy({ value }) {
  const [done, setDone] = useState(false);
  return (
    <span className="copy">
      <code>{value}</code>
      <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { await navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); }}>
        {done ? 'Copied' : 'Copy'}
      </button>
    </span>
  );
}

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((message, tone = 'ok') => {
    const id = Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status">
        {toasts.map((t) => <div key={t.id} className={`toast toast-${t.tone}`}>{t.message}</div>)}
      </div>
    </ToastContext.Provider>
  );
}

// Loads a GET endpoint; reload() refetches; set() replaces the data after a write.
export function useResource(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  // path null: nothing to load (a view that only sometimes needs the server).
  const load = useCallback(async () => {
    if (!path) { setState({ data: null, error: null, loading: false }); return; }
    setState((s) => ({ ...s, loading: true }));
    try {
      setState({ data: await api(path), error: null, loading: false });
    } catch (error) {
      setState({ data: null, error, loading: false });
    }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load, set: (data) => setState({ data, error: null, loading: false }) };
}

export function Loading() {
  return <div className="loading"><span className="spinner" /> Loading</div>;
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return <div className="note note-error">{error instanceof ApiError ? error.message : String(error.message || error)}</div>;
}

export const TIMEZONES = (() => {
  // Browsers leave UTC out of this list; keep it so a UTC setting shows as UTC, not the first zone.
  try { const zones = Intl.supportedValuesOf('timeZone'); return zones.includes('UTC') ? zones : ['UTC', ...zones]; } catch { return ['UTC']; }
})();
