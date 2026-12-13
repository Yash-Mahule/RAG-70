/**
 * CRUD and business-rule tests for the domain modules.
 *
 * These cover the 14 business rules from the Phase 0 data model, especially
 * the referential-integrity refusals that protect machine history.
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
import type { UserRole } from '@itp/shared';
import { ObjectId } from 'mongodb';
import { collections } from '../src/database/collections.js';

let app: Express;
let db: Db;
let users: Awaited<ReturnType<typeof createAllRoles>>;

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

async function createModel(overrides: Record<string, unknown> = {}) {
  return request(app)
    .post(`${PREFIX}/machine-models`)
    .set(...auth(users.admin))
    .send({
      manufacturer: 'Haas',
      modelName: 'VF-2',
      machineType: 'cnc_mill',
      ...overrides,
    });
}

async function createMachine(modelId: string, overrides: Record<string, unknown> = {}) {
  return request(app)
    .post(`${PREFIX}/machines`)
    .set(...auth(users.admin))
    .send({ assetTag: 'CNC-001', machineModelId: modelId, ...overrides });
}

describe('machine models', () => {
  it('creates, reads, updates and soft-deletes', async () => {
    const created = await createModel();
    expect(created.status).toBe(201);
    const id = created.body.data.machineModel.id;

    const read = await request(app)
      .get(`${PREFIX}/machine-models/${id}`)
      .set(...auth(users.viewer));
    expect(read.status).toBe(200);
    expect(read.body.data.machineModel.manufacturer).toBe('Haas');

    const updated = await request(app)
      .patch(`${PREFIX}/machine-models/${id}`)
      .set(...auth(users.manager))
      .send({ notes: 'Primary milling cell' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.machineModel.notes).toBe('Primary milling cell');

    const deleted = await request(app)
      .delete(`${PREFIX}/machine-models/${id}`)
      .set(...auth(users.admin))
      .send({ reason: 'duplicate entry' });
    expect(deleted.status).toBe(200);

    // Rule: soft-deleted records disappear from reads and lists.
    const gone = await request(app)
      .get(`${PREFIX}/machine-models/${id}`)
      .set(...auth(users.admin));
    expect(gone.status).toBe(404);

    const list = await request(app)
      .get(`${PREFIX}/machine-models`)
      .set(...auth(users.admin));
    expect(list.body.data).toHaveLength(0);
  });

  it('rejects a duplicate manufacturer and model pair, case-insensitively', async () => {
    await createModel();
    const duplicate = await createModel({ manufacturer: 'HAAS', modelName: 'vf-2' });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');
  });

  it('refuses to delete a model that machines still reference', async () => {
    const model = await createModel();
    const modelId = model.body.data.machineModel.id;
    await createMachine(modelId);

    const res = await request(app)
      .delete(`${PREFIX}/machine-models/${modelId}`)
      .set(...auth(users.admin))
      .send({ reason: 'attempted cleanup' });

    expect(res.status).toBe(409);
    // The error names the dependents so the operator knows what to fix.
    expect(JSON.stringify(res.body.error.details)).toMatch(/machine/i);
  });

  it('rejects an unknown machine type', async () => {
    const res = await createModel({ machineType: 'teleporter' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('machines', () => {
  it('refuses a machine whose model does not exist', async () => {
    const res = await createMachine('507f1f77bcf86cd799439011');
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toMatch(/machine model does not exist/i);
  });

  it('rejects a malformed model id as a validation error, not a 500', async () => {
    const res = await createMachine('not-an-object-id');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('normalises the asset tag to uppercase', async () => {
    const model = await createModel();
    const res = await createMachine(model.body.data.machineModel.id, { assetTag: 'cnc-lower' });

    expect(res.status).toBe(201);
    expect(res.body.data.machine.assetTag).toBe('CNC-LOWER');
  });

  it('rejects a duplicate asset tag', async () => {
    const model = await createModel();
    const modelId = model.body.data.machineModel.id;
    await createMachine(modelId);

    const duplicate = await createMachine(modelId);
    expect(duplicate.status).toBe(409);
  });

  it('refuses to change the immutable asset tag', async () => {
    const model = await createModel();
    const machine = await createMachine(model.body.data.machineModel.id);

    const res = await request(app)
      .patch(`${PREFIX}/machines/${machine.body.data.machine.id}`)
      .set(...auth(users.admin))
      .send({ assetTag: 'CNC-RENAMED' });

    expect(res.status).toBe(422);
  });

  it('requires a reason when reassigning a machine to another model', async () => {
    const first = await createModel();
    const second = await createModel({ modelName: 'VF-4' });
    const machine = await createMachine(first.body.data.machineModel.id);

    const withoutReason = await request(app)
      .patch(`${PREFIX}/machines/${machine.body.data.machine.id}`)
      .set(...auth(users.admin))
      .send({ machineModelId: second.body.data.machineModel.id });
    expect(withoutReason.status).toBe(422);

    const withReason = await request(app)
      .patch(`${PREFIX}/machines/${machine.body.data.machine.id}`)
      .set(...auth(users.admin))
      .send({
        machineModelId: second.body.data.machineModel.id,
        modelChangeReason: 'the asset was re-badged after a controller retrofit',
      });
    expect(withReason.status).toBe(200);
  });
});

describe('manuals', () => {
  const VALID_PDF = Buffer.from(
    '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n%%EOF\n',
  );

  /**
   * Phase 3 changed POST /manuals into a multipart upload. Filename, checksum,
   * size and mime are now computed from the file by the server, so the fields
   * are no longer accepted in the body. Existing stale fields are sent to prove
   * they are simply ignored (the schema is `.strict()` but only on the body).
   */
  async function createManual(
    modelId: string,
    overrides: Record<string, unknown> = {},
    filename = 'vf2-service.pdf',
  ) {
    let req = request(app)
      .post(`${PREFIX}/manuals`)
      .set(...auth(users.manager))
      .field('title', 'VF-2 Service Manual')
      .field('scope', 'model')
      .field('machineModelId', modelId)
      .field('documentType', 'service')
      .attach('file', VALID_PDF, filename);
    for (const [key, value] of Object.entries(overrides)) {
      req = req.field(key, String(value));
    }
    return req;
  }

  it('creates metadata with processing queued and not searchable', async () => {
    const model = await createModel();
    const res = await createManual(model.body.data.machineModel.id);

    expect(res.status).toBe(201);
    // Phase 3 owns the pipeline; nothing here can advance the status.
    expect(res.body.data.manual.processingStatus).toBe('queued');
    expect(res.body.data.manual.isSearchable).toBe(false);
    expect(res.body.data.manual.indexedChunkCount).toBe(0);
  });

  it('never exposes the server storage path', async () => {
    const model = await createModel();
    const res = await createManual(model.body.data.machineModel.id);

    expect(res.body.data.manual.storagePath).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/storage_path|\/home\/|manuals\/20/);
  });

  it('refuses an attempt to mark a manual as processed', async () => {
    const model = await createModel();
    const manual = await createManual(model.body.data.machineModel.id);

    const res = await request(app)
      .patch(`${PREFIX}/manuals/${manual.body.data.manual.id}`)
      .set(...auth(users.manager))
      .send({ processingStatus: 'ready' });

    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/pipeline/i);
  });

  it('sanitises a traversal-looking upload filename to a single component', async () => {
    const model = await createModel();
    // The filename is taken from multer's own `originalname` for the uploaded
    // file, then sanitised server-side. It is never trusted or used for the
    // on-disk path (which is server-generated).
    const res = await createManual(
      model.body.data.machineModel.id,
      {},
      '../../etc/passwd.pdf',
    );

    expect(res.status).toBe(201);
    // The stored original filename is sanitised to a single component.
    expect(res.body.data.manual.originalFilename).not.toMatch(/\.\.|\//);
  });

  it('rejects a malformed body (no file)', async () => {
    const model = await createModel();
    const res = await request(app)
      .post(`${PREFIX}/manuals`)
      .set(...auth(users.manager))
      .send({
        title: 'VF-2 Service Manual',
        scope: 'model',
        machineModelId: model.body.data.machineModel.id,
        documentType: 'service',
      });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/file/i);
  });

  it('rejects a model-scoped manual that also supplies a machine', async () => {
    const model = await createModel();
    const modelId = model.body.data.machineModel.id;
    const machine = await createMachine(modelId);

    const res = await createManual(modelId, { machineId: machine.body.data.machine.id, scope: 'model' });
    expect(res.status).toBe(422);
  });

