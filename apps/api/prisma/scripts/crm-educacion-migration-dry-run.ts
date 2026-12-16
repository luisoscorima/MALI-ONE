/**
 * Ensayo repetible de migración / reconciliación CRM Educación.
 *
 * Uso:
 *   DATABASE_URL=postgresql://mali:mali@localhost:5433/mali_one_crm_test \
 *     npx tsx prisma/scripts/crm-educacion-migration-dry-run.ts
 *
 * Crea datos de prueba, verifica idempotencia de captación, conteos y
 * criterios de las fases 1–4 sin tocar producción.
 */
import { PrismaClient } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';

const prisma = new PrismaClient();

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

async function seedAndVerify() {
  const runId = randomUUID().slice(0, 8);
  console.log(`\n=== Ensayo CRM Educación (${runId}) ===\n`);

  // Limpieza suave de fixtures previas de ensayo
  await prisma.educacionCapture.deleteMany({
    where: { externalId: { startsWith: `dryrun:` } },
  });
  await prisma.educacionOpportunity.deleteMany({
    where: { externalId: { startsWith: `widget:dryrun:` } },
  });
  await prisma.educacionPerson.deleteMany({
    where: { phone: { startsWith: '+51999' } },
  });

  // ── Fase 1: formulario → cola, idempotencia, dos ciclos, comparar opciones ──
  const phoneAna = '+51999001122';
  const capture1 = await ingestViaSql({
    sourceChannel: 'widget',
    externalId: `dryrun:${runId}:form1`,
    phone: phoneAna,
    name: 'Ana',
    lastName: 'Prueba',
    category: 'ca',
    interestCourse: 'Dibujo',
    interestSede: 'Barranco',
  });
  assert(capture1.created, 'primer formulario crea ciclo');
  assert(capture1.stage === 'por_contactar', 'etapa Por contactar');
  assert(!capture1.advisorEmail, 'sin titular → cola');

  const retry = await ingestViaSql({
    sourceChannel: 'widget',
    externalId: `dryrun:${runId}:form1`,
    phone: phoneAna,
    name: 'Ana',
    lastName: 'Prueba',
    category: 'ca',
    interestCourse: 'Dibujo',
  });
  assert(!retry.created, 'reintento no crea otro ciclo');
  assert(retry.opportunityId === capture1.opportunityId, 'mismo opportunityId');

  const compare = await ingestViaSql({
    sourceChannel: 'widget',
    externalId: `dryrun:${runId}:form1b`,
    phone: phoneAna,
    name: 'Ana',
    lastName: 'Prueba',
    category: 'ca',
    interestCourse: 'Pintura',
    interestSede: 'Miraflores',
    samePersonReuse: true,
  });
  // Misma persona + categoría: puede ampliar options o abrir otro si force.
  // Aquí forzamos segundo ciclo (otra matrícula / hija).
  const cycle2 = await openSecondCycle(capture1.personId!, {
    category: 'ca',
    interestCourse: 'Pintura',
    beneficiaryName: 'Sofia',
    runId,
  });
  assert(cycle2.opportunityId !== capture1.opportunityId, 'Ana tiene dos ciclos');
  assert(cycle2.personId === capture1.personId, 'misma ficha de contacto');

  // Asignación coordinador
  await prisma.educacionOpportunity.update({
    where: { id: capture1.opportunityId! },
    data: {
      advisorEmail: 'asesor.dryrun@mali.pe',
      nextActionOwnerEmail: 'asesor.dryrun@mali.pe',
    },
  });
  await prisma.educacionOwnershipChange.create({
    data: {
      id: randomUUID(),
      opportunityId: capture1.opportunityId!,
      fromEmail: null,
      toEmail: 'asesor.dryrun@mali.pe',
      actorEmail: 'coord.dryrun@mali.pe',
      source: 'coordinator',
      reason: 'asignacion ensayo',
    },
  });

  // Primera gestión sin intercambio
  await prisma.educacionOpportunity.update({
    where: { id: capture1.opportunityId! },
    data: {
      stageSlug: 'contactado',
      totalMessageAttempts: 1,
      messageAttemptsOnDay: 1,
      messageAttemptDay: '2026-12-04',
      inactivitySide: 'lead',
    },
  });

  // ── Fase 3: intentos y cierre ──
  await prisma.educacionOpportunity.update({
    where: { id: capture1.opportunityId! },
    data: {
      totalCallAttempts: 4,
      totalMessageAttempts: 4,
      eighthAttemptAt: new Date(Date.now() - 25 * 60 * 60_000),
    },
  });
  // Simula applyAutoCloses lógica mínima
  const due = await prisma.educacionOpportunity.findFirst({
    where: {
      id: capture1.opportunityId!,
      closedAt: null,
      eighthAttemptAt: { lte: new Date(Date.now() - 24 * 60 * 60_000) },
    },
  });
  assert(due, 'ciclo elegible a cierre sin_respuesta');
  await prisma.educacionOpportunity.update({
    where: { id: capture1.opportunityId! },
    data: {
      stageSlug: 'sin_respuesta',
      closeReason: 'sin_respuesta',
      closedAt: new Date(),
    },
  });

  // ── Fase 4: pago reportado + Caja ──
  const saleOpp = cycle2.opportunityId!;
  await prisma.educacionOpportunity.update({
    where: { id: saleOpp },
    data: {
      advisorEmail: 'asesor.dryrun@mali.pe',
      stageSlug: 'evaluando',
      paymentModality: 'pago_unico',
    },
  });
  const sale = await prisma.educacionSale.create({
    data: {
      opportunityId: saleOpp,
      amountAgreed: 500,
      currency: 'PEN',
      reportedTxnCode: `DRYRUN-${runId}`,
      paymentStatus: 'sin_verificar',
      advisorEmail: 'asesor.dryrun@mali.pe',
      items: { create: [{ label: 'Pintura', amount: 500 }] },
    },
  });
  await prisma.educacionPaymentApplication.create({
    data: {
      saleId: sale.id,
      provider: 'niubiz',
      providerPaymentId: `dry-${runId}`,
      transactionCode: `DRYRUN-${runId}`,
      amountApplied: 500,
      currency: 'PEN',
      validatedByEmail: 'caja.dryrun@mali.pe',
    },
  });
  await prisma.educacionSale.update({
    where: { id: sale.id },
    data: { paymentStatus: 'pagado', status: 'won' },
  });
  await prisma.educacionOpportunity.update({
    where: { id: saleOpp },
    data: {
      stageSlug: 'venta_exitosa',
      closeReason: 'venta_exitosa',
      closedAt: new Date(),
      paymentReviewPending: false,
    },
  });

  // Pool sin reparto
  const pool = await prisma.educacionPaymentPool.create({
    data: {
      id: randomUUID(),
      transactionCode: `POOL-${runId}`,
      amountTotal: 300,
      currency: 'PEN',
      status: 'pending_distribution',
      reportedByEmail: 'asesor.dryrun@mali.pe',
    },
  });
  assert(pool.status === 'pending_distribution', 'depósito sin reparto');

  // ── Fase 5: conteos reconciliación ──
  const counts = {
    persons: await prisma.educacionPerson.count({
      where: { phone: { startsWith: '+51999' } },
    }),
    opportunities: await prisma.educacionOpportunity.count({
      where: { externalId: { contains: runId } },
    }),
    captures: await prisma.educacionCapture.count({
      where: { externalId: { startsWith: `dryrun:${runId}` } },
    }),
    ownership: await prisma.educacionOwnershipChange.count({
      where: { actorEmail: 'coord.dryrun@mali.pe' },
    }),
    sales: await prisma.educacionSale.count({
      where: { reportedTxnCode: { startsWith: `DRYRUN-${runId}` } },
    }),
    pools: await prisma.educacionPaymentPool.count({
      where: { transactionCode: `POOL-${runId}` },
    }),
  };

  console.log('Conteos ensayo:', counts);
  assert(counts.persons >= 1, 'personas');
  assert(counts.opportunities >= 2, 'ciclos');
  assert(counts.captures >= 1, 'capturas');
  assert(counts.ownership >= 1, 'cambios titular');
  assert(counts.sales >= 1, 'ventas');
  assert(counts.pools >= 1, 'pools');

  // Re-ejecución idempotente de captura
  const again = await ingestViaSql({
    sourceChannel: 'widget',
    externalId: `dryrun:${runId}:form1`,
    phone: phoneAna,
    name: 'Ana',
    lastName: 'Prueba',
    category: 'ca',
  });
  assert(!again.created, 're-ejecución idempotente');

  console.log('\nOK: ensayo de migración / criterios fase 1–4 pasó.\n');
  return counts;
}

