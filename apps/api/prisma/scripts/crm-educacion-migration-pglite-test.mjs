/**
 * Ensayo de migración CRM Educación con PGlite (sin Docker).
 * Aplica el SQL de la migración sobre un esquema mínimo y valida criterios.
 *
 *   node prisma/scripts/crm-educacion-migration-pglite-test.mjs
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

const { PGlite } = await import('@electric-sql/pglite');
const db = new PGlite();

try {
  // Esquema mínimo previo (como prod antes de la migración)
  await db.exec(`
    CREATE TABLE "EducacionPerson" (
      "id" TEXT PRIMARY KEY,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "phone" TEXT,
      "phones" JSONB,
      "email" TEXT,
      "name" TEXT,
      "lastName" TEXT,
      "waContactId" INT,
      "prospectiaContactId" TEXT
    );
    CREATE TABLE "EducacionOpportunity" (
      "id" TEXT PRIMARY KEY,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "personId" TEXT NOT NULL REFERENCES "EducacionPerson"("id") ON DELETE CASCADE,
      "channel" TEXT NOT NULL,
      "externalId" TEXT NOT NULL,
      "category" TEXT NOT NULL DEFAULT 'general',
      "stageSlug" TEXT NOT NULL DEFAULT 'por_contactar',
      "commercialAuthority" TEXT NOT NULL DEFAULT 'one',
      "advisorEmail" TEXT,
      "prospectiaStatus" TEXT,
      "interestCourse" TEXT,
      "leadScore" INT,
      "cameWithInbound" BOOLEAN NOT NULL DEFAULT false,
      "waCycleId" INT,
      "waContactId" INT,
      "requiresReview" BOOLEAN NOT NULL DEFAULT false,
      "lastInteractionAt" TIMESTAMP(3),
      "closedAt" TIMESTAMP(3),
      "sourceLabel" TEXT,
      "payload" JSONB,
      UNIQUE ("channel", "externalId")
    );
    CREATE TABLE "EducacionSale" (
      "id" TEXT PRIMARY KEY,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "waCycleId" INT UNIQUE,
      "opportunityId" TEXT UNIQUE,
      "waContactId" INT,
      "advisorEmail" TEXT,
      "currency" TEXT NOT NULL DEFAULT 'PEN',
      "amountAgreed" DECIMAL(12,2) NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'open',
      "paymentStatus" TEXT NOT NULL DEFAULT 'sin_verificar',
      "billingStatus" TEXT NOT NULL DEFAULT 'pending',
      "billingNote" TEXT,
      "enrollmentRef" TEXT,
      "enrollmentAt" TIMESTAMP(3),
      "buyerName" TEXT,
      "studentName" TEXT,
      "payerName" TEXT,
      "reportedTxnCode" TEXT,
      "notes" TEXT
    );
    CREATE TABLE "EducacionPaymentApplication" (
      "id" TEXT PRIMARY KEY,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "saleId" TEXT NOT NULL,
      "provider" TEXT NOT NULL,
      "providerPaymentId" TEXT NOT NULL,
      "transactionCode" TEXT NOT NULL,
      "amountApplied" DECIMAL(12,2) NOT NULL,
      "currency" TEXT NOT NULL DEFAULT 'PEN',
      "validatedByEmail" TEXT NOT NULL,
      "validatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "reversedAt" TIMESTAMP(3),
      "reversedByEmail" TEXT,
      "reverseReason" TEXT
    );
    INSERT INTO "EducacionPerson" ("id","phone","name","lastName")
      VALUES ('p-legacy','+51999111111','Legacy','Lead');
    INSERT INTO "EducacionOpportunity"
      ("id","personId","channel","externalId","category","stageSlug","commercialAuthority")
      VALUES
      ('o-contactado','p-legacy','prospectia','ext-1','ca','contactado','one'),
      ('o-evaluando','p-legacy','prospectia','ext-2','ep','evaluando','one'),
      ('o-promesa','p-legacy','widget','ext-3','ca','promesa','one'),
      ('o-perdido','p-legacy','manual','ext-4','ep','perdido','one');
  `);

  const migrationSql = readFileSync(
    resolve(root, 'migrations/20261204120000_crm_educacion_ciclo_completo/migration.sql'),
    'utf8',
  );
  await db.exec(migrationSql);
  console.log('Migración SQL aplicada OK');

  // Verificar mapeo de etapas
  const stages = await db.query(
    `SELECT "id","stageSlug","closeReason" FROM "EducacionOpportunity" ORDER BY "id"`,
  );
  const byId = Object.fromEntries(stages.rows.map((r) => [r.id, r]));
  assert(byId['o-contactado'].stageSlug === 'esperando_respuesta', 'contactado→esperando_respuesta');
  assert(byId['o-evaluando'].stageSlug === 'en_conversacion', 'evaluando→en_conversacion');
  assert(byId['o-promesa'].stageSlug === 'promesa_de_pago', 'promesa→promesa_de_pago');
  assert(byId['o-perdido'].stageSlug === 'inactividad', 'perdido→inactividad');
  assert(byId['o-perdido'].closeReason === 'inactividad', 'closeReason inactividad');

  // Idempotencia captura + dos ciclos Ana
  const runId = randomUUID().slice(0, 8);
  const personId = randomUUID();
  const opp1 = randomUUID();
  const captureExt = `dryrun:${runId}:form1`;

  await db.exec(`
    INSERT INTO "EducacionPerson" ("id","phone","name","lastName","documentId")
      VALUES ('${personId}','+51999001122','Ana','Prueba',NULL);
    INSERT INTO "EducacionOpportunity"
      ("id","personId","channel","externalId","category","stageSlug","commercialAuthority",
       "nextActionType","interestCourse","interestSede","callAttemptsOnDay","messageAttemptsOnDay",
       "totalCallAttempts","totalMessageAttempts","paymentReviewPending")
      VALUES ('${opp1}','${personId}','widget','widget:${captureExt}','ca','por_contactar','one',
        'primer_contacto','Dibujo','Barranco',0,0,0,0,false);
    INSERT INTO "EducacionCapture"
      ("id","sourceChannel","externalId","personId","opportunityId","sourceLabel")
      VALUES ('${randomUUID()}','widget','${captureExt}','${personId}','${opp1}','dryrun');
  `);

  // Reintento misma captura
  const existing = await db.query(
    `SELECT "opportunityId" FROM "EducacionCapture"
     WHERE "sourceChannel"='widget' AND "externalId"='${captureExt}'`,
  );
  assert(existing.rows[0].opportunityId === opp1, 'reintento conserva opportunity');

  // Segundo ciclo (beneficiario distinto)
  const benefId = randomUUID();
  const opp2 = randomUUID();
  await db.exec(`
    INSERT INTO "EducacionPerson" ("id","name","lastName","phone")
      VALUES ('${benefId}','Sofia','Prueba','+51999003344');
    INSERT INTO "EducacionOpportunity"
      ("id","personId","beneficiaryPersonId","channel","externalId","category","stageSlug",
       "commercialAuthority","interestCourse","callAttemptsOnDay","messageAttemptsOnDay",
       "totalCallAttempts","totalMessageAttempts","paymentReviewPending")
      VALUES ('${opp2}','${personId}','${benefId}','manual','manual:dryrun:${runId}:c2','ca',
        'por_contactar','one','Pintura',0,0,0,0,false);
  `);

  const anaCycles = await db.query(
    `SELECT count(*)::int AS n FROM "EducacionOpportunity" WHERE "personId"='${personId}'`,
  );
  assert(anaCycles.rows[0].n === 2, 'Ana tiene 2 ciclos');

  // Asignación + ownership
  await db.exec(`
    UPDATE "EducacionOpportunity" SET "advisorEmail"='asesor@mali.pe' WHERE "id"='${opp1}';
    INSERT INTO "EducacionOwnershipChange"
      ("id","opportunityId","fromEmail","toEmail","actorEmail","source","reason")
      VALUES ('${randomUUID()}','${opp1}',NULL,'asesor@mali.pe','coord@mali.pe','coordinator','ensayo');
  `);

  // Comparar sedes mismo ciclo
  await db.exec(`
    UPDATE "EducacionOpportunity"
    SET "interestOptions"='[{"course":"Dibujo","sede":"Barranco"},{"course":"Dibujo","sede":"Miraflores"}]'::jsonb
    WHERE "id"='${opp1}'
  `);
  const opts = await db.query(`SELECT "interestOptions" FROM "EducacionOpportunity" WHERE "id"='${opp1}'`);
  assert(Array.isArray(opts.rows[0].interestOptions) && opts.rows[0].interestOptions.length === 2,
    'comparar sedes conserva un ciclo');

  // Pago + pool
  const saleId = randomUUID();
  await db.exec(`
    INSERT INTO "EducacionSale"
      ("id","opportunityId","amountAgreed","reportedTxnCode","paymentStatus","distributionPending")
      VALUES ('${saleId}','${opp2}',500,'TX-${runId}','sin_verificar',false);
    INSERT INTO "EducacionPaymentApplication"
      ("id","saleId","provider","providerPaymentId","transactionCode","amountApplied","validatedByEmail")
      VALUES ('${randomUUID()}','${saleId}','niubiz','pay-${runId}','TX-${runId}',500,'caja@mali.pe');
    UPDATE "EducacionSale" SET "paymentStatus"='pagado',"status"='won' WHERE "id"='${saleId}';
    UPDATE "EducacionOpportunity"
      SET "stageSlug"='venta_exitosa',"closeReason"='venta_exitosa',"closedAt"=CURRENT_TIMESTAMP
      WHERE "id"='${opp2}';
    INSERT INTO "EducacionPaymentPool"
      ("id","transactionCode","amountTotal","status","reportedByEmail")
      VALUES ('${randomUUID()}','POOL-${runId}',300,'pending_distribution','asesor@mali.pe');
  `);

  const counts = await db.query(`
    SELECT
      (SELECT count(*)::int FROM "EducacionPerson" WHERE "phone" LIKE '+51999%') AS persons,
      (SELECT count(*)::int FROM "EducacionOpportunity" WHERE "personId"='${personId}') AS cycles,
      (SELECT count(*)::int FROM "EducacionCapture" WHERE "externalId" LIKE 'dryrun:${runId}%') AS captures,
      (SELECT count(*)::int FROM "EducacionOwnershipChange") AS ownership,
      (SELECT count(*)::int FROM "EducacionSale" WHERE "reportedTxnCode" LIKE 'TX-${runId}%') AS sales,
      (SELECT count(*)::int FROM "EducacionPaymentPool" WHERE "status"='pending_distribution') AS pools
  `);
  console.log('Conteos ensayo:', counts.rows[0]);
  assert(counts.rows[0].persons >= 1, 'persons');
  assert(counts.rows[0].cycles === 2, 'cycles');
  assert(counts.rows[0].captures >= 1, 'captures');
  assert(counts.rows[0].ownership >= 1, 'ownership');
  assert(counts.rows[0].sales >= 1, 'sales');
  assert(counts.rows[0].pools >= 1, 'pools');

  // Tablas nuevas presentes
  const tables = await db.query(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema='public' AND table_name IN (
      'EducacionCapture','EducacionOwnershipChange','EducacionAttemptLog',
      'EducacionAdvisorShift','EducacionPaymentPool','EducacionPersonChannelRef'
    )
  `);
  assert(tables.rows.length >= 6, 'tablas nuevas');

  console.log('\nOK: ensayo PGlite de migración + criterios fase 1/4 pasó.\n');
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await db.close();
}
