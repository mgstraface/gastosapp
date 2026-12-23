import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  localDate,
  necroInSeason,
  necroIsClosed,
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
  /** Antes del cierre, las fichas ajenas no vienen (solo cuántas categorías completó cada uno) */
  hidden: boolean;
  progress: Record<string, number>;
  me: { participantKey: string | null; isAdmin: boolean };
}

type Tab = 'club' | 'ficha' | 'tabla' | 'muertos' | 'reglas' | 'ajustes';

/* ---------- fechas en castellano ---------- */
const shortDate = (d: string) => {
  const [y, m, day] = d.split('-');
  return `${day}.${m}.${y!.slice(2)}`;
};
const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
const closeLabel = (iso: string) =>
  `${new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' })} a las ${new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' })}`;
const seasonYear = (g: NecroGame) => g.seasonStart?.slice(0, 4) ?? g.seasonEnd?.slice(0, 4) ?? String(new Date().getFullYear());

/** Necroprode: elegís famosos por categoría; si fallecen dentro de la temporada, sumás 100 − la edad. */
export function NecroScreen({ standalone = false }: { standalone?: boolean }) {
  const [data, setData] = useState<NecroResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('club');
  const [showPwd, setShowPwd] = useState(false);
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

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab]);

  if (!data) {
    return (
      <div className={`nx${standalone ? ' nx-standalone' : ''}`}>
        <div className="nx-wrap nx-loading">
          <p>{error ?? 'Cavando…'}</p>
          {error && (
            <button type="button" className="nx-btn" onClick={() => void load()}>
              Probar de nuevo
            </button>
          )}
        </div>
      </div>
    );
  }

  const { game, me } = data;
  const closed = necroIsClosed(game);
  const year = seasonYear(game);
  const tabs: [Tab, string][] = [
    ['club', 'El club'],
    ['ficha', 'Mi ficha'],
    ['tabla', 'Posiciones'],
    ['muertos', 'Fallecidos'],
    ['reglas', 'Reglas'],
    ...(me.isAdmin ? ([['ajustes', 'Ajustes']] as [Tab, string][]) : []),
  ];

  return (
    <div className={`nx${standalone ? ' nx-standalone' : ''}`}>
      <div className="nx-ribbon" aria-hidden="true">
        <div className="nx-ribbon-track">
          {[0, 1].map((i) => (
            <span key={i}>
              {game.name.toUpperCase()} <i>✳</i> TEMPORADA {year}
              {game.seasonStart && game.seasonEnd ? ` · DEL ${shortDate(game.seasonStart)} AL ${shortDate(game.seasonEnd)}` : ''} <i>✳</i> SE JUEGA POR EL HONOR Y
              NADA MÁS <i>✳</i>
            </span>
          ))}
        </div>
      </div>

      <header className="nx-head">
        <div className="nx-wrap nx-head-in">
          <button type="button" className="nx-logo" onClick={() => setTab('club')}>
            <Skull /> <span>{game.name}</span>
          </button>
          <nav className="nx-nav" aria-label="Secciones">
            {tabs.map(([k, label]) => (
              <button key={k} type="button" className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </nav>
          {standalone && (
            <button type="button" className="nx-btn-ghost nx-out" onClick={() => void logout()}>
              Salir <span aria-hidden="true">↗</span>
            </button>
          )}
        </div>
      </header>

      {error && <p className="nx-wrap nx-error">{error}</p>}

      <main className="nx-wrap nx-main">
        {tab === 'club' && <Club data={data} closed={closed} go={setTab} />}
        {tab === 'ficha' && <MyPicks data={data} onData={setData} closed={closed} />}
        {tab === 'tabla' && <Standings data={data} />}
        {tab === 'muertos' && <Deaths data={data} onData={setData} />}
        {tab === 'reglas' && <Rules game={game} />}
        {tab === 'ajustes' && me.isAdmin && <Admin game={game} onData={setData} />}
      </main>

      <footer className="nx-wrap nx-foot">
        <span>
          <Skull /> {game.name} · {year}
        </span>
        {standalone && (
          <span>
            {user?.displayName} ·{' '}
            <button type="button" className="nx-link small inline" onClick={() => setShowPwd((v) => !v)}>
              Cambiar contraseña
            </button>
          </span>
        )}
      </footer>
      {standalone && showPwd && <PasswordPanel onDone={() => setShowPwd(false)} />}
    </div>
  );
}

/** Cambiar la contraseña desde el Necroprode (las cuentas de amigos no ven la app de gastos). */
function PasswordPanel({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const valid = !!current && next.length >= 6 && next === repeat;

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api('/auth/password', { method: 'PUT', body: { current, next } });
      setMsg({ ok: true, text: 'Listo, contraseña cambiada.' });
      setCurrent('');
      setNext('');
      setRepeat('');
      setTimeout(onDone, 1500);
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-wrap nx-pwd">
      <div className="nx-panel">
        <h2 className="nx-h2">Cambiar contraseña</h2>
        <label className="nx-field">
          <span>Contraseña actual</span>
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <div className="nx-two">
          <label className="nx-field">
            <span>Nueva (mínimo 6)</span>
            <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </label>
          <label className="nx-field">
            <span>Repetila</span>
            <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          </label>
        </div>
        {repeat && next !== repeat && <p className="nx-error">No coinciden.</p>}
        <button type="button" className="nx-btn" disabled={busy || !valid} onClick={() => void save()}>
          {busy ? 'Guardando…' : 'Cambiar contraseña'}
        </button>
        {msg && <p className={msg.ok ? 'nx-ok' : 'nx-error'}>{msg.text}</p>}
      </div>
    </div>
  );
}

function Skull() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" className="nx-skull">
      <path
        d="M12 2.5c-4.7 0-8 3.2-8 7.6 0 2.4 1 4.2 2.6 5.3v2.4c0 .8.6 1.4 1.4 1.4h.8v1.6h1.6v-1.6h1.2v1.6h1.6v-1.6h.8c.8 0 1.4-.6 1.4-1.4v-2.4c1.6-1.1 2.6-2.9 2.6-5.3 0-4.4-3.3-7.6-8-7.6z"
        fill="currentColor"
      />
      <circle cx="8.8" cy="10.6" r="2" fill="var(--nx-bg)" />
      <circle cx="15.2" cy="10.6" r="2" fill="var(--nx-bg)" />
      <path d="M12 12.8l-1.1 2h2.2z" fill="var(--nx-bg)" />
    </svg>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="nx-eyebrow">{children}</p>;
}

/* ---------------- portada ---------------- */

function Club({ data, closed, go }: { data: NecroResponse; closed: boolean; go: (t: Tab) => void }) {
  const { game, me } = data;
  const year = seasonYear(game);
  const rows = useMemo(() => necroStandings(game), [game]);
  const leader = rows[0] && rows[0].points > 0 ? rows[0] : null;
  const counted = game.deceased.filter((d) => necroInSeason(game, d.date)).length;

  return (
    <>
      <section className="nx-hero">
        <div className="nx-hero-copy">
          <Eyebrow>
            Temporada {year} · {closed ? 'inscripciones cerradas' : 'inscripciones abiertas'}
          </Eyebrow>
          <h1 className="nx-display">
            Nadie es eterno.
            <br />
            Algunos,
            <br />
            <em>ni siquiera {year}.</em>
          </h1>
          <p className="nx-lead">
            Un famoso por categoría, una temporada entera y un grupo de amigos con poco que hacer. Si el tuyo se despide, sumás cien menos su edad.
          </p>
          <div className="nx-cta">
            <button type="button" className="nx-btn" onClick={() => go('ficha')}>
              {closed ? 'Ver mi ficha' : me.participantKey ? 'Editar mi ficha' : 'Armar mi ficha'} <span aria-hidden="true">+</span>
            </button>
            <button type="button" className="nx-link" onClick={() => go('reglas')}>
              Leé las reglas antes de que sea tarde
            </button>
          </div>
          <p className="nx-fine">
            {game.closesAt ? (closed ? `Cerró el ${closeLabel(game.closesAt)}.` : `Se puede cambiar hasta el ${closeLabel(game.closesAt)}.`) : 'Sin fecha de cierre todavía.'} Sin plata de
            por medio.
          </p>
        </div>

        <div className="nx-hero-art" aria-hidden="true">
          <div className="nx-orbit" />
          <div className="nx-orbit nx-orbit-2" />
          <span className="nx-spark nx-spark-1">✳</span>
          <span className="nx-spark nx-spark-2">✦</span>
          <div className="nx-stone">
            <span className="nx-cross">✝</span>
            <span className="nx-stone-rule" />
            <strong>
              QEPD
              <br />
              TU FAVORITO
            </strong>
            <small>Pronóstico en reserva</small>
            <span className="nx-stone-star">✳</span>
            <span className="nx-stone-year">{year}</span>
          </div>
          <div className="nx-ticket">
            <small>Cierra</small>
            <strong>{game.closesAt ? shortDate(game.closesAt.slice(0, 10)) : '—'}</strong>
            <span>o cuando el destino quiera</span>
          </div>
          <p className="nx-art-caption">Todavía estamos a tiempo.</p>
        </div>
      </section>

      <div className="nx-band" aria-hidden="true">
        <span>El que avisa no es traidor</span>
        <i>✳</i>
        <span>Elegí con la cabeza fría</span>
        <i>✳</i>
        <span>Que no te agarre de sorpresa</span>
      </div>

      <section className="nx-stats">
        <div>
          <small>Participantes</small>
          <strong>{game.participants.length}</strong>
        </div>
        <div>
          <small>Categorías</small>
          <strong>{game.categories.length}</strong>
        </div>
        <div>
          <small>Fallecidos que suman</small>
          <strong>{counted}</strong>
        </div>
        <div>
          <small>Puntero</small>
          <strong className="nx-lime">{leader ? `${leader.participant.name} · ${leader.points}` : '—'}</strong>
        </div>
      </section>

      <Sheet data={data} go={go} />
    </>
  );
}

/** La planilla completa: categorías en filas, participantes en columnas (ordenados por puntos). */
function Sheet({ data, go }: { data: NecroResponse; go: (t: Tab) => void }) {
  const { game, hidden, progress } = data;
  const myKey = data.me.participantKey;
  const rows = useMemo(() => necroStandings(game), [game]);
  const dead = useMemo(() => new Map(game.deceased.filter((d) => necroInSeason(game, d.date)).map((d) => [d.key, d])), [game]);
  if (rows.length === 0) return null;
  return (
    <section className="nx-section">
      <div className="nx-sheet-head">
        <div>
          <Eyebrow>La planilla</Eyebrow>
          <h2 className="nx-title nx-title-sm">
            Todos contra
            <br />
            <em>la parca.</em>
          </h2>
        </div>
        <button type="button" className="nx-link" onClick={() => go('tabla')}>
          Ver posiciones
        </button>
      </div>
      <div className="nx-sheet-wrap">
        <table className="nx-sheet">
          <thead>
            <tr>
              <th className="nx-sheet-corner">Categoría</th>
              {rows.map((r) => (
                <th key={r.participant.key} className={r.participant.key === myKey ? 'is-me' : ''}>
                  <span className="nx-sheet-pos">{r.position}°</span> {r.participant.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {game.categories.map((c) => (
              <tr key={c.key}>
                <th>
                  <span aria-hidden="true">{catIcon(c)}</span> {c.name}
                </th>
                {rows.map((r) => {
                  if (!(r.participant.key in game.picks) && hidden) {
                    return (
                      <td key={r.participant.key} className="is-hidden" title="Se ve después del cierre">
                        🔒
                      </td>
                    );
                  }
                  const pick = game.picks[r.participant.key]?.[c.key];
                  const d = pick?.name ? dead.get(necroKey(pick.name)) : undefined;
                  return (
                    <td key={r.participant.key} className={d ? 'is-dead' : pick?.name ? '' : 'is-empty'}>
                      {pick?.name || '—'}
                      {pick?.name && (d ? <small> ✝{d.age} · +{necroPoints(d.age)}</small> : pick.age != null && <small> {pick.age}</small>)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            {hidden && (
              <tr className="nx-sheet-progress">
                <th>Cargó</th>
                {rows.map((r) => (
                  <td key={r.participant.key}>
                    {progress[r.participant.key] ?? 0} / {game.categories.length}
                  </td>
                ))}
              </tr>
            )}
            <tr>
              <th>Puntos</th>
              {rows.map((r) => (
                <td key={r.participant.key} className={r.points > 0 ? 'has' : ''}>
                  {r.points}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="nx-fine">
        {hidden
          ? `🔒 Las fichas de los demás se destapan al cierre${game.closesAt ? `, el ${closeLabel(game.closesAt)}` : ''}. Hasta entonces solo se ve cuántas categorías cargó cada uno.`
          : 'En rojo, los que ya se fueron (con la edad y los puntos). Deslizá de costado para ver a todos.'}
      </p>
    </section>
  );
}

/* ---------------- posiciones ---------------- */

function Standings({ data }: { data: NecroResponse }) {
  const { game, hidden, progress } = data;
  const myKey = data.me.participantKey;
  const rows = useMemo(() => necroStandings(game), [game]);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const dead = useMemo(() => new Map(game.deceased.filter((d) => necroInSeason(game, d.date)).map((d) => [d.key, d])), [game]);
  const shown = rows.filter((r) => necroKey(r.participant.name).includes(necroKey(query)));
  const end = game.seasonEnd;

  return (
    <section className="nx-section">
      <Eyebrow>Todavía en carrera</Eyebrow>
      <h1 className="nx-title">
        La tabla
        <br />
        <em>de los vivos.</em>
      </h1>
      <p className="nx-meta">
        <span>{game.participants.length} participantes</span>
        <span>100 − edad por acierto</span>
        {end && <span>Termina · {shortDate(end)}</span>}
      </p>
      <p className="nx-muted">
        {hidden
          ? '🔒 Hasta el cierre cada uno ve solo su ficha. Después se destapan todas.'
          : 'Tocá un participante para ver a quién eligió en cada categoría.'}
      </p>

      <label className="nx-field nx-search">
        <span>Buscar participante</span>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Escribí un nombre…" />
      </label>

      <div className="nx-table">
        <div className="nx-tr nx-th">
          <span>Puesto</span>
          <span>Participante</span>
          <span>Aciertos</span>
          <span>Puntos</span>
        </div>
        {shown.map((r) => {
          const isOpen = open === r.participant.key;
          const hits = Object.keys(r.hits).length;
          return (
            <div key={r.participant.key} className={`nx-row${r.participant.key === myKey ? ' is-me' : ''}`}>
              <div className="nx-tr">
                <span className="nx-pos">{r.position}</span>
                <span>
                  <strong>{r.participant.name}</strong>
                  <button type="button" className="nx-link small" onClick={() => setOpen(isOpen ? null : r.participant.key)}>
                    {isOpen ? 'Ocultar ficha' : 'Ver ficha'}
                  </button>
                </span>
                <span>
                  {hits} / {game.categories.length}
                </span>
                <span className="nx-pts">{r.points}</span>
              </div>
              {isOpen && hidden && !(r.participant.key in game.picks) && (
                <p className="nx-muted nx-pad nx-locked">
                  🔒 Su ficha se ve después del cierre{game.closesAt ? ` (${closeLabel(game.closesAt)})` : ''}. Por ahora cargó {progress[r.participant.key] ?? 0} de{' '}
                  {game.categories.length} categorías.
                </p>
              )}
              {isOpen && (!hidden || r.participant.key in game.picks) && (
                <div className="nx-cards">
                  {game.categories.map((c) => {
                    const pick = game.picks[r.participant.key]?.[c.key];
                    const d = pick?.name ? dead.get(necroKey(pick.name)) : undefined;
                    return (
                      <div key={c.key} className={`nx-card${d ? ' is-dead' : ''}`}>
                        <small className="nx-card-cat">
                          <span aria-hidden="true">{catIcon(c)}</span> {c.name}
                        </small>
                        <strong>{pick?.name || '—'}</strong>
                        <span>{d ? `✝ a los ${d.age} · +${necroPoints(d.age)}` : pick?.age != null ? `${pick.age} años` : 'Sin acierto todavía'}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {shown.length === 0 && <p className="nx-muted nx-pad">{rows.length ? 'Nadie con ese nombre.' : 'Todavía no hay participantes.'}</p>}
      </div>
    </section>
  );
}

/** Ícono por categoría según el nombre (sirve también para las que se creen después). */
function catIcon(c: NecroCategory): string {
  const n = necroKey(c.name);
  if (n.includes('bonus')) return '★';
  if (n.includes('tecnico') || n.includes('dt')) return '📋';
  if (n.includes('futbol')) return '⚽';
  if (n.includes('deport')) return '🏅';
  if (n.includes('polit')) return '🏛';
  if (n.includes('music') || n.includes('cantante')) return '♪';
  if (n.includes('cine') || n.includes('actor') || n.includes('tv')) return '🎬';
  if (n.includes('argentin')) return '🧉';
  if (n.includes('internacional')) return '🌎';
  return '✳';
}

/* ---------------- mi ficha (o cualquiera, si sos admin) ---------------- */

function MyPicks({ data, onData, closed }: { data: NecroResponse; onData: (d: NecroResponse) => void; closed: boolean }) {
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
      <section className="nx-section">
        <Eyebrow>Inscripción</Eyebrow>
        <h1 className="nx-title">
          Sumate
          <br />
          <em>al velorio.</em>
        </h1>
        {free.length > 0 && (
          <div className="nx-panel">
            <p className="nx-muted">Si el admin ya te cargó, elegí tu nombre: esa ficha queda a tu cargo.</p>
            <div className="nx-chips">
              {free.map((p) => (
                <button key={p.key} type="button" className={`nx-chip${joinKey === p.key ? ' is-on' : ''}`} onClick={() => setJoinKey(p.key)}>
                  {p.name}
                </button>
              ))}
            </div>
            <button type="button" className="nx-btn" disabled={busy || !joinKey} onClick={() => void join(joinKey)}>
              Soy {free.find((p) => p.key === joinKey)?.name ?? '…'}
            </button>
          </div>
        )}
        {!closed ? (
          <button type="button" className={free.length ? 'nx-btn-ghost' : 'nx-btn'} disabled={busy} onClick={() => void join()}>
            {free.length ? 'No estoy en la lista: crear mi ficha' : 'Crear mi ficha'} <span aria-hidden="true">+</span>
          </button>
        ) : (
          <p className="nx-muted">Las inscripciones cerraron. Pedile al admin que te sume.</p>
        )}
        {error && <p className="nx-error">{error}</p>}
      </section>
    );
  }

  const participant = game.participants.find((p) => p.key === editKey) ?? null;
  const canEdit = me.isAdmin || (!!participant && participant.key === me.participantKey && !closed);

  return (
    <section className="nx-section">
      <Eyebrow>{closed ? 'Fichas cerradas' : game.closesAt ? `Cambios hasta el ${closeLabel(game.closesAt)}` : 'Tu pronóstico'}</Eyebrow>
      <h1 className="nx-title">
        Tu ficha,
        <br />
        <em>tu conciencia.</em>
      </h1>
      {me.isAdmin && (
        <div className="nx-panel">
          <p className="nx-muted">Como admin podés cargar o corregir cualquier ficha.</p>
          <div className="nx-chips">
            {game.participants.map((p) => (
              <button key={p.key} type="button" className={`nx-chip${editKey === p.key ? ' is-on' : ''}`} onClick={() => setEditKey(p.key)}>
                {p.name}
                {p.key === me.participantKey ? ' (vos)' : ''}
              </button>
            ))}
          </div>
          {!me.participantKey && (
            <button type="button" className="nx-link" onClick={() => void join(joinKey || undefined)}>
              Jugar yo también
            </button>
          )}
        </div>
      )}
      {participant ? (
        <PicksForm key={participant.key} game={game} participantKey={participant.key} canEdit={canEdit} closed={closed} onData={onData} />
      ) : (
        <p className="nx-muted">Elegí una ficha.</p>
      )}
      {error && <p className="nx-error">{error}</p>}
    </section>
  );
}

function PicksForm({
  game,
  participantKey,
  canEdit,
  closed,
  onData,
}: {
  game: NecroGame;
  participantKey: string;
  canEdit: boolean;
  closed: boolean;
  onData: (d: NecroResponse) => void;
}) {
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
  const alreadyDead = game.categories.filter((c) => {
    const v = values[c.key];
    const d = v?.name.trim() ? dead.get(necroKey(v.name)) : undefined;
    return d && !necroInSeason(game, d.date);
  });

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const picks: Record<string, NecroPick> = {};
    for (const c of game.categories) {
      const v = values[c.key];
      if (!v) continue;
      picks[c.key] = { name: v.name.trim(), age: v.age ? Math.min(130, Number(v.age)) : null };
    }
    try {
      onData(await api<NecroResponse>(`/necro/picks/${participantKey}`, { method: 'PUT', body: picks }));
      setMsg({ ok: true, text: 'Guardado. Que descansen… cuando les toque.' });
    } catch (err) {
      setMsg({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-panel">
      <h2 className="nx-h2">{game.participants.find((p) => p.key === participantKey)?.name}</h2>
      {!canEdit && <p className="nx-muted">{closed ? 'Las inscripciones cerraron: la ficha ya no se puede cambiar.' : 'Solo mirando.'}</p>}
      <datalist id="necro-people">
        {people.map((p) => (
          <option key={p.key} value={p.name} />
        ))}
      </datalist>
      <div className="nx-form">
        {game.categories.map((c) => {
          const v = values[c.key]!;
          const d = v.name.trim() ? dead.get(necroKey(v.name)) : undefined;
          const counts = d && necroInSeason(game, d.date);
          return (
            <div key={c.key} className={`nx-pick${counts ? ' is-dead' : ''}`}>
              <span className="nx-card-cat">
                <span aria-hidden="true">{catIcon(c)}</span> {c.name}
                {c.hint && <em> · {c.hint}</em>}
              </span>
              <div className="nx-pick-inputs">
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
                <input value={v.age} inputMode="numeric" placeholder="Edad" disabled={!canEdit} onChange={(e) => set(c.key, 'age', e.target.value)} aria-label={`${c.name}: edad`} />
              </div>
              {counts && <small className="nx-dead-note">✝ Falleció a los {d.age}: +{necroPoints(d.age)} puntos</small>}
              {d && !counts && <small className="nx-warn">Falleció fuera de la temporada: no suma. Elegí otro.</small>}
            </div>
          );
        })}
      </div>
      {canEdit && (
        <>
          {missingAge.length > 0 && <p className="nx-muted">Falta la edad de {missingAge.map((c) => c.name).join(', ')}.</p>}
          {alreadyDead.length > 0 && <p className="nx-warn">Hay elegidos que ya fallecieron antes de la temporada.</p>}
          <button type="button" className="nx-btn" disabled={busy} onClick={() => void save()}>
            {busy ? 'Guardando…' : 'Guardar mi ficha'} <span aria-hidden="true">+</span>
          </button>
        </>
      )}
      {msg && <p className={msg.ok ? 'nx-ok' : 'nx-error'}>{msg.text}</p>}
    </div>
  );
}

/* ---------------- fallecidos ---------------- */

function Deaths({ data, onData }: { data: NecroResponse; onData: (d: NecroResponse) => void }) {
  const { game, me } = data;
  const people = useMemo(() => necroPickedPeople(game), [game]);
  const deadKeys = new Set(game.deceased.map((d) => d.key));
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [date, setDate] = useState(localDate());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const canMark = me.isAdmin || !!me.participantKey;
  const known = people.find((p) => p.key === necroKey(name));
  const inSeason = necroInSeason(game, date);

  const mark = async () => {
    if (!name.trim() || !age) return;
    setBusy(true);
    setError(null);
    try {
      onData(await api<NecroResponse>('/necro/deaths', { method: 'POST', body: { name: known?.name ?? name.trim(), age: Number(age), date } }));
      setName('');
      setAge('');
      setDate(localDate());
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
    <section className="nx-section">
      <Eyebrow>Obituario</Eyebrow>
      <h1 className="nx-title">
        Los que
        <br />
        <em>ya se fueron.</em>
      </h1>

      <div className="nx-grid2">
        {canMark && (
          <div className="nx-panel">
            <h2 className="nx-h2">Marcar un fallecido</h2>
            <label className="nx-field">
              <span>¿Quién?</span>
              <input
                value={name}
                list="necro-alive"
                maxLength={60}
                placeholder="Nombre"
                onChange={(e) => {
                  setName(e.target.value);
                  const p = people.find((x) => x.key === necroKey(e.target.value));
                  if (p?.age != null) setAge(String(p.age));
                }}
              />
            </label>
            <datalist id="necro-alive">
              {people
                .filter((p) => !deadKeys.has(p.key))
                .map((p) => (
                  <option key={p.key} value={p.name} />
                ))}
            </datalist>
            <div className="nx-two">
              <label className="nx-field">
                <span>Edad al fallecer</span>
                <input value={age} inputMode="numeric" placeholder="Edad" onChange={(e) => setAge(e.target.value.replace(/\D/g, '').slice(0, 3))} />
              </label>
              <label className="nx-field">
                <span>Fecha</span>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
            </div>
            {name.trim() && age && (
              <p className="nx-muted">
                {!inSeason
                  ? 'Esa fecha está fuera de la temporada: queda registrado pero no suma.'
                  : known
                    ? `Lo eligieron: ${whoPicked(known.key).join(', ')}. Suma ${necroPoints(Number(age))} a cada uno.`
                    : 'Nadie lo eligió: no suma puntos.'}
              </p>
            )}
            <button type="button" className="nx-btn" disabled={busy || !name.trim() || !age} onClick={() => void mark()}>
              ✝ Marcar
            </button>
            <p className="nx-fine">Antes de marcar, chequeá que la noticia sea confirmada por un medio serio. Los rumores no suman.</p>
            {error && <p className="nx-error">{error}</p>}
          </div>
        )}

        <div className="nx-panel">
          <h2 className="nx-h2">Registro</h2>
          {game.deceased.length === 0 && <p className="nx-muted">Por ahora, ninguno. Paciencia.</p>}
          <ul className="nx-list">
            {[...game.deceased]
              .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
              .map((d) => {
                const who = whoPicked(d.key);
                const counts = necroInSeason(game, d.date);
                return (
                  <li key={d.key} className={counts ? '' : 'is-off'}>
                    <span>
                      <strong>✝ {d.name}</strong>
                      <small>
                        {d.age} años{d.date ? ` · ${longDate(d.date)}` : ''} · {counts ? `+${necroPoints(d.age)}` : 'fuera de temporada'} ·{' '}
                        {who.length ? who.join(', ') : 'nadie lo tenía'}
                      </small>
                    </span>
                    {me.isAdmin && (
                      <button type="button" className="nx-link small" disabled={busy} onClick={() => void unmark(d.key)}>
                        {confirm === d.key ? '¿Quitar?' : 'Quitar'}
                      </button>
                    )}
                  </li>
                );
              })}
          </ul>
        </div>
      </div>

      {!data.hidden && people.some((p) => !deadKeys.has(p.key) && p.count > 1) && (
        <div className="nx-panel">
          <h2 className="nx-h2">Los más buscados</h2>
          <ul className="nx-list">
            {[...people]
              .filter((p) => !deadKeys.has(p.key) && p.count > 1)
              .sort((a, b) => b.count - a.count)
              .slice(0, 10)
              .map((p) => (
                <li key={p.key}>
                  <span>
                    <strong>{p.name}</strong>
                    <small>
                      {p.count} fichas{p.age !== null ? ` · ${p.age} años` : ''}
                    </small>
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/* ---------------- reglas ---------------- */

function Rules({ game }: { game: NecroGame }) {
  const cats = game.categories.map((c) => c.name.toLowerCase()).join(', ');
  return (
    <section className="nx-section">
      <Eyebrow>La letra chica, en grande</Eyebrow>
      <h1 className="nx-title">
        Se juega con humor.
        <br />
        <em>Y con reglas.</em>
      </h1>
      <div className="nx-rules">
        <article>
          <h3>Cómo se juega</h3>
          <p>
            Cada uno elige una figura pública por categoría ({game.categories.length}: {cats}) y anota su edad. Tienen que estar vivas al cerrar las inscripciones. Si
            dos eligen al mismo, vale para los dos.
          </p>
        </article>
        <article>
          <h3>El reloj corre</h3>
          <p>
            {game.closesAt ? `Las fichas se pueden armar y cambiar hasta el ${closeLabel(game.closesAt)} (hora argentina). ` : 'El admin define hasta cuándo se pueden cambiar las fichas. '}
            {game.seasonStart && game.seasonEnd
              ? `Suman los fallecimientos entre el ${longDate(game.seasonStart)} y el ${longDate(game.seasonEnd)}.`
              : 'Suman los fallecimientos dentro de la temporada.'}{' '}
            Después del cierre, nadie toca nada.
          </p>
        </article>
        <article>
          <h3>Los puntos</h3>
          <p>Cada acierto suma cien menos la edad del fallecido. Acertar con un joven paga mucho; con un longevo, poco. Gana el que más tenga al final; los empates comparten puesto.</p>
        </article>
        <article>
          <h3>La verdad primero</h3>
          <p>Un fallecimiento se marca solo con noticia confirmada por un medio serio o un comunicado oficial. Los rumores no suman. El admin revisa y corrige lo que haga falta.</p>
        </article>
        <article>
          <h3>Humor negro, con límites</h3>
          <p>Solo figuras públicas adultas. Nada de desearle el mal a nadie ni de meterse con gente del entorno de cada uno. Es un juego entre amigos y así se queda.</p>
        </article>
        <article>
          <h3>Las fichas</h3>
          <p>
            Hasta el cierre, cada uno ve solo su ficha: nadie puede copiar a nadie. Al cerrar se destapan todas y desde ahí todos ven todo. Cada uno edita solo la
            suya, con su usuario y contraseña.
          </p>
        </article>
      </div>
    </section>
  );
}

/* ---------------- ajustes (admin) ---------------- */

/** "2026-12-31T23:59:00-03:00" ⇄ valores para los inputs de fecha y hora (siempre en hora argentina). */
const toLocalInputs = (iso: string | null) => {
  if (!iso) return { date: '', time: '23:59' };
  const d = new Date(Date.parse(iso) - 3 * 3600e3).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
};

function Admin({ game, onData }: { game: NecroGame; onData: (d: NecroResponse) => void }) {
  const [name, setName] = useState(game.name);
  const [locked, setLocked] = useState(game.locked);
  const [closeDate, setCloseDate] = useState(toLocalInputs(game.closesAt).date);
  const [closeTime, setCloseTime] = useState(toLocalInputs(game.closesAt).time);
  const [start, setStart] = useState(game.seasonStart ?? '');
  const [end, setEnd] = useState(game.seasonEnd ?? '');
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
      () =>
        api('/necro/settings', {
          method: 'PUT',
          body: {
            name: name.trim() || 'Necroprode Pobreza',
            locked,
            closesAt: closeDate ? `${closeDate}T${closeTime || '23:59'}:00-03:00` : null,
            seasonStart: start || null,
            seasonEnd: end || null,
            categories: cats.filter((c) => c.name.trim()),
          },
        }),
      'Guardado.',
    );

  return (
    <section className="nx-section">
      <Eyebrow>Solo para el admin</Eyebrow>
      <h1 className="nx-title">
        La funeraria
        <br />
        <em>por dentro.</em>
      </h1>

      <div className="nx-grid2">
        <div className="nx-panel">
          <h2 className="nx-h2">Juego y fechas</h2>
          <label className="nx-field">
            <span>Nombre</span>
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="nx-two">
            <label className="nx-field">
              <span>Cierre de inscripciones</span>
              <input type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
            </label>
            <label className="nx-field">
              <span>Hora</span>
              <input type="time" value={closeTime} onChange={(e) => setCloseTime(e.target.value)} />
            </label>
          </div>
          <div className="nx-two">
            <label className="nx-field">
              <span>Temporada desde</span>
              <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>
            <label className="nx-field">
              <span>Hasta</span>
              <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </div>
          <label className="nx-toggle">
            <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
            <span>Cerrar ya las fichas, sin esperar la fecha (vos podés seguir editando)</span>
          </label>
        </div>

        <div className="nx-panel">
          <h2 className="nx-h2">Categorías</h2>
          <p className="nx-muted">Si borrás una categoría, sus elecciones dejan de contar.</p>
          <div className="nx-cats">
            {cats.map((c, i) => (
              <div key={c.key} className="nx-cat-edit">
                <input value={c.name} maxLength={50} onChange={(e) => setCats(cats.map((x) => (x.key === c.key ? { ...x, name: e.target.value } : x)))} />
                <input
                  value={c.hint}
                  maxLength={60}
                  placeholder="Aclaración (opcional)"
                  onChange={(e) => setCats(cats.map((x) => (x.key === c.key ? { ...x, hint: e.target.value } : x)))}
                />
                <div className="nx-cat-actions">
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
          <button type="button" className="nx-btn-ghost" onClick={() => setCats([...cats, { key: keyFor('Nueva categoría ' + (cats.length + 1)), name: 'Nueva categoría', hint: '' }])}>
            + Agregar categoría
          </button>
        </div>
      </div>

      <button type="button" className="nx-btn" disabled={busy} onClick={() => void saveSettings()}>
        Guardar juego, fechas y categorías <span aria-hidden="true">+</span>
      </button>
      {msg && <p className={msg.ok ? 'nx-ok' : 'nx-error'}>{msg.text}</p>}

      <div className="nx-panel">
        <h2 className="nx-h2">Participantes</h2>
        <p className="nx-muted">Para que tus amigos entren, creales una cuenta "Solo Necroprode". Al entrar, cada uno elige su nombre de la lista o crea su ficha.</p>
        <Link to="/admin" className="nx-btn-ghost">
          Administrar usuarios <span aria-hidden="true">↗</span>
        </Link>
        <ul className="nx-list">
          {game.participants.map((p) => (
            <li key={p.key}>
              <span>
                <strong>{p.name}</strong>
                <small>{p.userId ? 'Con cuenta' : 'Sin cuenta (la cargás vos)'}</small>
              </span>
              <span className="nx-cat-actions">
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
        <div className="nx-pick-inputs wide">
          <input value={newPlayer} maxLength={30} placeholder="Nombre" onChange={(e) => setNewPlayer(e.target.value)} />
          <button
            type="button"
            className="nx-btn-ghost"
            disabled={busy || !newPlayer.trim()}
            onClick={() => void run(async () => (setNewPlayer(''), api<NecroResponse>('/necro/participants', { method: 'POST', body: { name: newPlayer.trim() } })))}
          >
            Agregar
          </button>
        </div>
      </div>
    </section>
  );
}
