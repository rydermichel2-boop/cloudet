import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api } from './api.ts';

export const money = (value: number) => `$${value.toLocaleString('es-AR')}`;
export const when = (value: string) => new Date(value).toLocaleString('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});
/** De un campo datetime-local a ISO con zona horaria. */
export const toIso = (local: unknown) => (local ? new Date(String(local)).toISOString() : '');

export const Price = ({ value }: { value: number }) => <span className="tag">{money(value)}</span>;
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

/** Carga un recurso y permite recargarlo. */
export function useLoad<T = any>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    if (!path) return;
    try { setData(await api.get<T>(path)); setError(''); }
    catch (e) { setError((e as Error).message); }
  }, [path]);
  useEffect(() => { setData(null); setError(''); void reload(); }, [reload]);
  return { data, error, reload };
}

export function Loaded<T>({ state, children }: { state: { data: T | null; error: string }; children: (data: T) => ReactNode }) {
  if (state.error) return <p className="error" role="alert">{state.error}</p>;
  return state.data ? <>{children(state.data)}</> : <p className="empty">Cargando…</p>;
}

/** Ejecuta una acción y muestra cómo salió. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  async function run(action: () => Promise<unknown>, done = '') {
    setBusy(true); setMessage(null);
    try { await action(); if (done) setMessage({ text: done, ok: true }); return true; }
    catch (e) { setMessage({ text: (e as Error).message, ok: false }); return false; }
    finally { setBusy(false); }
  }
  const status = message && <p className={message.ok ? 'ok' : 'error'} role={message.ok ? 'status' : 'alert'}>{message.text}</p>;
  return { busy, run, status };
}

/** Formulario que entrega sus campos como objeto y muestra el resultado. */
export function Form({ submit, onSubmit, done, children, reset, className = '' }: {
  submit: string; onSubmit: (fields: Record<string, string>, form: HTMLFormElement) => Promise<unknown>;
  done?: string; children: ReactNode; reset?: boolean; className?: string;
}) {
  const { busy, run, status } = useAction();
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form)) as Record<string, string>;
    if ((await run(() => onSubmit(fields, form), done)) && reset) form.reset();
  }
  return (
    <form className={className} onSubmit={handle}>
      {children}
      <button className="primary" disabled={busy}>{submit}</button>
      {status}
    </form>
  );
}

export function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="field">
      <span>{label}</span>
      <input required {...input} />
      {hint && <small>{hint}</small>}
    </label>
  );
}
