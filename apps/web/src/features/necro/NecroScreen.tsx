import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  localDate,
  necroKey,
  necroPickedPeople,
  necroPoints,
  necroStandings,
  type NecroCategory,
  type NecroGame,
  type NecroPick,
} from '@gastosapp/shared';
import { api, errorText } from '../../lib/api';
import { useStore } from '../../lib/store';

interface NecroResponse {
  game: NecroGame;
  me: { participantKey: string | null; isAdmin: boolean };
}

type Tab = 'tabla' | 'ficha' | 'muertos' | 'ajustes';

/** Necroprode: elegís famosos por categoría; si fallecen, sumás 100 − la edad. */
export function NecroScreen({ standalone = false }: { standalone?: boolean }) {
  const [data, setData] = useState<NecroResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('tabla');
  const user = useStore((s) => s.user);
  const logout = useStore((s) => s.logout);

  const load = useCallback(async () => {
    try {
      setData(await api<NecroResponse>('/necro'));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void load();
    // Se actualiza solo cada tanto (y al volver a la app) para ver lo que cargan los demás
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 60_000);
    const onVis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load]);

  useEffect(() => {
    if (data && standalone) document.title = data.game.name;
  }, [data, standalone]);

  if (!data) {
    return (
      <div className="page necro">
        <p className="hint">{error ?? 'Cargando…'}</p>
        {error && (
          <button type="button" className="btn-primary" onClick={() => void load()}>
            Probar de nuevo
          </button>
        )}
      </div>
    );
  }

  const { game, me } = data;
  const tabs: [Tab, string][] = [
    ['tabla', 'Tabla'],
    ['ficha', 'Mi ficha'],
    ['muertos', 'Fallecidos'],
    ...(me.isAdmin ? ([['ajustes', 'Ajustes']] as [Tab, string][]) : []),
  ];

  return (
    <div className={`page necro${standalone ? ' necro-standalone' : ''}`}>
      <header className="necro-hero">
        <p className="necro-skull" aria-hidden="true">
          💀
        </p>
        <h1>{game.name}</h1>
        <p className="necro-rule">Puntos = 100 − edad del fallecido{game.locked ? ' · elecciones cerradas' : ''}</p>
      </header>

      <nav className="segmented necro-tabs" aria-label="Secciones">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </nav>

      {error && <p className="form-error">{error}</p>}

      {tab === 'tabla' && <Standings game={game} myKey={me.participantKey} />}
      {tab === 'ficha' && <MyPicks data={data} onData={setData} />}
      {tab === 'muertos' && <Deaths data={data} onData={setData} />}
      {tab === 'ajustes' && me.isAdmin && <Admin game={game} onData={setData} />}

      {standalone && (
        <footer className="necro-foot">
          <span>{user?.displayName}</span>
          <button type="button" className="link" onClick={() => void logout()}>
            Cerrar sesión
          </button>
        </footer>
      )}
    </div>
  );
}

/* ---------------- tabla de posiciones ---------------- */

