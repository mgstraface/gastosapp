import { Router, type NextFunction, type Request, type Response } from 'express';
import mongoose, { Schema } from 'mongoose';
import {
  DEFAULT_NECRO_CATEGORIES,
  necroDeathSchema,
  necroIsClosed,
  necroKey,
  necroParticipantSchema,
  necroPicksSchema,
  necroSettingsSchema,
  type NecroGame,
  type NecroPick,
} from '@gastosapp/shared';
import { requireAdmin, requireUser } from './auth';

/* Un solo documento con todo el juego. Los cambios usan operadores atómicos de Mongo para no pisarse. */
const necroSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true },
    name: { type: String, default: 'Necroprode Pobreza' },
    locked: { type: Boolean, default: false },
    closesAt: { type: String, default: null },
    seasonStart: { type: String, default: null },
    seasonEnd: { type: String, default: null },
    categories: { type: Schema.Types.Mixed, default: [] },
    participants: { type: Schema.Types.Mixed, default: [] },
    picks: { type: Schema.Types.Mixed, default: {} },
    deceased: { type: Schema.Types.Mixed, default: [] },
  },
  { timestamps: true, minimize: false },
);
const NecroDoc = mongoose.model('Necroprode', necroSchema);
const SLUG = 'pobreza';

/* Lo que ya tenían en la planilla, para no arrancar de cero. Las edades se completan desde la app. */
const SEED: [string, string[]][] = [
  ['Eze', ['Roberto Carlos', 'Bilardo', 'Kareem Abdul-Jabbar', 'George Bush', 'Paul McCartney', 'Bruce Willis', 'Nacha Guevara', 'Snoop Dogg', 'Adri']],
  ['Lodi', ['Centurión', 'Tabárez', 'Schumacher', 'Guillermo Francos', 'Elton John', 'Al Pacino', 'Mirtha Legrand', 'Michael Caine', 'Lodi']],
  ['León', ['Centurión', 'Tabárez', 'Schumacher', 'Guillermo Francos', 'Elton John', 'Al Pacino', 'Mirtha Legrand', 'Michael Caine', 'León']],
  ['Melnik', ['Adriano', 'Ancelotti', 'Schumacher', 'Cristina Kirchner', 'Anuel AA', 'Dwayne Johnson', 'Moria Casán', 'Kanye West', 'Adri']],
  ['Nanco', ['Ángel Clemente Rojas', 'Tabárez', 'Tiger Woods', 'Del Caño', 'Charly García', 'Julio Chávez', 'Palito', 'Maduro', 'Chapibdo']],
  ['Cavs', ['Ian Rush', 'Ancelotti', 'Mike Tyson', 'Bolsonaro', 'Charly García', 'Carlos Portaluppi', 'Tinelli', 'Brad Pitt', 'Snake']],
  ['Boke', ['Casillas', 'Bianchi', 'Larry Bird', 'Pichetto', 'Cacho Deicas', 'Dick Van Dyke', 'Indio Solari', 'Bruce Willis', 'Freda']],
  ['Sora', ['Basile', 'Bilardo', 'Guillermo Vilas', 'Larreta', 'SixNine', 'Francella', 'Moria Casán', 'Paul McCartney', 'Agus261']],
  ['Chop', ['Bianchi', 'Bilardo', 'Kareem Abdul-Jabbar', 'Moreno', 'Mick Jagger', 'Clint Eastwood', 'Coppola', 'Joe Biden', 'Adri']],
  ['Stranga', ['Brian Fernández', 'Alex Ferguson', 'Julius Erving', 'Schiaretti', 'Indio Solari', 'Bruce Willis', 'Duka', 'Tabárez', 'Soria']],
  ['Chapibdo', ['Beto Alonso', 'Falcioni', 'Mike Tyson', 'Karina Milei', 'Milo J', 'Luis Brandoni', 'Gero Arias', 'Jimmy Fallon', 'DjChino']],
];
const SEED_DEAD: [string, number][] = [
  ['Michael Caine', 93],
  ['Indio Solari', 77],
  ['Clint Eastwood', 96],
  ['Luis Brandoni', 86],
];

const slugify = (name: string, taken: string[]) => {
  const base = necroKey(name).replace(/ /g, '-').slice(0, 30) || 'p';
  let key = base;
  for (let i = 2; taken.includes(key); i++) key = `${base}-${i}`;
  return key;
};

