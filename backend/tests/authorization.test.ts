/**
 * Authorization & ownership tests (single-role MVP authentication).
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Db } from 'mongodb';
import {
  PREFIX,
  auth,
  createAllRoles,
  createUser,
  resetDb,
  setupTestApp,
  teardownTestApp,
  type TestUser,
} from './helpers/app.js';

let app: Express;
let db: Db;
let users: Record<'admin' | 'manager' | 'technician' | 'viewer', TestUser>;

beforeAll(async () => {
  ({ app, db } = await setupTestApp());
});

afterAll(async () => {
  await teardownTestApp();
});

beforeEach(async () => {
  await resetDb();
  users = await createAllRoles(app, db);
});

describe('authenticated access to core resources', () => {
  it('allows authenticated users to create, read, and delete machine models', async () => {
    const created = await request(app)
      .post(`${PREFIX}/machine-models`)
      .set(...auth(users.technician))
      .send({ manufacturer: 'Fanuc', modelName: 'M-20iD', machineType: 'robot_arm' });
    expect(created.status).toBe(201);

    const list = await request(app)
      .get(`${PREFIX}/machine-models`)
      .set(...auth(users.technician));
    expect(list.status).toBe(200);

    const deleted = await request(app)
      .delete(`${PREFIX}/machine-models/${created.body.data.machineModel.id}`)
      .set(...auth(users.technician))
      .send({ reason: 'cleanup' });
    expect(deleted.status).toBe(200);
  });
});

describe('unauthenticated access', () => {
  it('is refused on every protected endpoint', async () => {
    const paths = [
      'machines',
      'machine-models',
      'manuals',
      'conversations',
      'users/me',
    ];

    for (const path of paths) {
      const res = await request(app).get(`${PREFIX}/${path}`);
      expect(res.status, `${path} must require authentication`).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('leaves health and system info public for probes', async () => {
    expect((await request(app).get(`${PREFIX}/health`)).status).toBe(200);
    expect((await request(app).get(`${PREFIX}/system/info`)).status).toBe(200);
  });

  it('refuses unauthenticated retrieval and RAG', async () => {
    for (const path of ['retrieval/search', 'rag/answer', 'rag/debug']) {
      const res = await request(app)
        .post(`${PREFIX}/${path}`)
        .send({ query: 'Why is error E-104 appearing?' });
      expect(res.status, `${path} must require authentication`).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });
});

describe('conversation ownership', () => {
  it('hides another user\'s conversation', async () => {
    const other = await createUser(app, db, 'user', 'tech_owner');

    const created = await request(app)
      .post(`${PREFIX}/conversations`)
      .set(...auth(other))
      .send({ title: 'Private troubleshooting notes' });
    const id = created.body.data.conversation.id;

    // 404 rather than 403: existence itself is not disclosed.
    const res = await request(app)
      .get(`${PREFIX}/conversations/${id}`)
      .set(...auth(users.technician));
    expect(res.status).toBe(404);
  });

  it('scopes the list to the caller', async () => {
    const other = await createUser(app, db, 'user', 'tech_three');

    await request(app)
      .post(`${PREFIX}/conversations`)
      .set(...auth(other))
      .send({ title: 'Not yours' });
    await request(app)
      .post(`${PREFIX}/conversations`)
      .set(...auth(users.technician))
      .send({ title: 'Yours' });

    const res = await request(app)
      .get(`${PREFIX}/conversations`)
      .set(...auth(users.technician));

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].title).toBe('Yours');
  });
});
