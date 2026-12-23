import { z } from 'zod';

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,30}$/, 'Usá entre 3 y 30 letras, números, punto, guion o guion bajo');

export const passwordSchema = z.string().min(6, 'La contraseña necesita al menos 6 caracteres').max(200);

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(200),
});

export const roleSchema = z.enum(['admin', 'user']);
export type Role = z.infer<typeof roleSchema>;

export const createUserSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(40),
  password: passwordSchema,
  role: roleSchema.default('user'),
  /** Cuenta solo para jugar el Necroprode: no ve la app de gastos */
  necroOnly: z.boolean().default(false),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  displayName: z.string().trim().min(1).max(40).optional(),
  password: passwordSchema.optional(),
  active: z.boolean().optional(),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  necroOnly: boolean;
  /** Entró con una contraseña que le pasó el admin: tiene que elegir una propia antes de seguir */
  mustChangePassword: boolean;
}

export interface AdminUserRow extends SessionUser {
  active: boolean;
  movementCount: number;
  lastMovementAt: string | null;
  createdAt: string;
}

/** Cambio obligatorio la primera vez: ya entró con la contraseña temporal, no se le vuelve a pedir */
export const forcedPasswordSchema = z.object({ next: passwordSchema });

export const changePasswordSchema = z.object({
  current: z.string().min(1).max(200),
  next: passwordSchema,
});
