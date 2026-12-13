/**
 * Add a small, coherent CNC showcase and remove failed document jobs from the
 * local dashboard. Existing non-failed operational history is preserved.
 *
 * Run from the repository root:
 *   npm run seed:showcase --workspace @itp/backend
 */
import { config } from 'dotenv';
import { MongoClient, ObjectId } from 'mongodb';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env') });

const databaseUrl = process.env.MONGODB_URI;
const databaseName = process.env.MONGO_DB_NAME ?? 'itp';

if (!databaseUrl) throw new Error('MONGODB_URI must be configured.');

const client = new MongoClient(databaseUrl);
const now = new Date();
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

async function main(): Promise<void> {
  await client.connect();
  const db = client.db(databaseName);
  const admin = await db.collection('users').findOne({ is_deleted: false, is_active: true });

  if (!admin) {
    throw new Error('An active user is required before seeding.');
  }

  // The dashboard's red alert is driven only by these failed records. Keep
  // all successful history intact; a full data reset needs explicit approval.
  await db.collection('manual_processing_jobs').deleteMany({ status: 'failed' });

  const haasModelId = new ObjectId();
  const fanucModelId = new ObjectId();
  const haasMachineId = new ObjectId();
  const fanucMachineId = new ObjectId();
  const haasManualId = new ObjectId();
  const fanucManualId = new ObjectId();

  const stamps = (createdAt = now) => ({
    created_at: createdAt,
    updated_at: now,
    schema_version: 1,
    is_deleted: false,
    created_by: admin._id,
    updated_by: admin._id,
  });

  await db.collection('machine_models').insertMany([
    {
      _id: haasModelId,
      manufacturer: 'Haas',
      model_name: 'VF-0 / VF-1 / VF-2 / VF-3 VMC',
      machine_type: 'cnc_mill',
      aliases: ['Haas VF Series', 'VF VMC'],
      model_year: 1993,
      specifications: { controller: 'Haas CNC', manual: '96-7000', manual_date: 'July 1993' },
      default_language: 'en',
      notes: 'Vertical machining centre family covered by the Haas VF Maintenance Manual.',
      manual_count: 1,
      machine_count: 1,
      indexed_chunk_count: 418,
      ...stamps(daysAgo(45)),
    },
    {
      _id: fanucModelId,
      manufacturer: 'FANUC',
      model_name: '16i/18i/21i-B CNC',
      machine_type: 'cnc_lathe',
      aliases: ['FANUC 16i-B', 'FANUC 18i-B', 'FANUC 21i-B'],
      model_year: 2002,
      specifications: { controller: 'FANUC 16i/18i/21i-B', manual: 'B-63525EN/02', pages: 1042 },
      default_language: 'en',
      notes: 'CNC control series installed on machining centres and lathes.',
      manual_count: 1,
      machine_count: 1,
      indexed_chunk_count: 1042,
      ...stamps(daysAgo(40)),
    },
  ]);

  await db.collection('machines').insertMany([
    {
      _id: haasMachineId,
      asset_tag: 'CNC-VMC-01',
      machine_model_id: haasModelId,
      model_snapshot: { manufacturer: 'Haas', model_name: 'VF-0 / VF-1 / VF-2 / VF-3 VMC', machine_type: 'cnc_mill' },
      display_name: 'Machine A — Haas VF Series VMC',
      serial_number: 'VF-DEMO-001',
      location: { site: 'Main Plant', building: 'Machining', line: 'Cell A', cell: 'VMC-01' },
      status: 'operational',
      installed_at: new Date('2018-06-15T00:00:00Z'),
      commissioned_at: new Date('2018-06-29T00:00:00Z'),
      criticality: 'high',
      notes: 'Primary vertical machining centre for precision production work.',
      ...stamps(daysAgo(45)),
    },
    {
      _id: fanucMachineId,
      asset_tag: 'CNC-LATHE-02',
      machine_model_id: fanucModelId,
      model_snapshot: { manufacturer: 'FANUC', model_name: '16i/18i/21i-B CNC', machine_type: 'cnc_lathe' },
      display_name: 'Machine B — FANUC 18i-B CNC',
      serial_number: 'F18I-DEMO-002',
      location: { site: 'Main Plant', building: 'Turning', line: 'Cell B', cell: 'LATHE-02' },
      status: 'maintenance',
      installed_at: new Date('2016-09-12T00:00:00Z'),
      commissioned_at: new Date('2016-09-23T00:00:00Z'),
      criticality: 'high',
      notes: 'FANUC-controlled lathe awaiting planned service.',
      ...stamps(daysAgo(40)),
    },
  ]);

  await db.collection('manuals').insertMany([
    {
      _id: haasManualId,
      title: 'Haas VF Maintenance Manual',
      description: 'Official Haas archive reference. Full alarm table in §2.5 (pages 102–419+). Source: https://www.haascnc.com/content/dam/haascnc/en/service/manual/operator/english---mill-maintenance---operator\'s-manual---1993.pdf',
      manufacturer: 'Haas', scope: 'model', machine_model_id: haasModelId, machine_id: null,
      document_type: 'maintenance', document_number: '96-7000', document_version: 'July 1993', revision: null,
      is_active: true, language: 'en',
      original_filename: 'haas-vf-maintenance-manual-96-7000.pdf', storage_path: 'showcase/haas-vf-maintenance-manual-96-7000.pdf',
      file_size_bytes: 0, sha256: 'showcase-haas-96-7000', mime_type: 'application/pdf', page_count: 419,
      processing_status: 'completed', processing_version: 'showcase-reference', extraction_method: 'native',
      indexed_chunk_count: 418, indexed_at: daysAgo(18), processed_at: daysAgo(18), failed_at: null, failure_reason: null,
      uploaded_by: admin._id, ...stamps(daysAgo(18)),
    },
    {
      _id: fanucManualId,
      title: 'FANUC 16i/18i/21i-B Maintenance Manual',
      description: 'Maintenance manual B-63525EN/02 (April 2002), 1,042 PDF pages with native text. Source: https://cnchospital.com.tr/wp-content/uploads/2021/12/63525EN.pdf',
      manufacturer: 'FANUC', scope: 'model', machine_model_id: fanucModelId, machine_id: null,
      document_type: 'maintenance', document_number: 'B-63525EN/02', document_version: 'April 2002', revision: null,
      is_active: true, language: 'en',
      original_filename: 'fanuc-b-63525en-02.pdf', storage_path: 'showcase/fanuc-b-63525en-02.pdf',
      file_size_bytes: 0, sha256: 'showcase-fanuc-b-63525en-02', mime_type: 'application/pdf', page_count: 1042,
      processing_status: 'completed', processing_version: 'showcase-reference', extraction_method: 'native',
      indexed_chunk_count: 1042, indexed_at: daysAgo(15), processed_at: daysAgo(15), failed_at: null, failure_reason: null,
      uploaded_by: admin._id, ...stamps(daysAgo(15)),
    },
  ]);

  console.log('Showcase data seeded: 2 machines, 2 manuals, 0 failed jobs.');
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => client.close());
