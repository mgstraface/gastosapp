import { z } from 'zod';

/**
 * Necroprode: cada participante elige un famoso por categoría con su edad.
 * Si fallece, suma 100 − la edad al morir. El mismo famoso puede estar en varias fichas:
 * se marca una sola vez y cuenta para todos los que lo eligieron.
 */

export const necroCategorySchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: z.string().trim().min(1, 'La categoría necesita un nombre').max(50),
  /** Aclaración corta (ej.: "no fútbol") */
  hint: z.string().trim().max(60).default(''),
});
export type NecroCategory = z.infer<typeof necroCategorySchema>;

export const necroPickSchema = z.object({
  name: z.string().trim().max(60),
  /** Edad al momento de elegirlo; se usa como edad al morir si no se carga otra */
  age: z.number().int().min(0).max(130).nullable(),
});
export type NecroPick = z.infer<typeof necroPickSchema>;

export interface NecroParticipant {
  key: string;
  name: string;
  /** Usuario que juega con esta ficha (null: la carga el admin) */
  userId: string | null;
}

export interface NecroDeceased {
  /** Nombre normalizado (sin acentos, minúsculas): así "Tabárez" y "Tabarez" son el mismo */
  key: string;
  name: string;
  /** Edad al fallecer */
  age: number;
  date: string | null;
}

export interface NecroGame {
  name: string;
  /** Con las elecciones cerradas, cada uno ya no puede cambiar las suyas (el admin sí) */
  locked: boolean;
  /** Cierre de inscripciones y cambios (ISO con zona). Pasada esa hora, queda cerrado solo. */
  closesAt: string | null;
  /** Temporada: solo suman los fallecimientos entre estas fechas (YYYY-MM-DD, inclusive) */
  seasonStart: string | null;
  seasonEnd: string | null;
  categories: NecroCategory[];
  participants: NecroParticipant[];
  /** participantKey → categoryKey → elección */
  picks: Record<string, Record<string, NecroPick>>;
  deceased: NecroDeceased[];
  updatedAt: string | null;
}

const dateOrNull = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null);

export const necroSettingsSchema = z.object({
  name: z.string().trim().min(1).max(60),
  locked: z.boolean(),
  closesAt: z.string().datetime({ offset: true }).nullable().default(null),
  seasonStart: dateOrNull,
  seasonEnd: dateOrNull,
  categories: z.array(necroCategorySchema).min(1).max(30),
});

export const necroPicksSchema = z.record(z.string().max(40), necroPickSchema);

export const necroDeathSchema = z.object({
  name: z.string().trim().min(1).max(60),
  age: z.number().int().min(0).max(130),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
});

export const necroParticipantSchema = z.object({ name: z.string().trim().min(1).max(30) });

export const necroKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Cerrado a mano o porque ya pasó la hora de cierre. */
export function necroIsClosed(game: Pick<NecroGame, 'locked' | 'closesAt'>, now = Date.now()): boolean {
  return game.locked || (!!game.closesAt && now >= Date.parse(game.closesAt));
}

/** ¿El fallecimiento cae dentro de la temporada? (sin fecha o sin temporada definida, cuenta) */
export function necroInSeason(game: Pick<NecroGame, 'seasonStart' | 'seasonEnd'>, date: string | null): boolean {
  if (!date) return true;
  if (game.seasonStart && date < game.seasonStart) return false;
  if (game.seasonEnd && date > game.seasonEnd) return false;
  return true;
}

/** Puntos de un fallecido: 100 − edad (nunca negativo). */
export const necroPoints = (age: number) => Math.max(0, 100 - age);

export interface NecroRow {
  participant: NecroParticipant;
  points: number;
  /** categoryKey → puntos (solo las que suman) */
  hits: Record<string, number>;
  position: number;
}

/** Tabla de posiciones (empates comparten puesto). */
export function necroStandings(game: NecroGame): NecroRow[] {
  const dead = new Map(game.deceased.filter((d) => necroInSeason(game, d.date)).map((d) => [d.key, d]));
  const rows = game.participants.map((participant) => {
    const hits: Record<string, number> = {};
    let points = 0;
    for (const c of game.categories) {
      const pick = game.picks[participant.key]?.[c.key];
      const d = pick?.name ? dead.get(necroKey(pick.name)) : undefined;
      if (d) {
        hits[c.key] = necroPoints(d.age);
        points += hits[c.key]!;
      }
    }
    return { participant, points, hits, position: 0 };
  });
  rows.sort((a, b) => b.points - a.points || a.participant.name.localeCompare(b.participant.name));
  rows.forEach((r, i) => (r.position = i > 0 && rows[i - 1]!.points === r.points ? rows[i - 1]!.position : i + 1));
  return rows;
}

/** Todos los famosos elegidos (sin repetir), con cuántos lo eligieron y la edad cargada. */
export function necroPickedPeople(game: NecroGame) {
  const map = new Map<string, { key: string; name: string; age: number | null; count: number }>();
  for (const p of game.participants) {
    for (const c of game.categories) {
      const pick = game.picks[p.key]?.[c.key];
      if (!pick?.name) continue;
      const key = necroKey(pick.name);
      const e = map.get(key) ?? { key, name: pick.name, age: pick.age, count: 0 };
      e.count += 1;
      if (e.age === null && pick.age !== null) e.age = pick.age;
      map.set(key, e);
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export const DEFAULT_NECRO_CATEGORIES: NecroCategory[] = [
  { key: 'futbolista', name: 'Futbolista/Exfutbolista', hint: '' },
  { key: 'dt', name: 'Director Técnico', hint: '' },
  { key: 'deportista', name: 'Deportista/Exdeportista', hint: 'no fútbol' },
  { key: 'politico', name: 'Político', hint: '' },
  { key: 'musico', name: 'Cantante/Músico', hint: '' },
  { key: 'cine', name: 'Cine', hint: 'actor, director, etc.' },
  { key: 'famoso-arg', name: 'Famoso argentino', hint: '' },
  { key: 'famoso-int', name: 'Famoso internacional', hint: '' },
  { key: 'bonus', name: 'BONUS Integrante del Bocotas', hint: '' },
];
