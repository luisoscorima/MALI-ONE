import { BadRequestException, Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { LinkType } from '@prisma/client';
import { isBackgroundProcess } from '../../core/process-role';
import { PrismaService } from '../../core/prisma/prisma.service';
import {
  CAPTACION_MEDIUMS,
  CAPTACION_SYSTEMS,
  classifyOpportunity,
  type Captacion,
  type LinkSourceMap,
} from './educacion-captacion';

const LINKS_TTL_MS = 60_000;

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
  private links: { at: number; map: LinkSourceMap } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Etiqueta del enlace → Fuente y Campaña elegidas en ONE. */
  async linkSources(): Promise<LinkSourceMap> {
    if (this.links && Date.now() - this.links.at < LINKS_TTL_MS) return this.links.map;
    const rows = await this.prisma.shortLink.findMany({
      where: { type: LinkType.WHATSAPP },
      select: { slug: true, tags: true, leadSourceSlug: true, leadCampaign: true },
    });
    const map: LinkSourceMap = new Map();
    for (const row of rows) {
      const key = (row.tags[0] ?? row.slug).trim().toLowerCase();
      // Varios enlaces comparten etiqueta: gana el que tiene Fuente elegida.
      if (!map.get(key)?.source) map.set(key, { source: row.leadSourceSlug, campaign: row.leadCampaign });
    }
    this.links = { at: Date.now(), map };
    return map;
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
      await this.prisma.educacionCapture.update({ where: { id: capture.id }, data: captureFields(c, capture.createdAt) });
    }

    const opps = await this.prisma.educacionOpportunity.findMany({
      where: { captureSourceSlug: null, ...(opts.opportunityIds ? { id: { in: opts.opportunityIds } } : {}) },
      select: {
        id: true, channel: true, externalId: true, sourceLabel: true, payload: true, createdAt: true,
        captures: { where: { system: { not: null } }, orderBy: { createdAt: 'asc' }, take: 1 },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    for (const opp of opps) {
      const first = opp.captures[0];
      if (first) {
        await this.prisma.educacionOpportunity.update({
          where: { id: opp.id },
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