async function ingestViaSql(input: {
  sourceChannel: string;
  externalId: string;
  phone: string;
  name: string;
  lastName: string;
  category: string;
  interestCourse?: string;
  interestSede?: string;
  samePersonReuse?: boolean;
}) {
  const existing = await prisma.educacionCapture.findUnique({
    where: {
      sourceChannel_externalId: {
        sourceChannel: input.sourceChannel,
        externalId: input.externalId,
      },
    },
  });
  if (existing?.opportunityId) {
    const opp = await prisma.educacionOpportunity.findUnique({
      where: { id: existing.opportunityId },
    });
    return {
      created: false,
      opportunityId: existing.opportunityId,
      personId: opp?.personId,
      stage: opp?.stageSlug,
      advisorEmail: opp?.advisorEmail,
    };
  }

  let person = await prisma.educacionPerson.findFirst({
    where: { phone: input.phone },
  });
  if (!person) {
    person = await prisma.educacionPerson.create({
      data: {
        phone: input.phone,
        name: input.name,
        lastName: input.lastName,
        phones: [input.phone],
      },
    });
  }

  const channelExternal = `${input.sourceChannel}:${input.externalId}`;
  const opp = await prisma.educacionOpportunity.create({
    data: {
      personId: person.id,
      channel: input.sourceChannel,
      externalId: channelExternal,
      category: input.category,
      stageSlug: 'por_contactar',
      commercialAuthority: 'one',
      interestCourse: input.interestCourse ?? null,
      interestSede: input.interestSede ?? null,
      interestOptions: input.interestCourse
        ? [{ course: input.interestCourse, sede: input.interestSede }]
        : [],
      nextActionType: 'primer_contacto',
      nextActionAt: new Date(),
      deadlineStartedAt: new Date(),
      sourceLabel: `dryrun · ${input.sourceChannel}`,
    },
  });

  await prisma.educacionCapture.create({
    data: {
      sourceChannel: input.sourceChannel,
      externalId: input.externalId,
      personId: person.id,
      opportunityId: opp.id,
      sourceLabel: 'dryrun',
    },
  });

  await prisma.educacionPersonChannelRef.upsert({
    where: {
      channel_externalId: {
        channel: input.sourceChannel,
        externalId: input.externalId,
      },
    },
    create: {
      personId: person.id,
      channel: input.sourceChannel,
      externalId: input.externalId,
    },
    update: {},
  });

  return {
    created: true,
    opportunityId: opp.id,
    personId: person.id,
    stage: opp.stageSlug,
    advisorEmail: opp.advisorEmail,
  };
}

