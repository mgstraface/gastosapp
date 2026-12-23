import { Router, type NextFunction, type Request, type Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import {
  changePasswordSchema,
  createUserSchema,
  forcedPasswordSchema,
  defaultSettings,
  loginSchema,
  movementInputSchema,
  parseTextSchema,
  settingsSchema,
  ticketSchema,
  todayAR,
  updateUserSchema,
} from '@gastosapp/shared';
import {
  endAllSessions,
  endSession,
  hashPassword,
  loginBlocked,
  loginFailed,
  loginOk,
  requireAdmin,
  requireUser,
  startSession,
  verifyPassword,
} from './auth';
import { AiError, dollarRates, parseText, parseTicket, type Usage } from './ai';
import { dbReady } from './config/db';
import { necroRouter } from './necro';
import { env } from './config/env';
import { AiUsage, MovementDoc, SettingsDoc, User, toMovement, toSessionUser } from './models';

type Handler = (req: Request, res: Response) => Promise<unknown>;
const h = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

const oid = (id: string) => (Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null);

/** Ajustes de la persona; si todavía no tiene, arranca con las categorías por defecto. */
async function settingsOf(userId: string) {
  const doc = await SettingsDoc.findOne({ userId }).lean();
  const parsed = settingsSchema.safeParse(doc?.data);
  return parsed.success ? parsed.data : defaultSettings();
}

/** IA disponible (hay clave) y cuántas consultas le quedan hoy a la persona. */
async function aiStatus(userId: string) {
  if (!env.ANTHROPIC_API_KEY) return { enabled: false, remaining: 0 };
  const used = await AiUsage.countDocuments({ userId, date: todayAR() });
  return { enabled: true, remaining: Math.max(0, env.AI_DAILY_LIMIT - used) };
}

/** Corre una consulta a la IA respetando el tope diario y registrando el uso. Devuelve null si ya respondió con error. */
async function withAi<T>(req: Request, res: Response, kind: string, fn: () => Promise<{ usage: Usage } & T>): Promise<T | null> {
  const date = todayAR();
  const used = await AiUsage.countDocuments({ userId: req.user!.id, date });
  if (used >= env.AI_DAILY_LIMIT) {
    res.status(429).json({ error: 'Por hoy ya se usaron todas las consultas a la IA. Mañana seguimos.' });
    return null;
  }
  try {
    const out = await fn();
    await AiUsage.create({ userId: req.user!.id, date, kind, model: env.AI_MODEL, ...out.usage, ok: true });
    return out;
  } catch (err) {
    if (err instanceof AiError) {
      if (err.status !== 503 || env.ANTHROPIC_API_KEY) await AiUsage.create({ userId: req.user!.id, date, kind, model: env.AI_MODEL, ok: false });
      res.status(err.status).json({ error: err.message });
      return null;
    }
    throw err;
  }
}

const importSchema = z.object({ movements: z.array(movementInputSchema).max(20000) });

export function apiRouter(): Router {
  const r = Router();

  r.get('/health', (_req, res) => {
    res.json({ ok: true, db: dbReady() ? 'up' : 'down' });
  });

  /* ---------------- auth ---------------- */

  r.post(
    '/auth/login',
    h(async (req, res) => {
      const key = req.ip ?? 'desconocido';
      if (loginBlocked(key)) {
        res.status(429).json({ error: 'Demasiados intentos. Probá de nuevo en 15 minutos.' });
        return;
      }
      const parsed = loginSchema.safeParse(req.body);
      const user = parsed.success ? await User.findOne({ username: parsed.data.username }) : null;
      const ok = !!user && user.active && parsed.success && (await verifyPassword(parsed.data.password, user.passwordHash));
      if (!ok || !user) {
        loginFailed(key);
        res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
        return;
      }
      loginOk(key);
      await startSession(res, String(user._id));
      res.json({ user: toSessionUser(user), settings: await settingsOf(String(user._id)), ai: await aiStatus(String(user._id)) });
    }),
  );

  r.post(
    '/auth/logout',
    h(async (req, res) => {
      await endSession(req, res);
      res.status(204).end();
    }),
  );

  r.get(
    '/auth/me',
    requireUser,
    h(async (req, res) => {
      res.json({ user: req.user, settings: await settingsOf(req.user!.id), ai: await aiStatus(req.user!.id) });
    }),
  );

  r.put(
    '/auth/password',
    requireUser,
    h(async (req, res) => {
      const u = await User.findById(req.user!.id);
      if (!u) {
        res.status(401).json({ error: 'Necesitás iniciar sesión' });
        return;
      }
      let next: string;
      if (u.mustChangePassword) {
        // Recién entró con la temporal: no se le pide de nuevo, pero tiene que ser distinta
        next = forcedPasswordSchema.parse(req.body).next;
        if (await verifyPassword(next, u.passwordHash)) {
          res.status(400).json({ error: 'Elegí una distinta a la que te pasaron' });
          return;
        }
      } else {
        const data = changePasswordSchema.parse(req.body);
        if (!(await verifyPassword(data.current, u.passwordHash))) {
          res.status(400).json({ error: 'La contraseña actual no es correcta' });
          return;
        }
        next = data.next;
      }
      u.passwordHash = await hashPassword(next);
      u.mustChangePassword = false;
      await u.save();
      res.status(204).end();
    }),
  );

  /* ---------------- ajustes (categorías, presupuestos, moneda) ---------------- */

  r.put(
    '/settings',
    requireUser,
    h(async (req, res) => {
      const data = settingsSchema.parse(req.body);
      await SettingsDoc.updateOne({ userId: req.user!.id }, { $set: { data } }, { upsert: true });
      res.json(data);
    }),
  );

  /* ---------------- movimientos ---------------- */

  r.get(
    '/movements',
    requireUser,
    h(async (req, res) => {
      const docs = await MovementDoc.find({ userId: req.user!.id }).sort({ date: -1, createdAt: -1 }).limit(20000).lean();
      res.json(docs.map(toMovement));
    }),
  );

  r.post(
    '/movements',
    requireUser,
    h(async (req, res) => {
      const data = movementInputSchema.parse(req.body);
      const doc = await MovementDoc.create({ ...data, userId: req.user!.id });
      res.status(201).json(toMovement(doc.toObject()));
    }),
  );

  r.put(
    '/movements/:id',
    requireUser,
    h(async (req, res) => {
      const id = oid(req.params.id!);
      const data = movementInputSchema.parse(req.body);
      const doc = id ? await MovementDoc.findOneAndUpdate({ _id: id, userId: req.user!.id }, { $set: data }, { new: true }).lean() : null;
      if (!doc) {
        res.status(404).json({ error: 'No encontramos ese movimiento' });
        return;
      }
      res.json(toMovement(doc));
    }),
  );

  r.delete(
    '/movements/:id',
    requireUser,
    h(async (req, res) => {
      const id = oid(req.params.id!);
      if (id) await MovementDoc.deleteOne({ _id: id, userId: req.user!.id });
      res.status(204).end();
    }),
  );

  /* ---------------- necroprode ---------------- */

  r.use('/necro', necroRouter());

  /* ---------------- cotización del dólar ---------------- */

  r.get(
    '/rates',
    requireUser,
    h(async (_req, res) => {
      res.json(await dollarRates());
    }),
  );

  /* ---------------- carga asistida (texto y foto del ticket) ---------------- */

  r.post(
    '/ai/parse',
    requireUser,
    h(async (req, res) => {
      const { text, today } = parseTextSchema.parse(req.body);
      const settings = await settingsOf(req.user!.id);
      const out = await withAi(req, res, 'texto', () => parseText(text, settings, today));
      if (out) res.json({ draft: out.draft, ai: await aiStatus(req.user!.id) });
    }),
  );

  r.post(
    '/ai/ticket',
    requireUser,
    h(async (req, res) => {
      const { image, mediaType, today } = ticketSchema.parse(req.body);
      const settings = await settingsOf(req.user!.id);
      const out = await withAi(req, res, 'ticket', () => parseTicket(image, mediaType, settings, today));
      if (out) res.json({ draft: out.draft, ai: await aiStatus(req.user!.id) });
    }),
  );

  /* ---------------- mis datos: exportar, importar y borrar ---------------- */

  r.get(
    '/me/export',
    requireUser,
    h(async (req, res) => {
      const [settings, docs] = await Promise.all([settingsOf(req.user!.id), MovementDoc.find({ userId: req.user!.id }).sort({ date: 1 }).lean()]);
      res.json({ app: 'gastosapp', version: 1, exportedAt: new Date().toISOString(), settings, movements: docs.map(toMovement) });
    }),
  );

  r.post(
    '/me/import',
    requireUser,
    h(async (req, res) => {
      const { movements } = importSchema.parse(req.body);
      if (movements.length) await MovementDoc.insertMany(movements.map((m) => ({ ...m, userId: req.user!.id })));
      res.json({ imported: movements.length });
    }),
  );

  r.delete(
    '/me/data',
    requireUser,
    h(async (req, res) => {
      await Promise.all([MovementDoc.deleteMany({ userId: req.user!.id }), SettingsDoc.deleteOne({ userId: req.user!.id })]);
      res.status(204).end();
    }),
  );

  /* ---------------- admin: usuarios ---------------- */

  r.get(
    '/admin/users',
    requireAdmin,
    h(async (_req, res) => {
      const users = await User.find().sort({ createdAt: 1 }).lean();
      const ids = users.map((u) => u._id);
      const stats = await MovementDoc.aggregate<{ _id: Types.ObjectId; count: number; last: Date }>([
        { $match: { userId: { $in: ids } } },
        { $group: { _id: '$userId', count: { $sum: 1 }, last: { $max: '$createdAt' } } },
      ]);
      const byUser = new Map(stats.map((s) => [String(s._id), s]));
      res.json(
        users.map((u) => {
          const s = byUser.get(String(u._id));
          return {
            ...toSessionUser(u),
            active: u.active,
            necroOnly: !!u.necroOnly,
            movementCount: s?.count ?? 0,
            lastMovementAt: s?.last ? new Date(s.last).toISOString() : null,
            createdAt: new Date(u.createdAt).toISOString(),
          };
        }),
      );
    }),
  );

  r.post(
    '/admin/users',
    requireAdmin,
    h(async (req, res) => {
      const data = createUserSchema.parse(req.body);
      if (await User.exists({ username: data.username })) {
        res.status(409).json({ error: 'Ese nombre de usuario ya existe' });
        return;
      }
      const u = await User.create({
        username: data.username,
        displayName: data.displayName,
        role: data.role,
        necroOnly: data.necroOnly && data.role !== 'admin',
        mustChangePassword: true,
        passwordHash: await hashPassword(data.password),
      });
      res.status(201).json(toSessionUser(u));
    }),
  );

  r.patch(
    '/admin/users/:id',
    requireAdmin,
    h(async (req, res) => {
      const id = oid(req.params.id!);
      const data = updateUserSchema.parse(req.body);
      const u = id ? await User.findById(id) : null;
      if (!u) {
        res.status(404).json({ error: 'No encontramos ese usuario' });
        return;
      }
      if (data.active === false && String(u._id) === req.user!.id) {
        res.status(400).json({ error: 'No podés desactivar tu propia cuenta' });
        return;
      }
      if (data.displayName) u.displayName = data.displayName;
      if (typeof data.active === 'boolean') u.active = data.active;
      if (data.password) {
        u.passwordHash = await hashPassword(data.password);
        // Contraseña puesta por el admin: la persona la cambia al entrar (salvo que sea la propia)
        u.mustChangePassword = String(u._id) !== req.user!.id;
      }
      await u.save();
      // Cambio de contraseña o desactivación: cierra las sesiones abiertas de esa cuenta (menos la propia).
      if ((data.password || data.active === false) && String(u._id) !== req.user!.id) await endAllSessions(String(u._id));
      res.json(toSessionUser(u));
    }),
  );

  r.delete(
    '/admin/users/:id',
    requireAdmin,
    h(async (req, res) => {
      const id = oid(req.params.id!);
      if (!id) {
        res.status(404).json({ error: 'No encontramos ese usuario' });
        return;
      }
      if (String(id) === req.user!.id) {
        res.status(400).json({ error: 'No podés borrar tu propia cuenta' });
        return;
      }
      await Promise.all([
        MovementDoc.deleteMany({ userId: id }),
        SettingsDoc.deleteOne({ userId: id }),
        AiUsage.deleteMany({ userId: id }),
        endAllSessions(String(id)),
        User.deleteOne({ _id: id }),
      ]);
      res.status(204).end();
    }),
  );

  return r;
}
