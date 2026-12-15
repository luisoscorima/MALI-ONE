import { BadRequestException, Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LinkType, Prisma } from '@prisma/client';
import { isBackgroundProcess } from '../../core/process-role';
import { PrismaService } from '../../core/prisma/prisma.service';
import { normalizeWhatsappText, stripWhatsappRef, type WhatsappLinkCatalogItem } from '../links/whatsapp-ref.util';
import {
  CAPTACION_MEDIUMS,
  CAPTACION_SYSTEMS,
  classifyOpportunity,
  type Captacion,
  type LinkSourceMap,
} from './educacion-captacion';

const LINKS_TTL_MS = 60_000;

/** Texto prellenado de un enlace wa.me / api.whatsapp.com (parámetro text). */
function prefilledText(url: string) {
  try {
    return new URL(url).searchParams.get('text') ?? '';
  } catch {
    return '';
  }
}

function validDate(value: unknown) {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Datos de captación listos para guardar en la llegada (EducacionCapture). */
export function captureFields(c: Captacion, at: Date) {
  return { system: c.system, sourceSlug: c.source, medium: c.medium, campaign: c.campaign, detail: c.detail, arrivedAt: at };
}

/** Datos de captación listos para guardar en el ciclo (copia de la primera llegada). */
export function opportunityCaptureFields(c: Captacion, at: Date) {
  return {
    captureSourceSlug: c.source, captureMedium: c.medium, captureCampaign: c.campaign,
    captureDetail: c.detail, captureSystem: c.system, captureAt: at,
  };
}

/**
 * Llena la captación de cada ciclo con el mismo código para leads nuevos y para los que ya existían:
 * lo que no se calculó al crear se completa en la siguiente pasada (cron o «Rellenar captación»).
 */
@Injectable()
export class EducacionCaptacionService {
  private links: { at: number; map: LinkSourceMap; catalog: WhatsappLinkCatalogItem[] } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Etiqueta del enlace → Fuente y Campaña elegidas en ONE. */
  async linkSources(): Promise<LinkSourceMap> {
    return (await this.loadLinks()).map;
  }

  /** Enlaces de WhatsApp de ONE con su texto prellenado, para reconocerlos en el primer mensaje. */
  async linkCatalog(): Promise<WhatsappLinkCatalogItem[]> {
    return (await this.loadLinks()).catalog;
  }

  private async loadLinks() {
    if (this.links && Date.now() - this.links.at < LINKS_TTL_MS) return this.links;
    const rows = await this.prisma.shortLink.findMany({
      where: { type: LinkType.WHATSAPP },
      orderBy: { slug: 'asc' },
      select: {
        slug: true, tags: true, targetUrl: true, leadSourceSlug: true, leadCampaign: true,
        catalogCurso: { select: { nombre: true } }, catalogPrograma: { select: { nombre: true } }, catalogSede: { select: { nombre: true } },
      },
    });
    const map: LinkSourceMap = new Map();
    const catalog: WhatsappLinkCatalogItem[] = [];
    for (const row of rows) {
      const key = (row.tags[0] ?? row.slug).trim().toLowerCase();
      // Varios enlaces comparten etiqueta: gana el que tiene Fuente elegida.
      if (!map.get(key)?.source) map.set(key, { source: row.leadSourceSlug, campaign: row.leadCampaign });
      map.set(`ref:${row.slug.toLowerCase()}`, { source: row.leadSourceSlug, campaign: row.leadCampaign });
      catalog.push({
        slug: row.slug, tags: row.tags, text_normalized: normalizeWhatsappText(stripWhatsappRef(prefilledText(row.targetUrl))),
        curso: row.catalogCurso?.nombre ?? null, programa: row.catalogPrograma?.nombre ?? null, sede: row.catalogSede?.nombre ?? null,
      });
    }
    this.links = { at: Date.now(), map, catalog };
    return this.links;
  }

  async classify(opp: Parameters<typeof classifyOpportunity>[0], chosenSource?: string | null) {
    return classifyOpportunity(opp, await this.linkSources(), chosenSource);
  }

  async sources(includeInactive = false) {
    return this.prisma.educacionLeadSource.findMany({
      where: includeInactive ? {} : { active: true },
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    });
  }

  async catalog() {
    const sources = await this.sources(true);
    return {
      sources: sources.map(s => ({ slug: s.slug, label: s.label, active: s.active, sort_order: s.sortOrder })),
      mediums: Object.entries(CAPTACION_MEDIUMS).map(([slug, label]) => ({ slug, label })),
      systems: Object.entries(CAPTACION_SYSTEMS).map(([slug, label]) => ({ slug, label })),
    };
  }

  /**
   * Leads, ventas y monto por Fuente y Campaña, de los ciclos cuya captación cae entre `from` y `to` (días de Lima, inclusive).
   * Venta = ciclo con al menos una venta no anulada; monto = lo acordado en esas ventas.
   */
  async report(input: { from: string; to: string; category?: string }) {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    if (!day.test(input.from) || !day.test(input.to)) throw new BadRequestException('Fechas en formato AAAA-MM-DD');
    const from = new Date(`${input.from}T00:00:00-05:00`);
    const to = new Date(new Date(`${input.to}T00:00:00-05:00`).getTime() + 86_400_000);
    const category = ['ca', 'ep', 'general'].includes(input.category ?? '') ? Prisma.sql`and o.category = ${input.category}` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<Array<{ source: string | null; label: string | null; campaign: string | null; leads: bigint; sales: bigint; amount: Prisma.Decimal | null }>>`
      select o."captureSourceSlug" as source, ls.label, nullif(trim(o."captureCampaign"), '') as campaign,
        count(distinct o.id) as leads, count(distinct case when s.id is not null then o.id end) as sales, sum(s."amountAgreed") as amount
      from "EducacionOpportunity" o
      left join "EducacionLeadSource" ls on ls.slug = o."captureSourceSlug"
      -- Las ventas antiguas solo guardan el ciclo de mali-whatsapp.
      left join "EducacionSale" s on s.status <> 'cancelled'
        and (s."opportunityId" = o.id or (s."opportunityId" is null and s."waCycleId" = o."waCycleId"))
      where o."captureAt" >= ${from} and o."captureAt" < ${to} ${category}
      group by 1, 2, 3
      order by 4 desc, 1, 3`;
    return {
      from: input.from, to: input.to,
      rows: rows.map(row => ({
        source: row.source ?? 'sin_dato', source_label: row.label ?? row.source ?? 'Sin dato', campaign: row.campaign,
        leads: Number(row.leads), sales: Number(row.sales), amount: Number(row.amount ?? 0),
      })),
    };
  }

  async saveSource(input: { slug?: string; label: string; active?: boolean; sortOrder?: number }) {
    const label = input.label.trim();
    if (!label) throw new BadRequestException('Indica el nombre de la fuente');
    const slug = (input.slug ?? label).trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
    if (!slug) throw new BadRequestException('Nombre de fuente inválido');
    return this.prisma.educacionLeadSource.upsert({
      where: { slug },
      create: { slug, label, active: input.active ?? true, sortOrder: input.sortOrder ?? 100 },
      update: { label, ...(input.active == null ? {} : { active: input.active }), ...(input.sortOrder == null ? {} : { sortOrder: input.sortOrder }) },
    });
  }

  /** Captación de un ciclo recién creado (no espera a la pasada periódica). */
  async fillOne(opportunityId: string) {
    await this.fill({ opportunityIds: [opportunityId] });
  }

  @Cron('0 * * * * *')
  async cronFill() {
    if (!isBackgroundProcess()) return;
    await this.fill({ limit: 500 });
  }

  /** Clasifica llegadas sin datos y copia la primera llegada al ciclo. Idempotente. */
  async fill(opts: { limit?: number; opportunityIds?: string[] } = {}) {
    const limit = Math.min(5000, Math.max(1, opts.limit ?? 500));
    const byOpp = opts.opportunityIds ? { opportunityId: { in: opts.opportunityIds } } : {};
    const captures = await this.prisma.educacionCapture.findMany({
      where: { system: null, ...byOpp },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    for (const capture of captures) {
      const c = await this.classify({
        channel: capture.sourceChannel,
        externalId: `${capture.sourceChannel}:${capture.externalId}`,
        sourceLabel: capture.sourceLabel,
        payload: capture.payload,
        createdAt: capture.createdAt,
      }, capture.sourceSlug);
      // Llegada de mali-whatsapp: vale su fecha real, no la de recepción en ONE.
      const at = capture.sourceChannel === 'wa_mirror'
        ? validDate((capture.payload as Record<string, unknown> | null)?.occurred_at) ?? capture.createdAt
        : capture.createdAt;
      await this.prisma.educacionCapture.update({ where: { id: capture.id }, data: captureFields(c, at) });
    }

    const opps = await this.prisma.educacionOpportunity.findMany({
      where: { captureSourceSlug: null, ...(opts.opportunityIds ? { id: { in: opts.opportunityIds } } : {}) },
      select: {
        id: true, channel: true, externalId: true, sourceLabel: true, payload: true, createdAt: true,
        captures: { orderBy: { createdAt: 'asc' }, take: 1 },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    for (const opp of opps) {
      const first = opp.captures[0];
      if (first) {
        if (!first.system) continue; // La primera llegada aún espera su tanda de clasificación.
        await this.prisma.educacionOpportunity.update({
          where: { id: opp.id, captureSourceSlug: null },
          data: {
            captureSourceSlug: first.sourceSlug, captureMedium: first.medium, captureCampaign: first.campaign,
            captureDetail: first.detail, captureSystem: first.system, captureAt: first.arrivedAt ?? first.createdAt,
          },
        });
        continue;
      }
      // Sin llegada guardada (Prospectia, alta nativa): la llegada es el propio ciclo.
      const c = await this.classify(opp);
      await this.prisma.$transaction([
        this.prisma.educacionCapture.upsert({
          where: { sourceChannel_externalId: { sourceChannel: opp.channel, externalId: `opp:${opp.id}` } },
          create: {
            sourceChannel: opp.channel, externalId: `opp:${opp.id}`, opportunityId: opp.id,
            sourceLabel: opp.sourceLabel, ...captureFields(c, opp.createdAt),
          },
          update: captureFields(c, opp.createdAt),
        }),
        this.prisma.educacionOpportunity.update({ where: { id: opp.id }, data: opportunityCaptureFields(c, opp.createdAt) }),
      ]);
    }
    const pending = await this.prisma.educacionOpportunity.count({ where: { captureSourceSlug: null } });
    return { captures: captures.length, opportunities: opps.length, pending };
  }
}