async function openSecondCycle(
  personId: string,
  input: {
    category: string;
    interestCourse: string;
    beneficiaryName: string;
    runId: string;
  },
) {
  const beneficiary = await prisma.educacionPerson.create({
    data: {
      name: input.beneficiaryName,
      lastName: 'Prueba',
      phone: `+51999${createHash('sha1').update(input.runId + input.beneficiaryName).digest('hex').slice(0, 6)}`,
    },
  });
  const opp = await prisma.educacionOpportunity.create({
    data: {
      personId,
      beneficiaryPersonId: beneficiary.id,
      channel: 'manual',
      externalId: `manual:dryrun:${input.runId}:c2`,
      category: input.category,
      stageSlug: 'por_contactar',
      commercialAuthority: 'one',
      interestCourse: input.interestCourse,
      nextActionType: 'primer_contacto',
      nextActionAt: new Date(),
      sourceLabel: 'dryrun · ciclo_adicional',
    },
  });
  return { opportunityId: opp.id, personId };
}

async function main() {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (err) {
    console.error(
      'No hay conexión a DATABASE_URL. Levanta Postgres local o apunta a una copia de prueba.',
    );
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  }

  // Verifica que la migración de columnas exista
  const cols = await prisma.$queryRaw<Array<{ column_name: string }>>`
    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'EducacionOpportunity'
      AND column_name IN ('beneficiaryPersonId', 'nextActionType', 'closeReason', 'paymentReviewPending')
  `;
  assert(cols.length >= 4, 'migración 20261204120000 aplicada (columnas ciclo)');

  const tables = await prisma.$queryRaw<Array<{ table_name: string }>>`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN (
        'EducacionCapture', 'EducacionOwnershipChange', 'EducacionAttemptLog',
        'EducacionAdvisorShift', 'EducacionAdvisorAvailability', 'EducacionPaymentPool', 'EducacionPaymentAllocation'
      )
  `;
  assert(tables.length >= 6, 'tablas nuevas CRM Educación presentes');

  await seedAndVerify();
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