function seedDoc() {
  const participants: { key: string; name: string; userId: null }[] = [];
  const picks: Record<string, Record<string, NecroPick>> = {};
  for (const [name, list] of SEED) {
    const key = slugify(name, participants.map((p) => p.key));
    participants.push({ key, name, userId: null });
    picks[key] = Object.fromEntries(DEFAULT_NECRO_CATEGORIES.map((c, i) => [c.key, { name: list[i] ?? '', age: null }]));
  }
  return {
    slug: SLUG,
    name: 'Necroprode Pobreza',
    locked: false,
    ...defaultSeason(),
    categories: DEFAULT_NECRO_CATEGORIES,
    participants,
    picks,
    deceased: SEED_DEAD.map(([name, age]) => ({ key: necroKey(name), name, age, date: null })),
  };
}

/** Temporada por defecto: el año que viene, con cierre de inscripciones el 31/12 a las 23:59 (Argentina). */
function defaultSeason(now = new Date()) {
  const y = now.getFullYear() + (now.getMonth() >= 6 ? 1 : 0);
  return { closesAt: `${y - 1}-12-31T23:59:00-03:00`, seasonStart: `${y}-01-01`, seasonEnd: `${y}-12-31` };
}

async function getGame() {
  const doc = await NecroDoc.findOneAndUpdate({ slug: SLUG }, { $setOnInsert: seedDoc() }, { upsert: true, new: true }).lean();
  // Juegos creados antes de que existieran las fechas: se les pone la temporada por defecto una vez
  if (doc && !('seasonStart' in doc)) {
    await NecroDoc.updateOne({ slug: SLUG, seasonStart: { $exists: false } }, { $set: defaultSeason() });
    return (await NecroDoc.findOne({ slug: SLUG }).lean())!;
  }
  return doc!;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toGame(d: any): NecroGame {
  return {
    name: d.name,
    locked: !!d.locked,
    closesAt: d.closesAt ?? null,
    seasonStart: d.seasonStart ?? null,
    seasonEnd: d.seasonEnd ?? null,
    categories: d.categories ?? [],
    participants: d.participants ?? [],
    picks: d.picks ?? {},
    deceased: d.deceased ?? [],
    updatedAt: d.updatedAt ? new Date(d.updatedAt).toISOString() : null,
  };
}

type Handler = (req: Request, res: Response) => Promise<unknown>;
const h = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};
const validKey = (k: string | undefined) => !!k && /^[a-z0-9-]{1,40}$/.test(k);

/**
 * Hasta el cierre, las fichas ajenas no salen del servidor: cada uno recibe solo la suya
 * (el admin, además, las de los participantes sin cuenta, que carga él). De los demás
 * va solo cuántas categorías completaron.
 */
async function respond(req: Request, res: Response) {
  const game = toGame(await getGame());
  const isAdmin = req.user!.role === 'admin';
  const mine = game.participants.find((p) => p.userId === req.user!.id) ?? null;
  const closed = necroIsClosed(game);
  const progress: Record<string, number> = {};
  for (const p of game.participants) {
    progress[p.key] = game.categories.filter((c) => game.picks[p.key]?.[c.key]?.name?.trim()).length;
  }
  if (!closed) {
    const visible = new Set(game.participants.filter((p) => p.key === mine?.key || (isAdmin && !p.userId)).map((p) => p.key));
    game.picks = Object.fromEntries(Object.entries(game.picks).filter(([k]) => visible.has(k)));
  }
  res.json({
    game,
    hidden: !closed,
    progress,
    me: {
      participantKey: mine?.key ?? null,
      isAdmin,
    },
  });
}

