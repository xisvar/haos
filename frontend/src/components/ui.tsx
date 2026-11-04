import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { OFFER_STATUS } from "../api";

export function Badge({ tone = "plain", children }: { tone?: string; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function OfferBadge({ status }: { status: string }) {
  const s = OFFER_STATUS[status] ?? { label: status, tone: "plain" };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function Figure({ value, label }: { value: ReactNode; label: ReactNode }) {
  return (
    <div className="figure">
      <span className="v">{value}</span>
      <span className="l">{label}</span>
    </div>
  );
}

export function PageHead({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

/** Load data, expose reload, and surface errors in plain words. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fnRef.current());
      setError(null);
    } catch (e: any) {
      setError(e.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, deps);
  return { data, error, loading, reload, setData };
}

/** Run an action with a busy flag and a toast for the result. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);
  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>, done?: (r: T) => string | void) => {
    setBusy(key);
    try {
      const r = await fn();
      const msg = done?.(r);
      if (msg) setToast(msg);
      return r;
    } catch (e: any) {
      setToast(e.message ?? String(e));
      return undefined;
    } finally {
      setBusy(null);
    }
  }, []);
  const node = toast ? <div className="toast" role="status">{toast}</div> : null;
  return { busy, run, toastNode: node, setToast };
}

export function ErrorNote({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="notice bad" role="alert">{error}</div>;
}

export function Loading() {
  return <p className="muted">Loading…</p>;
}

export function Hash({ value, label }: { value?: string | null; label?: string }) {
  if (!value) return null;
  return (
    <div>
      {label && <div className="small muted">{label}</div>}
      <div className="hash">{value}</div>
    </div>
  );
}
