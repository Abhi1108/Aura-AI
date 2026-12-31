import { z } from 'zod';

/** Request body schema for username/email + password login. */
export const LoginBodySchema = z.object({
  identifier: z.string().trim().min(1, 'Email or username is required').max(255),
  password: z.string().min(1, 'Password is required').max(256),
});

export type LoginBody = z.infer<typeof LoginBodySchema>;

/** Request body schema for updating the signed-in user's own profile. */
export const UpdateProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(120).optional(),
  lastName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  onboardingCompleted: z.boolean().optional(),
});

export type UpdateProfileBody = z.infer<typeof UpdateProfileSchema>;

/** Request body schema for accepting a team invitation. */
export const AcceptInviteSchema = z.object({
  token: z.string().trim().min(16).max(256),
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().max(120).default(''),
  password: z.string().min(8, 'Password must be at least 8 characters').max(256),
  phone: z.string().trim().max(40).optional(),
});

export type AcceptInviteBody = z.infer<typeof AcceptInviteSchema>;
