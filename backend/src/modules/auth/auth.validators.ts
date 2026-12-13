/**
 * Request schemas for the auth module.
 *
 * `.strict()` everywhere: an unknown key is rejected.
 */
import { z } from 'zod';
import { boundedText, emailSchema, usernameSchema } from '../../common/validation.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../../common/password.js';

const passwordField = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`);

export const registerSchema = z
  .object({
    username: usernameSchema,
    email: emailSchema,
    password: passwordField,
    fullName: boundedText(1, 100, 'Full name'),
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Password is required.').max(PASSWORD_MAX_LENGTH),
  })
  .strict();

export const refreshSchema = z
  .object({
    refreshToken: z.string().min(1, 'A refresh token is required.').max(512),
  })
  .strict();

export const logoutSchema = z
  .object({
    refreshToken: z.string().max(512).optional(),
    allDevices: z.boolean().optional(),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Your current password is required.').max(PASSWORD_MAX_LENGTH),
    newPassword: passwordField,
  })
  .strict()
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ['newPassword'],
    message: 'The new password must be different from the current one.',
  });

/** Self-service profile edits. */
export const updateMeSchema = z
  .object({
    fullName: boundedText(1, 100, 'Full name').optional(),
    preferences: z
      .object({
        locale: z.string().max(35).optional(),
        theme: z.enum(['light', 'dark', 'system']).optional(),
        timezone: z.string().max(64).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });
