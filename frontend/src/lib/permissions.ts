/**
 * Frontend capability map for single-role MVP authentication.
 *
 * Mirrors backend/src/common/policy.ts.
 */
import type { Capability, PublicUser, UserRole } from '@itp/shared';

const USER_CAPABILITIES: readonly Capability[] = [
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

const ROLE_CAPABILITIES: Record<UserRole, readonly Capability[]> = {
  user: USER_CAPABILITIES,
};

export function can(user: PublicUser | null | undefined, capability: Capability): boolean {
  if (!user) return false;
  return (ROLE_CAPABILITIES[user.role] ?? []).includes(capability);
}