describe('manual chunk citation preview (Phase 8)', () => {
  it('returns the exact chunk for a citation preview', async () => {
    const model = await createModel();
    const manual = await createManual(model.body.data.machineModel.id);
    const manualId = manual.body.data.manual.id;

    const chunk = await collections.manualChunks(db).insertOne({
      _id: new ObjectId(),
      manual_id: new ObjectId(manualId),
      machine_model_id: new ObjectId(model.body.data.machineModel.id),
      chunk_index: 0,
      page_start: 42,
      page_end: 43,
      section_title: 'Startup alarms',
      section_path: ['Hydraulics', 'Startup'],
      text: 'E-104 indicates low hydraulic pressure during startup.',
      normalized_text: 'e-104 indicates low hydraulic pressure during startup.',
      character_count: 54,
      word_count: 9,
      content_hash: 'chunk-hash-1',
      indexing_status: 'indexed',
      created_at: new Date(),
      updated_at: new Date(),
      schema_version: 1,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const res = await request(app)
      .get(`${PREFIX}/manuals/${manualId}/chunks/${chunk.insertedId.toHexString()}`)
      .set(...auth(users.viewer));

    expect(res.status).toBe(200);
    expect(res.body.data.chunk).toMatchObject({
      id: chunk.insertedId.toHexString(),
      manualId,
      pageStart: 42,
      pageEnd: 43,
      sectionTitle: 'Startup alarms',
      text: 'E-104 indicates low hydraulic pressure during startup.',
    });

    const composite = await request(app)
      .get(`${PREFIX}/manuals/${manualId}/chunks/${manualId}:0`)
      .set(...auth(users.viewer));
    expect(composite.status).toBe(200);
    expect(composite.body.data.chunk.id).toBe(chunk.insertedId.toHexString());
  });

  it('refuses a chunk that belongs to a different manual (404)', async () => {
    const modelA = await createModel();
    const modelB = await createModel({ modelName: 'VF-3' });
    const manualA = await createManual(modelA.body.data.machineModel.id, {}, 'manual-a.pdf');
    const manualB = await createManual(modelB.body.data.machineModel.id, {}, 'manual-b.pdf');
    const manualAId = manualA.body.data.manual.id;
    const manualBId = manualB.body.data.manual.id;

    const chunk = await collections.manualChunks(db).insertOne({
      _id: new ObjectId(),
      manual_id: new ObjectId(manualAId),
      chunk_index: 0,
      page_start: 1,
      page_end: 1,
      text: 'Content for manual A.',
      normalized_text: 'content for manual a.',
      character_count: 20,
      word_count: 4,
      content_hash: 'chunk-hash-2',
      indexing_status: 'indexed',
      created_at: new Date(),
      updated_at: new Date(),
      schema_version: 1,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);

    const res = await request(app)
      .get(`${PREFIX}/manuals/${manualBId}/chunks/${chunk.insertedId.toHexString()}`)
      .set(...auth(users.viewer));

    expect(res.status).toBe(404);
  });

  it('requires manual.read for chunk previews', async () => {
    const res = await request(app).get(
      `${PREFIX}/manuals/${new ObjectId().toHexString()}/chunks/${new ObjectId().toHexString()}`,
    );
    expect(res.status).toBe(401);
  });
});

describe('manual download', () => {
  it('downloads the stored PDF with Content-Disposition attachment header', async () => {
    const model = await createModel();
    const manual = await createManual(model.body.data.machineModel.id, {}, 'vf2-service.pdf');
    const manualId = manual.body.data.manual.id;

    const res = await request(app)
      .get(`${PREFIX}/manuals/${manualId}/download`)
      .set(...auth(users.viewer))
      .buffer(true)
      .parse((resStream, cb) => {
        const chunks: Buffer[] = [];
        resStream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        resStream.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/pdf/);
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.headers['content-disposition']).toContain('vf2-service.pdf');
    expect(Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.body)).toEqual(VALID_PDF);
  });

  it('requires authentication and returns 404 for unknown manual', async () => {
    const unauth = await request(app).get(`${PREFIX}/manuals/${new ObjectId().toHexString()}/download`);
    expect(unauth.status).toBe(401);

    const missing = await request(app)
      .get(`${PREFIX}/manuals/${new ObjectId().toHexString()}/download`)
      .set(...auth(users.viewer));
    expect(missing.status).toBe(404);
  });
});


});

