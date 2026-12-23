import { useState, type FormEvent } from 'react';
import { api, errorText } from '../../lib/api';
import { useStore } from '../../lib/store';

/** Primera entrada (o contraseña reseteada por el admin): hay que elegir una propia antes de seguir. */
export function ForcePasswordScreen({ title = 'Gastos', icon }: { title?: string; icon?: string }) {
  const user = useStore((s) => s.user);
  const boot = useStore((s) => s.boot);
  const logout = useStore((s) => s.logout);
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mismatch = repeat.length > 0 && next !== repeat;
  const valid = next.length >= 6 && next === repeat;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      await api('/auth/password', { method: 'PUT', body: { next } });
      await boot();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <div className="onb">
      <div className="onb-den">
        {icon ? (
          <span className="onb-icon" aria-hidden="true">
            {icon}
          </span>
        ) : (
          <img src="/favicon.svg" alt="" width={104} height={104} />
        )}
      </div>
      <form className="onb-card" onSubmit={submit}>
        <h1>{title}</h1>
        <p className="onb-lead">
          Hola, {user?.displayName}. Antes de seguir, elegí una contraseña tuya: la que te pasaron era solo para entrar la primera vez.
        </p>
        <label className="field">
          <span>Contraseña nueva (mínimo 6 caracteres)</span>
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} autoFocus />
        </label>
        <label className="field">
          <span>Repetila</span>
          <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </label>
        {mismatch && <p className="form-error">No coinciden.</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="btn-primary" type="submit" disabled={busy || !valid}>
          {busy ? 'Guardando…' : 'Guardar y entrar'}
        </button>
        <button type="button" className="link" onClick={() => void logout()}>
          Salir
        </button>
      </form>
    </div>
  );
}
