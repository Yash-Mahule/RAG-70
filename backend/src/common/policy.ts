/**
 * Authorization policy for single-role MVP authentication.
 *
 * All authenticated users share the core MVP capabilities required for
 * machine models, machines, digital manuals, troubleshooting conversations,
 * and self-profile management.
 */
import type { Capability, UserRole } from '@itp/shared';

const USER_CAPABILITIES: Capability[] = [
  'machine_model.read',
  'machine_model.create',
  'machine_model.update',
  'machine_model.delete',
  'machine.read',
  'machine.create',
  'machine.update',
  'machine.delete',
  'manual.read',
  'manual.create',
  'manual.update',
  'manual.delete',
  'manual.reprocess',
  'manual_processing_job.read',
  'manual_page.read',
  'manual_chunk.read',
  'conversation.create',
  'conversation.read_own',
  'conversation.update_own',
  'user.read_self',
  'user.update_self',
];

/**
 * The authoritative matrix. Frozen sets so runtime code cannot mutate policy.
 */
export const ROLE_CAPABILITIES: Readonly<Record<UserRole, ReadonlySet<Capability>>> = Object.freeze(
  {
    user: new Set(USER_CAPABILITIES),
  },
);

export function roleHasCapability(role: UserRole, capability: Capability): boolean {
  return ROLE_CAPABILITIES[role]?.has(capability) ?? false;
}

/** Flat list for `/system/info` and tests. */
export function capabilitiesForRole(role: UserRole): Capability[] {
  return [...(ROLE_CAPABILITIES[role] ?? [])].sort();
}
