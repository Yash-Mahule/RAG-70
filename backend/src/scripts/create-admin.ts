/**
 * Explicit bootstrap user setup command.
 *
 *   npm run create-admin --workspace @itp/backend
 *
 * Reads BOOTSTRAP_ADMIN_EMAIL / _USERNAME / _PASSWORD from the environment and
 * creates the initial user ONLY if the users collection is empty.
 */
import { getConfig, ConfigValidationError } from '../config/env.js';
import { getLogger } from '../core/logger.js';
import { connectMongo, disconnectMongo, getDb } from '../db/mongo.js';
import { ensureIndexes } from '../database/indexes.js';
import { ensureBootstrapAdmin } from '../database/bootstrap.js';

async function main(): Promise<void> {
  const log = getLogger();

  let config;
  try {
    config = getConfig();
  } catch (error) {
    if (error instanceof ConfigValidationError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  if (!config.bootstrapAdmin) {
    console.error(
      [
        'No bootstrap user is configured.',
        '',
        'Set all three variables in your .env file, then run this command again:',
        '  BOOTSTRAP_ADMIN_EMAIL=you@example.com',
        '  BOOTSTRAP_ADMIN_USERNAME=your-username',
        '  BOOTSTRAP_ADMIN_PASSWORD=<a strong password of at least 12 characters>',
      ].join('\n'),
    );
    process.exit(1);
  }

  await connectMongo();
  const db = getDb();
  if (!db) throw new Error('MongoDB connection was not established.');

  await ensureIndexes(db);

  const result = await ensureBootstrapAdmin(db);

  if (result.created) {
    console.log(
      [
        '',
        'Bootstrap user account created.',
        `  username: ${config.bootstrapAdmin.username}`,
        `  email:    ${config.bootstrapAdmin.email}`,
        '',
      ].join('\n'),
    );
  } else if (result.reason === 'users_already_exist') {
    console.log(
      [
        '',
        'No account was created: the users collection already contains at least one user.',
        '',
      ].join('\n'),
    );
  } else {
    console.error(`No account was created (reason: ${result.reason ?? 'unknown'}).`);
    await disconnectMongo();
    process.exit(1);
  }

  await disconnectMongo();
  log.debug('create-admin finished');
}

void main().catch(async (error) => {
  console.error(
    'create-admin failed:',
    error instanceof Error ? error.message : String(error),
  );
  await disconnectMongo().catch(() => undefined);
  process.exit(1);
});