function Standings({ game, myKey }: { game: NecroGame; myKey: string | null }) {
  const rows = useMemo(() => necroStandings(game), [game]);
  const [open, setOpen] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const dead = useMemo(() => new Map(game.deceased.map((d) => [d.key, d])), [game.deceased]);

  return (
    <>
      <section className="card">
        <ol className="necro-rank">
          {rows.map((r) => {
            const isOpen = open === r.participant.key;
            return (
              <li key={r.participant.key} className={r.participant.key === myKey ? 'is-me' : ''}>
                <button type="button" className="necro-rank-row" onClick={() => setOpen(isOpen ? null : r.participant.key)}>
                  <span className="necro-pos">{r.position}°</span>
                  <span className="necro-name">{r.participant.name}</span>
                  <span className={`necro-pts${r.points > 0 ? ' has' : ''}`}>{r.points}</span>
                </button>
                {isOpen && (
                  <ul className="necro-picks">
                    {game.categories.map((c) => {
                      const pick = game.picks[r.participant.key]?.[c.key];
                      const d = pick?.name ? dead.get(necroKey(pick.name)) : undefined;
                      return (
                        <li key={c.key} className={d ? 'is-dead' : ''}>
                          <small>{c.name}</small>
                          <span>
                            {pick?.name || '—'}
                            {pick?.name && (d ? ` ✝ ${d.age}` : pick.age !== null ? ` (${pick.age})` : '')}
                          </span>
                          {d && <strong>+{necroPoints(d.age)}</strong>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
        {rows.length === 0 && <p className="hint">Todavía no hay participantes.</p>}
      </section>

      <button type="button" className="link" onClick={() => setFull((v) => !v)}>
        {full ? 'Ocultar la planilla completa' : 'Ver la planilla completa'}
      </button>
      {full && (
        <div className="necro-table-wrap card">
          <table className="necro-table">
            <thead>
              <tr>
                <th />
                {game.participants.map((p) => (
                  <th key={p.key}>{p.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {game.categories.map((c) => (
                <tr key={c.key}>
                  <th>{c.name}</th>
                  {game.participants.map((p) => {
                    const pick = game.picks[p.key]?.[c.key];
                    const d = pick?.name ? dead.get(necroKey(pick.name)) : undefined;
                    return (
                      <td key={p.key} className={d ? 'is-dead' : ''}>
                        {pick?.name || ''}
                        {pick?.name && pick.age !== null && !d && <small> {pick.age}</small>}
                        {d && <small> ✝{d.age}</small>}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="necro-total">
                <th>Puntos</th>
                {game.participants.map((p) => (
                  <td key={p.key}>{rows.find((r) => r.participant.key === p.key)?.points ?? 0}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ---------------- mi ficha (o cualquiera, si sos admin) ---------------- */

function MyPicks({ data, onData }: { data: NecroResponse; onData: (d: NecroResponse) => void }) {
  const { game, me } = data;
  const [editKey, setEditKey] = useState<string | null>(me.participantKey);
  const [joinKey, setJoinKey] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editKey && me.participantKey) setEditKey(me.participantKey);
  }, [me.participantKey, editKey]);

  const join = async (participantKey?: string) => {
    setBusy(true);
    setError(null);
    try {
      onData(await api<NecroResponse>('/necro/join', { method: 'POST', body: participantKey ? { participantKey } : {} }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const free = game.participants.filter((p) => !p.userId);

  if (!me.participantKey && !me.isAdmin) {
    return (
      <section className="card">
        <h2>Sumate al juego</h2>
        {free.length > 0 && (
          <>
            <p className="hint">Si ya estabas en la planilla, elegí tu nombre: tu ficha queda a tu cargo.</p>
            <div className="chips">
              {free.map((p) => (
                <button key={p.key} type="button" className={`chip-btn${joinKey === p.key ? ' is-on' : ''}`} onClick={() => setJoinKey(p.key)}>
                  {p.name}
                </button>
              ))}
            </div>
            <button type="button" className="btn-primary" disabled={busy || !joinKey} onClick={() => void join(joinKey)}>
              Soy {free.find((p) => p.key === joinKey)?.name ?? '…'}
            </button>
          </>
        )}
        {!game.locked && (
          <button type="button" className="btn-quiet" disabled={busy} onClick={() => void join()}>
            {free.length ? 'No estoy en la lista: crear mi ficha' : 'Crear mi ficha'}
          </button>
        )}
        {error && <p className="form-error">{error}</p>}
      </section>
    );
  }

  const participant = game.participants.find((p) => p.key === editKey) ?? null;
  const canEdit = me.isAdmin || (!!participant && participant.key === me.participantKey && !game.locked);

  return (
    <>
      {me.isAdmin && (
        <section className="card">
          <p className="hint">Como admin podés cargar o corregir cualquier ficha.</p>
          <div className="chips">
            {game.participants.map((p) => (
              <button key={p.key} type="button" className={`chip-btn${editKey === p.key ? ' is-on' : ''}`} onClick={() => setEditKey(p.key)}>
                {p.name}
                {p.key === me.participantKey ? ' (vos)' : ''}
              </button>
            ))}
          </div>
          {!me.participantKey && (
            <button type="button" className="link" onClick={() => void join(joinKey || undefined)}>
              Jugar yo también
            </button>
          )}
        </section>
      )}
      {participant && <PicksForm key={participant.key} game={game} participantKey={participant.key} canEdit={canEdit} onData={onData} />}
      {!participant && <p className="hint">Elegí una ficha.</p>}
      {error && <p className="form-error">{error}</p>}
    </>
  );
}

function PicksForm({ game, participantKey, canEdit, onData }: { game: NecroGame; participantKey: string; canEdit: boolean; onData: (d: NecroResponse) => void }) {
  const initial = game.picks[participantKey] ?? {};
  const [values, setValues] = useState<Record<string, { name: string; age: string }>>(() =>
    Object.fromEntries(game.categories.map((c) => [c.key, { name: initial[c.key]?.name ?? '', age: initial[c.key]?.age != null ? String(initial[c.key]!.age) : '' }])),
  );
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const people = useMemo(() => necroPickedPeople(game), [game]);
  const dead = useMemo(() => new Map(game.deceased.map((d) => [d.key, d])), [game.deceased]);

  const set = (k: string, field: 'name' | 'age', v: string) => {
    setMsg(null);
    setValues((x) => ({ ...x, [k]: { ...x[k]!, [field]: field === 'age' ? v.replace(/\D/g, '').slice(0, 3) : v } }));
  };

  // Si escribe un famoso que ya eligió otro, completa la edad sola
  const fillAge = (k: string) => {
    const v = values[k];
    if (!v?.name.trim() || v.age) return;
    const known = people.find((p) => p.key === necroKey(v.name));
    if (known?.age != null) set(k, 'age', String(known.age));
  };

  const missingAge = game.categories.filter((c) => values[c.key]?.name.trim() && !values[c.key]?.age);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const picks: Record<string, NecroPick> = {};
    for (const c of game.categories) {
      const v = values[c.key];
      if (!v) continue;
      const age = v.age ? Math.min(130, Number(v.age)) : null;
      picks[c.key] = { name: v.name.trim(), age };
    }
    try {
      onData(await api<NecroResponse>(`/necro/picks/${participantKey}`, { method: 'PUT', body: picks }));
      setMsg({ ok: true, text: 'Guardado.' });
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>{game.participants.find((p) => p.key === participantKey)?.name}</h2>
      {!canEdit && <p className="hint">{game.locked ? 'Las elecciones están cerradas: ya no se pueden cambiar.' : 'Solo mirando.'}</p>}
      <datalist id="necro-people">
        {people.map((p) => (
          <option key={p.key} value={p.name} />
        ))}
      </datalist>
      <div className="necro-form">
        {game.categories.map((c) => {
          const v = values[c.key]!;
          const d = v.name.trim() ? dead.get(necroKey(v.name)) : undefined;
          return (
            <div key={c.key} className={`necro-field${d ? ' is-dead' : ''}`}>
              <span className="necro-cat">
                {c.name}
                {c.hint && <small> ({c.hint})</small>}
              </span>
              <div className="necro-inputs">
                <input
                  value={v.name}
                  list="necro-people"
                  maxLength={60}
                  placeholder="Famoso"
                  disabled={!canEdit}
                  onChange={(e) => set(c.key, 'name', e.target.value)}
                  onBlur={() => fillAge(c.key)}
                  aria-label={`${c.name}: famoso`}
                />
                <input
                  value={v.age}
                  inputMode="numeric"
                  placeholder="Edad"
                  disabled={!canEdit}
                  onChange={(e) => set(c.key, 'age', e.target.value)}
                  aria-label={`${c.name}: edad`}
                />
              </div>
              {d && (
                <small className="necro-dead-note">
                  ✝ Falleció a los {d.age}: +{necroPoints(d.age)} puntos
                </small>
              )}
            </div>
          );
        })}
      </div>
      {canEdit && (
        <>
          {missingAge.length > 0 && <p className="hint">Falta la edad de {missingAge.map((c) => c.name).join(', ')}.</p>}
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Guardando…' : 'Guardar mi ficha'}
          </button>
        </>
      )}
      {msg && <p className={msg.ok ? 'hint' : 'form-error'}>{msg.text}</p>}
    </section>
  );
}

/* ---------------- fallecidos ---------------- */

function Deaths({ data, onData }: { data: NecroResponse; onData: (d: NecroResponse) => void }) {
  const { game, me } = data;
  const people = useMemo(() => necroPickedPeople(game), [game]);
  const deadKeys = new Set(game.deceased.map((d) => d.key));
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const canMark = me.isAdmin || !!me.participantKey;
  const known = people.find((p) => p.key === necroKey(name));

  const choose = (n: string, a: number | null) => {
    setName(n);
    setAge(a !== null ? String(a) : '');
    setError(null);
  };

  const mark = async () => {
    if (!name.trim() || !age) return;
    setBusy(true);
    setError(null);
    try {
      onData(await api<NecroResponse>('/necro/deaths', { method: 'POST', body: { name: known?.name ?? name.trim(), age: Number(age), date: localDate() } }));
      setName('');
      setAge('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const unmark = async (key: string) => {
    if (confirm !== key) return setConfirm(key);
    setBusy(true);
    try {
      onData(await api<NecroResponse>(`/necro/deaths/${encodeURIComponent(key)}`, { method: 'DELETE' }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const whoPicked = (key: string) =>
    game.participants.filter((p) => game.categories.some((c) => necroKey(game.picks[p.key]?.[c.key]?.name ?? '') === key)).map((p) => p.name);

  return (
    <>
      {canMark && (
        <section className="card">
          <h2>Marcar un fallecido</h2>
          <input value={name} list="necro-alive" maxLength={60} placeholder="¿Quién?" onChange={(e) => choose(e.target.value, people.find((p) => p.key === necroKey(e.target.value))?.age ?? null)} />
          <datalist id="necro-alive">
            {people
              .filter((p) => !deadKeys.has(p.key))
              .map((p) => (
                <option key={p.key} value={p.name} />
              ))}
          </datalist>
          <label className="field">
            <span>Edad al fallecer</span>
            <input value={age} inputMode="numeric" placeholder="Edad" onChange={(e) => setAge(e.target.value.replace(/\D/g, '').slice(0, 3))} />
          </label>
          {name.trim() && age && (
            <p className="hint">
              {known ? `Lo eligieron: ${whoPicked(known.key).join(', ')}. ` : 'Nadie lo eligió, no suma puntos. '}
              Suma {necroPoints(Number(age))} puntos{known ? ' a cada uno' : ''}.
            </p>
          )}
          <button type="button" className="btn-primary" disabled={busy || !name.trim() || !age} onClick={() => void mark()}>
            ✝ Marcar
          </button>
          {error && <p className="form-error">{error}</p>}
        </section>
      )}

      <section className="card">
        <h2>Fallecidos</h2>
        {game.deceased.length === 0 && <p className="hint">Por ahora, ninguno.</p>}
        <ul className="plain-list">
          {[...game.deceased].reverse().map((d) => {
            const who = whoPicked(d.key);
            return (
              <li key={d.key} className="necro-dead-row">
                <span className="mov-text">
                  <strong>✝ {d.name}</strong>
                  <small>
                    {d.age} años · +{necroPoints(d.age)} · {who.length ? who.join(', ') : 'nadie lo tenía'}
                  </small>
                </span>
                {me.isAdmin && (
                  <button type="button" className="link" disabled={busy} onClick={() => void unmark(d.key)}>
                    {confirm === d.key ? '¿Quitar?' : 'Quitar'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card">
        <h2>Los más elegidos</h2>
        <ul className="plain-list">
          {[...people]
            .filter((p) => !deadKeys.has(p.key) && p.count > 1)
            .sort((a, b) => b.count - a.count)
            .slice(0, 10)
            .map((p) => (
              <li key={p.key} className="necro-dead-row">
                <span className="mov-text">
                  <strong>{p.name}</strong>
                  <small>
                    {p.count} fichas{p.age !== null ? ` · ${p.age} años` : ''}
                  </small>
                </span>
              </li>
            ))}
        </ul>
      </section>
    </>
  );
}

/* ---------------- ajustes (admin) ---------------- */

function Admin({ game, onData }: { game: NecroGame; onData: (d: NecroResponse) => void }) {
  const [name, setName] = useState(game.name);
  const [locked, setLocked] = useState(game.locked);
  const [cats, setCats] = useState<NecroCategory[]>(game.categories);
  const [newPlayer, setNewPlayer] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const run = async (fn: () => Promise<NecroResponse>, ok?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      onData(await fn());
      if (ok) setMsg({ ok: true, text: ok });
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const keyFor = (n: string) => {
    const base = necroKey(n).replace(/ /g, '-').slice(0, 30) || 'cat';
    let k = base;
    for (let i = 2; cats.some((c) => c.key === k); i++) k = `${base}-${i}`;
    return k;
  };

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= cats.length) return;
    const next = [...cats];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setCats(next);
  };

  const saveSettings = () =>
    run(
      () => api('/necro/settings', { method: 'PUT', body: { name: name.trim() || 'Necroprode Pobreza', locked, categories: cats.filter((c) => c.name.trim()) } }),
      'Guardado.',
    );

  return (
    <>
      <section className="card">
        <h2>Juego</h2>
        <label className="field">
          <span>Nombre</span>
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="toggle-row">
          <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
          <span>Cerrar las elecciones (nadie puede cambiar su ficha; vos sí)</span>
        </label>
      </section>

      <section className="card">
        <h2>Categorías</h2>
        <p className="hint">Si borrás una categoría, sus elecciones dejan de contar.</p>
        <div className="necro-cats">
          {cats.map((c, i) => (
            <div key={c.key} className="necro-cat-edit">
              <input value={c.name} maxLength={50} onChange={(e) => setCats(cats.map((x) => (x.key === c.key ? { ...x, name: e.target.value } : x)))} />
              <input
                value={c.hint}
                maxLength={60}
                placeholder="Aclaración (opcional)"
                onChange={(e) => setCats(cats.map((x) => (x.key === c.key ? { ...x, hint: e.target.value } : x)))}
              />
              <div className="necro-cat-actions">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Subir">
                  ↑
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === cats.length - 1} aria-label="Bajar">
                  ↓
                </button>
                <button type="button" onClick={() => setCats(cats.filter((x) => x.key !== c.key))} disabled={cats.length <= 1} aria-label="Borrar">
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="btn-quiet" onClick={() => setCats([...cats, { key: keyFor('Nueva categoría ' + (cats.length + 1)), name: 'Nueva categoría', hint: '' }])}>
          + Agregar categoría
        </button>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void saveSettings()}>
          Guardar juego y categorías
        </button>
        {msg && <p className={msg.ok ? 'hint' : 'form-error'}>{msg.text}</p>}
      </section>

      <section className="card">
        <h2>Participantes</h2>
        <p className="hint">Para que tus amigos entren, creales una cuenta "Solo Necroprode" en Administrar usuarios. Al entrar, cada uno elige su nombre de la lista.</p>
        <Link to="/admin" className="btn-quiet as-btn">
          Administrar usuarios
        </Link>
        <ul className="plain-list">
          {game.participants.map((p) => (
            <li key={p.key} className="necro-dead-row">
              <span className="mov-text">
                <strong>{p.name}</strong>
                <small>{p.userId ? 'Con cuenta' : 'Sin cuenta (la cargás vos)'}</small>
              </span>
              <span className="necro-cat-actions">
                {p.userId && (
                  <button type="button" disabled={busy} onClick={() => void run(() => api(`/necro/participants/${p.key}`, { method: 'PATCH', body: { unlink: true } }))}>
                    Desvincular
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => (confirmDel === p.key ? void run(() => api(`/necro/participants/${p.key}`, { method: 'DELETE' })) : setConfirmDel(p.key))}
                >
                  {confirmDel === p.key ? '¿Borrar?' : '✕'}
                </button>
              </span>
            </li>
          ))}
        </ul>
        <div className="quick-row two">
          <input value={newPlayer} maxLength={30} placeholder="Nombre" onChange={(e) => setNewPlayer(e.target.value)} />
          <button
            type="button"
            className="btn-quiet"
            disabled={busy || !newPlayer.trim()}
            onClick={() => void run(async () => (setNewPlayer(''), api<NecroResponse>('/necro/participants', { method: 'POST', body: { name: newPlayer.trim() } })))}
          >
            Agregar
          </button>
        </div>
      </section>
    </>
  );
}