describe('conversations', () => {
  it('creates a conversation and records how its scope was chosen', async () => {
    const model = await createModel();
    const machine = await createMachine(model.body.data.machineModel.id);

    const res = await request(app)
      .post(`${PREFIX}/conversations`)
      .set(...auth(users.technician))
      .send({ title: 'Pressure loss diagnosis', machineId: machine.body.data.machine.id });

    expect(res.status).toBe(201);
    expect(res.body.data.conversation.scopeSource).toBe('user_selected_machine');
    expect(res.body.data.conversation.turnCount).toBe(0);
  });

  it('persists the user message when RAG is unavailable rather than inventing an answer', async () => {
    const created = await request(app)
      .post(`${PREFIX}/conversations`)
      .set(...auth(users.technician))
      .send({ title: 'Chat attempt' });

    const res = await request(app)
      .post(`${PREFIX}/conversations/${created.body.data.conversation.id}/messages`)
      .set(...auth(users.technician))
      .send({ content: 'Why is the spindle overheating?' });

    expect(res.status).toBe(503);
    expect(['DEPENDENCY_UNAVAILABLE', 'SERVICE_UNAVAILABLE']).toContain(res.body.error.code);

    const stored = await request(app)
      .get(`${PREFIX}/conversations/${created.body.data.conversation.id}/messages`)
      .set(...auth(users.technician));
    expect(stored.status).toBe(200);
    expect(stored.body.data.some((m: { role: string }) => m.role === 'user')).toBe(true);
    expect(stored.body.data.some((m: { content: string }) => /spindle overheating/i.test(m.content))).toBe(true);
  });

  it('returns an empty message list rather than invented content', async () => {
    const created = await request(app)
      .post(`${PREFIX}/conversations`)
      .set(...auth(users.technician))
      .send({ title: 'Empty conversation' });

    const res = await request(app)
      .get(`${PREFIX}/conversations/${created.body.data.conversation.id}/messages`)
      .set(...auth(users.technician));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
});
