/**
 * Converts every persisted newsletter <p> into a GrapesJS text component.
 *
 * Dry-run (default):
 *   pnpm --filter @mali-one/api prisma:fix:newsletter-paragraphs
 * Apply:
 *   pnpm --filter @mali-one/api prisma:fix:newsletter-paragraphs -- --apply
 */
import { PrismaClient } from '@prisma/client';
import {
  convertNewsletterParagraphsInDesignJson,
  markNewsletterHtmlParagraphsAsText,
} from '@mali-one/shared';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

type PlannedUpdate = {
  id: string;
  slug: string;
  contentRevision: number;
  converted: number;
  total: number;
  source: 'designJson' | 'htmlBody';
  designJson?: string;
  htmlBody?: string;
};

async function main() {
  const rows = await prisma.newsletter.findMany({
    select: {
      id: true,
      slug: true,
      scope: true,
      kind: true,
      status: true,
      htmlBody: true,
      designJson: true,
      contentRevision: true,
    },
    orderBy: [{ scope: 'asc' }, { kind: 'asc' }, { slug: 'asc' }],
  });

  const planned: PlannedUpdate[] = [];
  let paragraphs = 0;
  let converted = 0;

  for (const row of rows) {
    const result = row.designJson
      ? convertNewsletterParagraphsInDesignJson(row.designJson)
      : markNewsletterHtmlParagraphsAsText(row.htmlBody);
    paragraphs += result.total;
    converted += result.converted;
    console.log(JSON.stringify({
      id: row.id,
      slug: row.slug,
      scope: row.scope,
      kind: row.kind,
      status: row.status,
      source: row.designJson ? 'designJson' : 'htmlBody',
      paragraphs: result.total,
      converted: result.converted,
      changed: result.converted > 0,
    }));
    if (!result.converted) continue;
    planned.push({
      id: row.id,
      slug: row.slug,
      contentRevision: row.contentRevision,
      converted: result.converted,
      total: result.total,
      source: row.designJson ? 'designJson' : 'htmlBody',
      ...(row.designJson
        ? { designJson: result.value }
        : { htmlBody: result.value }),
    });
  }

  const summary = {
    mode: apply ? 'apply' : 'dry-run',
    newsletters: rows.length,
    newslettersChanged: planned.length,
    paragraphs,
    paragraphsConverted: converted,
  };
  console.log(JSON.stringify({ summary }));
  if (!apply || !planned.length) return;

  await prisma.$transaction(async (tx) => {
    for (const update of planned) {
      const result = await tx.newsletter.updateMany({
        where: {
          id: update.id,
          contentRevision: update.contentRevision,
        },
        data: {
          ...(update.designJson !== undefined
            ? { designJson: update.designJson }
            : { htmlBody: update.htmlBody }),
          contentRevision: { increment: 1 },
        },
      });
      if (result.count !== 1) {
        throw new Error(
          `El boletín ${update.slug} cambió durante la conversión; se revirtió toda la transacción.`,
        );
      }
    }
  });

  console.log(JSON.stringify({ applied: summary }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