export function necroRouter(): Router {
  const r = Router();

  r.get('/', requireUser, h(respond));

  /** Sumarse: reclamar una ficha que no tiene dueño, o crear una nueva con el nombre de la cuenta. */
  r.post(
    '/join',
    requireUser,
    h(async (req, res) => {
      const game = toGame(await getGame());
      if (game.participants.some((p) => p.userId === req.user!.id)) return respond(req, res);
      const wanted = typeof req.body?.participantKey === 'string' ? req.body.participantKey : null;
      if (wanted) {
        const ok = await NecroDoc.updateOne(
          { slug: SLUG, participants: { $elemMatch: { key: wanted, userId: null } } },
          { $set: { 'participants.$.userId': req.user!.id } },
        );
        if (!ok.modifiedCount) {
          res.status(409).json({ error: 'Esa ficha ya la tomó otra persona' });
          return;
        }
      } else {
        if (necroIsClosed(game) && req.user!.role !== 'admin') {
          res.status(400).json({ error: 'Las inscripciones están cerradas: pedile al admin que te sume' });
          return;
        }
        const key = slugify(req.user!.displayName, game.participants.map((p) => p.key));
        await NecroDoc.updateOne({ slug: SLUG }, { $push: { participants: { key, name: req.user!.displayName, userId: req.user!.id } } });
      }
      return respond(req, res);
    }),
  );

  /** Guardar las elecciones de una ficha: la propia (si no están cerradas) o cualquiera si sos admin. */
  r.put(
    '/picks/:key',
    requireUser,
    h(async (req, res) => {
      const key = req.params.key;
      if (!validKey(key)) {
        res.status(404).json({ error: 'No existe esa ficha' });
        return;
      }
      const game = toGame(await getGame());
      const p = game.participants.find((x) => x.key === key);
      if (!p) {
        res.status(404).json({ error: 'No existe esa ficha' });
        return;
      }
      const isAdmin = req.user!.role === 'admin';
      if (!isAdmin && p.userId !== req.user!.id) {
        res.status(403).json({ error: 'Solo podés editar tu ficha' });
        return;
      }
      if (!isAdmin && necroIsClosed(game)) {
        res.status(400).json({ error: 'Las inscripciones ya cerraron: no se pueden cambiar las fichas' });
        return;
      }
      const raw = necroPicksSchema.parse(req.body);
      const catKeys = new Set(game.categories.map((c) => c.key));
      const picks = Object.fromEntries(Object.entries(raw).filter(([k]) => catKeys.has(k)));
      await NecroDoc.updateOne({ slug: SLUG }, { $set: { [`picks.${key}`]: picks } });
      return respond(req, res);
    }),
  );

  /** Marcar un fallecido: cualquiera que juegue. Cuenta para todos los que lo eligieron. */
  r.post(
    '/deaths',
    requireUser,
    h(async (req, res) => {
      const game = toGame(await getGame());
      if (req.user!.role !== 'admin' && !game.participants.some((p) => p.userId === req.user!.id)) {
        res.status(403).json({ error: 'Sumate al juego para marcar fallecidos' });
        return;
      }
      const d = necroDeathSchema.parse(req.body);
      const key = necroKey(d.name);
      await NecroDoc.updateOne({ slug: SLUG }, { $pull: { deceased: { key } } });
      await NecroDoc.updateOne({ slug: SLUG }, { $push: { deceased: { key, name: d.name, age: d.age, date: d.date } } });
      return respond(req, res);
    }),
  );

  r.delete(
    '/deaths/:key',
    requireAdmin,
    h(async (req, res) => {
      await NecroDoc.updateOne({ slug: SLUG }, { $pull: { deceased: { key: necroKey(String(req.params.key)) } } });
      return respond(req, res);
    }),
  );

  /* ---------- admin ---------- */

  r.put(
    '/settings',
    requireAdmin,
    h(async (req, res) => {
      const s = necroSettingsSchema.parse(req.body);
      if (new Set(s.categories.map((c) => c.key)).size !== s.categories.length) {
        res.status(400).json({ error: 'Hay dos categorías repetidas' });
        return;
      }
      if (s.seasonStart && s.seasonEnd && s.seasonStart > s.seasonEnd) {
        res.status(400).json({ error: 'La temporada termina antes de empezar' });
        return;
      }
      await NecroDoc.updateOne(
        { slug: SLUG },
        { $set: { name: s.name, locked: s.locked, closesAt: s.closesAt, seasonStart: s.seasonStart, seasonEnd: s.seasonEnd, categories: s.categories } },
      );
      return respond(req, res);
    }),
  );

  r.post(
    '/participants',
    requireAdmin,
    h(async (req, res) => {
      const { name } = necroParticipantSchema.parse(req.body);
      const game = toGame(await getGame());
      const key = slugify(name, game.participants.map((p) => p.key));
      await NecroDoc.updateOne({ slug: SLUG }, { $push: { participants: { key, name, userId: null } } });
      return respond(req, res);
    }),
  );

  r.patch(
    '/participants/:key',
    requireAdmin,
    h(async (req, res) => {
      const key = req.params.key;
      const set: Record<string, unknown> = {};
      if (typeof req.body?.name === 'string' && req.body.name.trim()) set['participants.$.name'] = String(req.body.name).trim().slice(0, 30);
      if (req.body?.unlink === true) set['participants.$.userId'] = null;
      if (Object.keys(set).length) await NecroDoc.updateOne({ slug: SLUG, 'participants.key': key }, { $set: set });
      return respond(req, res);
    }),
  );

  r.delete(
    '/participants/:key',
    requireAdmin,
    h(async (req, res) => {
      const key = req.params.key;
      if (!validKey(key)) return respond(req, res);
      await NecroDoc.updateOne({ slug: SLUG }, { $pull: { participants: { key } }, $unset: { [`picks.${key}`]: '' } });
      return respond(req, res);
    }),
  );

  return r;
}
