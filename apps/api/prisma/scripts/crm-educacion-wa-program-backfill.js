// Completa EducacionOpportunity.waProgram (programa del ciclo en mali-whatsapp) en los ciclos que no lo tienen.
// Una vez, después de aplicar la migración 20261218190000. Desde apps/api (o /app/apps/api en el contenedor):
//   node prisma/scripts/crm-educacion-wa-program-backfill.js          (solo cuenta)
//   APPLY=1 node prisma/scripts/crm-educacion-wa-program-backfill.js  (escribe)
// Usa DATABASE_URL, WHATSAPP_CRM_BASE_URL y WHATSAPP_CRM_SERVICE_TOKEN. No cambia asesores ni etapas.
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const base = String(process.env.WHATSAPP_CRM_BASE_URL ?? '').replace(/\/$/, '');
const token = String(process.env.WHATSAPP_CRM_SERVICE_TOKEN ?? '');

async function programs(ids) {
  const res = await fetch(`${base}/api/crm/education/cycles/owner-review`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Crm-Service-Token': token },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) throw new Error(`mali-whatsapp ${res.status}`);
  const body = await res.json();
  return body.data ?? body;
}

(async () => {
  if (!base || !token) throw new Error('Falta WHATSAPP_CRM_BASE_URL o WHATSAPP_CRM_SERVICE_TOKEN');
  const rows = await prisma.educacionOpportunity.findMany({
    where: { waCycleId: { not: null }, waProgram: null }, select: { waCycleId: true }, distinct: ['waCycleId'],
  });
  const ids = rows.map(row => row.waCycleId);
  const bySlug = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    for (const cycle of await programs(ids.slice(i, i + 500))) {
      if (!cycle.program || cycle.program === 'general') continue;
      if (!bySlug.has(cycle.program)) bySlug.set(cycle.program, []);
      bySlug.get(cycle.program).push(cycle.id);
    }
  }
  const summary = {};
  for (const [slug, cycleIds] of bySlug) {
    summary[slug] = process.env.APPLY === '1'
      ? (await prisma.educacionOpportunity.updateMany({ where: { waCycleId: { in: cycleIds }, waProgram: null }, data: { waProgram: slug } })).count
      : cycleIds.length;
  }
  console.log(JSON.stringify({ apply: process.env.APPLY === '1', ciclos_wa: ids.length, por_programa: summary }));
  await prisma.$disconnect();
})().catch(async error => { console.error(error.message); await prisma.$disconnect(); process.exit(1); });
