import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LinkType, Prisma, User, UserRole } from '@prisma/client';
import type { LinkStatsDto, QrStyleDto } from '@mali-one/shared';
import { DEFAULT_QR_STYLE } from '@mali-one/shared';
import { customAlphabet } from 'nanoid';
import UAParserPkg from 'ua-parser-js';
import { PrismaService } from '../../core/prisma/prisma.service';
import { buildQrFilename } from '../../core/qr/qr-filename.util';
import {
  cloneQrStyleForCreate,
  resolveEffectiveQrStyle,
} from '../../core/qr/qr-style.util';
import { QrExportFormat, QrService } from '../../core/qr/qr.service';
import { RedisService } from '../../core/redis/redis.service';
import { S3Service } from '../../core/s3/s3.service';
import { UpdateQrStyleDto } from './dto/update-qr-style.dto';
import { ensureWhatsappRef, stripWhatsappRef } from './whatsapp-ref.util';
import archiver from 'archiver';
import type { Writable } from 'node:stream';

type UploadedFile = {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
};

const generateSlug = customAlphabet(
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  8,
);

function parseLimaDate(value: string | undefined, endExclusive = false) {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new BadRequestException('Rango de fechas inválido');

  const [, year, month, day] = match;
  const date = new Date(`${year}-${month}-${day}T05:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() + 1 !== Number(month) ||
    date.getUTCDate() !== Number(day)
  ) {
    throw new BadRequestException('Rango de fechas inválido');
  }
  if (endExclusive) date.setUTCDate(date.getUTCDate() + 1);
  return date;
}

@Injectable()
export class LinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly qr: QrService,
    private readonly s3: S3Service,
    private readonly config: ConfigService,
  ) {}

  async shortenUrl(
    user: User,
    url: string,
    customSlug?: string,
    tags?: string[],
  ) {
    const link = await this.createUrlLink(user, url, customSlug, tags);
    return this.toDto(link);
  }

  private async createUrlLink(
    user: User,
    url: string,
    customSlug?: string,
    tags?: string[],
  ) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new BadRequestException('URL inválida');
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new BadRequestException('Solo se permiten URLs http/https');
    }

    const slug = await this.resolveSlug(customSlug);
    const qrStyle = await this.initialQrStyle(user.id);
    const link = await this.prisma.shortLink.create({
      data: {
        slug,
        targetUrl: parsed.toString(),
        type: LinkType.URL,
        tags: this.normalizeTags(tags),
        qrStyle: qrStyle as unknown as Prisma.InputJsonValue,
        createdById: user.id,
      },
    });

    await this.cacheSlug(slug, link.targetUrl);
    return link;
  }

  async bulkShortenUrls(
    user: User,
    items: Array<{ url: string; customSlug?: string; tags?: string[] }>,
  ) {
    const created: Awaited<ReturnType<typeof this.toDto>>[] = [];
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 0; i < items.length; i++) {
      try {
        const link = await this.createUrlLink(
          user,
          items[i].url,
          items[i].customSlug,
          items[i].tags,
        );
        created.push(await this.toDto(link, false));
      } catch (e) {
        errors.push({
          row: i + 2,
          message: e instanceof Error ? e.message : 'Error al acortar URL',
        });
      }
    }

    return { created, errors };
  }

  async bulkCreateWhatsappLinks(
    user: User,
    items: Array<{
      phone: string;
      text?: string;
      customSlug?: string;
      tags?: string[];
    }>,
  ) {
    const created: Awaited<ReturnType<typeof this.toDto>>[] = [];
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 0; i < items.length; i++) {
      try {
        const link = await this.createWhatsappLinkRecord(
          user,
          items[i].phone,
          items[i].text,
          items[i].customSlug,
          items[i].tags,
        );
        created.push(await this.toDto(link, false));
      } catch (e) {
        errors.push({
          row: i + 2,
          message:
            e instanceof Error ? e.message : 'Error al crear enlace WhatsApp',
        });
      }
    }

    return { created, errors };
  }

  async bulkUploadFiles(user: User, files: UploadedFile[]) {
    const created: Awaited<ReturnType<typeof this.toDto>>[] = [];
    const errors: Array<{ row: number; message: string }> = [];

    for (let i = 0; i < files.length; i++) {
      try {
        const link = await this.createUploadedFileLink(user, files[i]);
        created.push(await this.toDto(link, false));
      } catch (e) {
        errors.push({
          row: i + 1,
          message: e instanceof Error ? e.message : 'Error al subir archivo',
        });
      }
    }

    return { created, errors };
  }

  async createWhatsappLink(
    user: User,
    phone: string,
    text?: string,
    customSlug?: string,
    tags?: string[],
    catalog?: {
      catalogCursoId?: string | null;
      catalogProgramaId?: string | null;
      catalogSedeId?: string | null;
      leadSourceSlug?: string | null;
      leadCampaign?: string | null;
    },
  ) {
    const link = await this.createWhatsappLinkRecord(
      user,
      phone,
      text,
      customSlug,
      tags,
      catalog,
    );
    return this.toDto(link);
  }

  private async createWhatsappLinkRecord(
    user: User,
    phone: string,
    text?: string,
    customSlug?: string,
    tags?: string[],
    catalog?: {
      catalogCursoId?: string | null;
      catalogProgramaId?: string | null;
      catalogSedeId?: string | null;
      leadSourceSlug?: string | null;
      leadCampaign?: string | null;
    },
  ) {
    const slug = await this.resolveSlug(customSlug);
    const textWithRef = ensureWhatsappRef(text, slug);
    const targetUrl = this.buildWhatsappUrl(phone, textWithRef);
    const qrStyle = await this.initialQrStyle(user.id);
    const refs = await this.resolveCatalogIds({
      catalogCursoId: catalog?.catalogCursoId ?? null,
      catalogProgramaId: catalog?.catalogProgramaId ?? null,
      catalogSedeId: catalog?.catalogSedeId ?? null,
    });

    const link = await this.prisma.shortLink.create({
      data: {
        slug,
        targetUrl,
        type: LinkType.WHATSAPP,
        tags: this.normalizeTags(tags),
        qrStyle: qrStyle as unknown as Prisma.InputJsonValue,
        createdById: user.id,
        catalogCursoId: refs.catalogCursoId,
        catalogProgramaId: refs.catalogProgramaId,
        catalogSedeId: refs.catalogSedeId,
        leadSourceSlug: await this.leadSource(catalog?.leadSourceSlug),
        leadCampaign: catalog?.leadCampaign?.trim() || null,
      },
    });

    await this.cacheSlug(slug, targetUrl);
    return link;
  }

  async uploadFile(
    user: User,
    file: UploadedFile,
    customSlug?: string,
    tags?: string[],
  ) {
    const link = await this.createUploadedFileLink(
      user,
      file,
      customSlug,
      tags,
    );
    return this.toDto(link);
  }

  private async createUploadedFileLink(
    user: User,
    file: UploadedFile,
    customSlug?: string,
    tags?: string[],
  ) {
    if (!file) {
      throw new BadRequestException('Archivo requerido');
    }

    const maxMb = Number(this.config.get('UPLOAD_MAX_MB') ?? 25);
    if (file.size > maxMb * 1024 * 1024) {
      throw new BadRequestException(`El archivo supera ${maxMb} MB`);
    }

    const key = this.s3.buildKey(file.originalname);
    const targetUrl = await this.s3.uploadFile(key, file.buffer, file.mimetype);
    const slug = await this.resolveSlug(customSlug);
    const qrStyle = await this.initialQrStyle(user.id);

    const link = await this.prisma.shortLink.create({
      data: {
        slug,
        targetUrl,
        type: LinkType.FILE,
        s3Key: key,
        fileName: file.originalname,
        mimeType: file.mimetype,
        tags: this.normalizeTags(tags),
        qrStyle: qrStyle as unknown as Prisma.InputJsonValue,
        createdById: user.id,
      },
    });

    await this.cacheSlug(slug, targetUrl);
    return link;
  }

  async whatsappCatalogOptions() {
    const [cursos, programas, sedes, fuentes] = await Promise.all([
      this.prisma.educacionCatalogCurso.findMany({
        where: { activo: true },
        orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
        select: { id: true, nombre: true },
      }),
      this.prisma.educacionCatalogPrograma.findMany({
        where: { activo: true },
        orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
        select: { id: true, nombre: true },
      }),
      this.prisma.educacionCatalogSede.findMany({
        where: { activo: true },
        orderBy: [{ sortOrder: 'asc' }, { nombre: 'asc' }],
        select: { id: true, nombre: true },
      }),
      this.prisma.educacionLeadSource.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
        select: { slug: true, label: true },
      }),
    ]);
    return { cursos, programas, sedes, fuentes: fuentes.map((f) => ({ id: f.slug, nombre: f.label })) };
  }

  async listLinks(
    user: User,
    options: {
      page: number;
      pageSize: number;
      search?: string;
      tag?: string;
      type?: string;
      createdFrom?: string;
      createdTo?: string;
      includeArchived?: boolean;
    },
  ) {
    const ownershipWhere: Prisma.ShortLinkWhereInput =
      user.role === UserRole.admin ? {} : { createdById: user.id };
    const normalizedTag = options.tag?.trim().toLowerCase();
    const search = options.search?.trim();
    const searchLower = search?.toLowerCase();
    const type = Object.values(LinkType).includes(options.type as LinkType)
      ? (options.type as LinkType)
      : undefined;
    const createdFrom = parseLimaDate(options.createdFrom);
    const createdTo = parseLimaDate(options.createdTo, true);
    if (createdFrom && createdTo && createdFrom >= createdTo) {
      throw new BadRequestException('Rango de fechas inválido');
    }

    const visibilityWhere: Prisma.ShortLinkWhereInput = options.includeArchived
      ? {}
      : { archivedAt: null };

    const tags = await this.listDistinctTags({
      createdById:
        user.role === UserRole.admin ? undefined : user.id,
      includeArchived: Boolean(options.includeArchived),
    });
    const matchingTags = searchLower
      ? tags.filter((tag) => tag.toLowerCase().includes(searchLower))
      : [];

    const where: Prisma.ShortLinkWhereInput = {
      ...ownershipWhere,
      ...visibilityWhere,
      ...(normalizedTag ? { tags: { has: normalizedTag } } : {}),
      ...(type ? { type } : {}),
      ...(createdFrom || createdTo
        ? {
            createdAt: {
              ...(createdFrom ? { gte: createdFrom } : {}),
              ...(createdTo ? { lt: createdTo } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { slug: { contains: search, mode: 'insensitive' } },
              { targetUrl: { contains: search, mode: 'insensitive' } },
              { fileName: { contains: search, mode: 'insensitive' } },
              ...(matchingTags.length
                ? [{ tags: { hasSome: matchingTags } }]
                : []),
            ],
          }
        : {}),
    };

    const [links, total] = await this.prisma.$transaction([
      this.prisma.shortLink.findMany({
        where,
        include: {
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
              qrDefaultStyle: true,
            },
          },
          catalogCurso: { select: { id: true, nombre: true } },
          catalogPrograma: { select: { id: true, nombre: true } },
          catalogSede: { select: { id: true, nombre: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (options.page - 1) * options.pageSize,
        take: options.pageSize,
      }),
      this.prisma.shortLink.count({ where }),
    ]);
    const totalPages = Math.ceil(total / options.pageSize);

    return {
      items: await Promise.all(links.map((link) => this.toDto(link, false))),
      total,
      page: options.page,
      pageSize: options.pageSize,
      totalPages,
      tags,
    };
  }

  async updateLink(
    user: User,
    id: string,
    input: {
      url?: string;
      phone?: string;
      text?: string;
      tags?: string[];
      catalogCursoId?: string | null;
      catalogProgramaId?: string | null;
      catalogSedeId?: string | null;
      leadSourceSlug?: string | null;
      leadCampaign?: string | null;
    },
  ) {
    const link = await this.findOwnedLink(user, id);
    const data: {
      targetUrl?: string;
      tags?: string[];
      catalogCursoId?: string | null;
      catalogProgramaId?: string | null;
      catalogSedeId?: string | null;
      leadSourceSlug?: string | null;
      leadCampaign?: string | null;
    } = {};

    if (input.tags !== undefined) {
      data.tags = this.normalizeTags(input.tags);
    }

    if (link.type === LinkType.WHATSAPP) {
      if (input.url !== undefined) {
        throw new BadRequestException(
          'Usa phone y text para editar enlaces de WhatsApp',
        );
      }

      if (input.phone !== undefined || input.text !== undefined) {
        const current = this.parseWhatsappFromUrl(link.targetUrl);
        const phone = input.phone ?? current.phone;
        const textRaw =
          input.text !== undefined ? input.text : current.text;
        const text = ensureWhatsappRef(textRaw, link.slug);
        data.targetUrl = this.buildWhatsappUrl(phone, text);
      }

      if (
        input.catalogCursoId !== undefined ||
        input.catalogProgramaId !== undefined ||
        input.catalogSedeId !== undefined
      ) {
        const refs = await this.resolveCatalogIds({
          catalogCursoId:
            input.catalogCursoId === undefined
              ? link.catalogCursoId
              : input.catalogCursoId,
          catalogProgramaId:
            input.catalogProgramaId === undefined
              ? link.catalogProgramaId
              : input.catalogProgramaId,
          catalogSedeId:
            input.catalogSedeId === undefined
              ? link.catalogSedeId
              : input.catalogSedeId,
        });
        data.catalogCursoId = refs.catalogCursoId;
        data.catalogProgramaId = refs.catalogProgramaId;
        data.catalogSedeId = refs.catalogSedeId;
      }
      if (input.leadSourceSlug !== undefined) data.leadSourceSlug = await this.leadSource(input.leadSourceSlug);
      if (input.leadCampaign !== undefined) data.leadCampaign = input.leadCampaign?.trim() || null;
    } else if (link.type === LinkType.URL) {
      if (input.phone !== undefined || input.text !== undefined) {
        throw new BadRequestException(
          'Usa url para editar enlaces de tipo URL',
        );
      }

      if (input.url !== undefined) {
        let parsed: URL;
        try {
          parsed = new URL(input.url);
        } catch {
          throw new BadRequestException('URL inválida');
        }

        if (!['http:', 'https:'].includes(parsed.protocol)) {
          throw new BadRequestException('Solo se permiten URLs http/https');
        }

        data.targetUrl = parsed.toString();
      }
    } else if (
      input.url !== undefined ||
      input.phone !== undefined ||
      input.text !== undefined
    ) {
      throw new BadRequestException(
        'Los enlaces de archivo solo permiten editar tags',
      );
    }

    if (Object.keys(data).length === 0) {
      throw new BadRequestException('No hay cambios para aplicar');
    }

    const updated = await this.prisma.shortLink.update({
      where: { id },
      data,
    });

    if (data.targetUrl) {
      await this.refreshCache(link.slug, data.targetUrl);
    }

    return this.toDto(updated, false);
  }

  /**
   * Oculta o devuelve el enlace a la lista. No toca la URL, la caché,
   * el QR ni el catálogo de WhatsApp.
   */
  async setLinkArchived(user: User, id: string, archived: boolean) {
    const link = await this.findOwnedLink(user, id);
    if (archived && link.archivedAt) {
      return this.toDto(link, false);
    }
    if (!archived && !link.archivedAt) {
      return this.toDto(link, false);
    }

    const updated = await this.prisma.shortLink.update({
      where: { id },
      data: { archivedAt: archived ? new Date() : null },
    });

    return this.toDto(updated, false);
  }

  async deleteLink(user: User, id: string) {
    const link = await this.prisma.shortLink.findUnique({ where: { id } });
    if (!link) {
      throw new NotFoundException('Enlace no encontrado');
    }
    if (user.role !== UserRole.admin && link.createdById !== user.id) {
      throw new NotFoundException('Enlace no encontrado');
    }

    if (link.s3Key) {
      await this.s3.deleteFile(link.s3Key);
    }
    if (link.qrLogoKey) {
      await this.s3.deleteFile(link.qrLogoKey);
    }

    await this.redis.client.del(`link:${link.slug}`);
    await this.prisma.linkClick.deleteMany({ where: { linkId: id } });
    await this.prisma.shortLink.delete({ where: { id } });
    return { ok: true };
  }

  async getQrExport(
    id: string,
    user: User,
    format: QrExportFormat = 'png',
    width = 512,
  ): Promise<{
    buffer: Buffer;
    mimeType: string;
    extension: string;
    slug: string;
    filename: string;
  }> {
    const link = await this.findOwnedLink(user, id);
    const creator = await this.prisma.user.findUnique({
      where: { id: link.createdById },
      select: { qrDefaultStyle: true },
    });
    const style = resolveEffectiveQrStyle(
      creator?.qrDefaultStyle,
      link.qrStyle,
    );
    const shortUrl = this.qr.buildShortUrl(link.slug);
    const buffer = await this.qr.generateExport(
      shortUrl,
      style,
      format,
      link.qrLogoKey,
      width,
    );

    const meta: Record<
      QrExportFormat,
      { mimeType: string; extension: string }
    > = {
      png: { mimeType: 'image/png', extension: 'png' },
      svg: { mimeType: 'image/svg+xml', extension: 'svg' },
      eps: { mimeType: 'application/postscript', extension: 'eps' },
    };

    const { mimeType, extension } = meta[format];
    return {
      buffer,
      mimeType,
      extension,
      slug: link.slug,
      filename: buildQrFilename(link.slug, link.id, extension),
    };
  }

  async streamQrExportBulk(
    user: User,
    ids: string[],
    format: Extract<QrExportFormat, 'png' | 'svg'> = 'png',
    width = 512,
    output: Writable,
  ): Promise<void> {
    const uniqueIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
    if (uniqueIds.length === 0) {
      throw new BadRequestException('Selecciona al menos un enlace');
    }
    if (uniqueIds.length > 50) {
      throw new BadRequestException('Máximo 50 QR por descarga');
    }

    const archive = archiver('zip', { zlib: { level: 9 } });
    const done = new Promise<void>((resolve, reject) => {
      archive.on('error', reject);
      archive.on('end', () => resolve());
      output.on('error', reject);
    });
    archive.pipe(output);

    const usedNames = new Set<string>();
    for (const id of uniqueIds) {
      const { buffer, extension, filename } = await this.getQrExport(
        id,
        user,
        format,
        width,
      );
      let name = filename;
      let suffix = 2;
      while (usedNames.has(name)) {
        const base = filename.slice(0, -(extension.length + 1));
        name = `${base}-${suffix}.${extension}`;
        suffix += 1;
      }
      usedNames.add(name);
      archive.append(buffer, { name });
    }

    await archive.finalize();
    await done;
  }

  async generateQrPreview(
    user: User,
    data: string,
    input: UpdateQrStyleDto,
    linkId?: string,
    logoFile?: UploadedFile,
    width = 260,
  ): Promise<Buffer> {
    const style = this.mergeQrStyle({ ...DEFAULT_QR_STYLE }, input);
    const logo = await this.resolveDraftLogo(user, linkId, logoFile, input);

    return this.qr.generatePngBuffer(
      data,
      style,
      logo.qrLogoKey,
      width,
      logo.logoOverride,
      { minRenderWidth: 280 },
    );
  }

  async getQrDefaultStyle(user: User): Promise<QrStyleDto> {
    const record = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { qrDefaultStyle: true },
    });
    return resolveEffectiveQrStyle(record?.qrDefaultStyle, null);
  }

  async saveQrDefaultStyle(user: User, input: UpdateQrStyleDto): Promise<QrStyleDto> {
    const current = await this.getQrDefaultStyle(user);
    const merged = this.mergeQrStyle(current, input);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { qrDefaultStyle: merged as unknown as Prisma.InputJsonValue },
    });
    return merged;
  }

  async updateLinkQrStyle(
    user: User,
    id: string,
    input: UpdateQrStyleDto,
    logoFile?: UploadedFile,
    saveAsDefault = false,
  ) {
    const link = await this.findOwnedLink(user, id);
    const creator = await this.prisma.user.findUnique({
      where: { id: link.createdById },
      select: { qrDefaultStyle: true },
    });
    const current = resolveEffectiveQrStyle(
      creator?.qrDefaultStyle,
      link.qrStyle,
    );
    const merged = this.mergeQrStyle(current, input);

    let qrLogoKey = link.qrLogoKey;
    const dropSavedLogo =
      !logoFile && (input.clearCustomLogo || Boolean(input.logoPreset));
    if (dropSavedLogo && qrLogoKey) {
      await this.s3.deleteFile(qrLogoKey);
      qrLogoKey = null;
    }
    if (logoFile) {
      if (qrLogoKey) {
        await this.s3.deleteFile(qrLogoKey);
      }
      const maxMb = Number(this.config.get('UPLOAD_MAX_MB') ?? 25);
      if (logoFile.size > maxMb * 1024 * 1024) {
        throw new BadRequestException(`El logo supera ${maxMb} MB`);
      }
      const key = this.s3.buildQrLogoKey(link.id, logoFile.originalname);
      await this.s3.uploadFile(key, logoFile.buffer, logoFile.mimetype);
      qrLogoKey = key;
      merged.logoPreset = null;
    }

    const updated = await this.prisma.shortLink.update({
      where: { id },
      data: {
        qrStyle: merged as unknown as Prisma.InputJsonValue,
        qrLogoKey,
      },
    });

    if (saveAsDefault) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { qrDefaultStyle: merged as unknown as Prisma.InputJsonValue },
      });
    }

    return this.toDto(updated, true, creator?.qrDefaultStyle);
  }

  async removeLinkQrLogo(user: User, id: string) {
    const link = await this.findOwnedLink(user, id);
    if (link.qrLogoKey) {
      await this.s3.deleteFile(link.qrLogoKey);
    }
    const updated = await this.prisma.shortLink.update({
      where: { id },
      data: { qrLogoKey: null },
    });
    const creator = await this.prisma.user.findUnique({
      where: { id: link.createdById },
      select: { qrDefaultStyle: true },
    });
    return this.toDto(updated, true, creator?.qrDefaultStyle);
  }

  async getLinkStats(
    user: User,
    id: string,
    days = 30,
  ): Promise<LinkStatsDto> {
    const link = await this.findOwnedLink(user, id);
    const safeDays = Math.min(Math.max(days, 1), 365);
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - (safeDays - 1));
    since.setUTCHours(0, 0, 0, 0);

    const clicks = await this.prisma.linkClick.findMany({
      where: { linkId: link.id, clickedAt: { gte: since } },
      select: {
        clickedAt: true,
        deviceType: true,
        browser: true,
        os: true,
      },
    });

    const dayMap = new Map<string, number>();
    for (let i = 0; i < safeDays; i++) {
      const d = new Date(since);
      d.setUTCDate(since.getUTCDate() + i);
      dayMap.set(d.toISOString().slice(0, 10), 0);
    }
    const deviceMap = new Map<string, number>();
    const browserMap = new Map<string, number>();
    const osMap = new Map<string, number>();

    for (const click of clicks) {
      const dateKey = click.clickedAt.toISOString().slice(0, 10);
      dayMap.set(dateKey, (dayMap.get(dateKey) ?? 0) + 1);
      deviceMap.set(
        click.deviceType,
        (deviceMap.get(click.deviceType) ?? 0) + 1,
      );
      const browser = click.browser ?? 'Desconocido';
      browserMap.set(browser, (browserMap.get(browser) ?? 0) + 1);
      const os = click.os ?? 'Desconocido';
      osMap.set(os, (osMap.get(os) ?? 0) + 1);
    }

    const toSorted = (map: Map<string, number>) =>
      [...map.entries()]
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count);

    return {
      totalClicks: link.clickCount,
      clicksByDay: [...dayMap.entries()].map(([date, count]) => ({
        date,
        count,
      })),
      devices: toSorted(deviceMap),
      browsers: toSorted(browserMap).map(({ type, count }) => ({
        name: type,
        count,
      })),
      operatingSystems: toSorted(osMap).map(({ type, count }) => ({
        name: type,
        count,
      })),
    };
  }

  async resolveRedirect(slug: string, userAgent?: string): Promise<string> {
    const link = await this.prisma.shortLink.findUnique({ where: { slug } });
    if (!link) {
      throw new NotFoundException('Enlace no encontrado');
    }

    let target = link.targetUrl;
    if (link.type === LinkType.FILE && link.s3Key) {
      target = await this.s3.getReadableUrl(link.s3Key);
    } else {
      const cached = await this.redis.client.get(`link:${slug}`);
      if (cached) {
        await this.recordClick(link.id, userAgent);
        return cached;
      }
      await this.cacheSlug(slug, target);
    }

    await this.recordClick(link.id, userAgent);
    return target;
  }

  private async recordClick(linkId: string, userAgent?: string) {
    const parsed = new UAParserPkg.UAParser(userAgent ?? '').getResult();
    const deviceType = parsed.device.type ?? 'desktop';
    const normalizedDevice =
      deviceType === 'mobile' ||
      deviceType === 'tablet' ||
      deviceType === 'wearable'
        ? deviceType
        : parsed.browser.name?.toLowerCase().includes('bot')
          ? 'bot'
          : 'desktop';

    await this.prisma.$transaction([
      this.prisma.shortLink.updateMany({
        where: { id: linkId },
        data: { clickCount: { increment: 1 } },
      }),
      this.prisma.linkClick.create({
        data: {
          linkId,
          userAgent: userAgent?.slice(0, 512) ?? null,
          deviceType: normalizedDevice,
          os: parsed.os.name
            ? `${parsed.os.name}${parsed.os.version ? ` ${parsed.os.version}` : ''}`.trim()
            : null,
          browser: parsed.browser.name
            ? `${parsed.browser.name}${parsed.browser.version ? ` ${parsed.browser.version}` : ''}`.trim()
            : null,
        },
      }),
    ]);
  }

  private async resolveDraftLogo(
    user: User,
    linkId: string | undefined,
    logoFile?: UploadedFile,
    input?: UpdateQrStyleDto,
  ): Promise<{
    qrLogoKey: string | null;
    logoOverride?: { buffer: Buffer; mimeType: string };
  }> {
    const logoOverride = logoFile
      ? { buffer: logoFile.buffer, mimeType: logoFile.mimetype }
      : undefined;
    const keepSavedLogo =
      !logoFile && !input?.logoPreset && !input?.clearCustomLogo;
    if (!linkId || !keepSavedLogo) {
      return { qrLogoKey: null, logoOverride };
    }

    const link = await this.findOwnedLink(user, linkId);
    return { qrLogoKey: link.qrLogoKey, logoOverride };
  }

  private async initialQrStyle(userId: string): Promise<QrStyleDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { qrDefaultStyle: true },
    });
    return cloneQrStyleForCreate(user?.qrDefaultStyle);
  }

  private mergeQrStyle(
    current: QrStyleDto,
    input: UpdateQrStyleDto,
  ): QrStyleDto {
    const { foregroundGradient, clearCustomLogo: _, ...rest } = input;
    const merged: QrStyleDto = { ...current, ...rest };
    if (foregroundGradient === null) {
      delete merged.foregroundGradient;
      merged.foregroundColor =
        input.foregroundColor ?? current.foregroundColor ?? '#000000';
    } else if (foregroundGradient !== undefined) {
      merged.foregroundGradient = foregroundGradient;
      delete merged.foregroundColor;
    }
    if (input.logoPreset !== undefined) {
      merged.logoPreset = input.logoPreset;
    }
    return merged;
  }

  private async cacheSlug(slug: string, targetUrl: string) {
    await this.redis.client.set(`link:${slug}`, targetUrl, 'EX', 60 * 60 * 24);
  }

  private async refreshCache(slug: string, targetUrl: string) {
    await this.redis.client.del(`link:${slug}`);
    await this.cacheSlug(slug, targetUrl);
  }

  private async findOwnedLink(user: User, id: string) {
    const link = await this.prisma.shortLink.findUnique({ where: { id } });
    if (!link) {
      throw new NotFoundException('Enlace no encontrado');
    }
    if (user.role !== UserRole.admin && link.createdById !== user.id) {
      throw new NotFoundException('Enlace no encontrado');
    }
    return link;
  }

  private async resolveCatalogIds(input: {
    catalogCursoId?: string | null;
    catalogProgramaId?: string | null;
    catalogSedeId?: string | null;
  }) {
    const catalogCursoId = this.emptyCatalogId(input.catalogCursoId);
    const catalogProgramaId = this.emptyCatalogId(input.catalogProgramaId);
    const catalogSedeId = this.emptyCatalogId(input.catalogSedeId);

    if (catalogCursoId) {
      const row = await this.prisma.educacionCatalogCurso.findUnique({
        where: { id: catalogCursoId },
        select: { id: true },
      });
      if (!row) throw new BadRequestException('El curso no está en el catálogo');
    }
    if (catalogProgramaId) {
      const row = await this.prisma.educacionCatalogPrograma.findUnique({
        where: { id: catalogProgramaId },
        select: { id: true },
      });
      if (!row) {
        throw new BadRequestException('El programa no está en el catálogo');
      }
    }
    if (catalogSedeId) {
      const row = await this.prisma.educacionCatalogSede.findUnique({
        where: { id: catalogSedeId },
        select: { id: true },
      });
      if (!row) throw new BadRequestException('La sede no está en el catálogo');
    }

    return { catalogCursoId, catalogProgramaId, catalogSedeId };
  }

  private emptyCatalogId(value: string | null | undefined) {
    const id = String(value ?? '').trim();
    return id || null;
  }

  /** Distinct tags via SQL unnest — avoids loading every ShortLink.tags array. */
  private async listDistinctTags(options: {
    createdById?: string;
    includeArchived: boolean;
  }): Promise<string[]> {
    const conditions: Prisma.Sql[] = [];
    if (options.createdById) {
      conditions.push(Prisma.sql`"createdById" = ${options.createdById}`);
    }
    if (!options.includeArchived) {
      conditions.push(Prisma.sql`"archivedAt" IS NULL`);
    }
    const whereSql =
      conditions.length > 0
        ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
        : Prisma.empty;

    const rows = await this.prisma.$queryRaw<{ tag: string }[]>(Prisma.sql`
      SELECT DISTINCT unnest(tags) AS tag
      FROM "ShortLink"
      ${whereSql}
      ORDER BY tag ASC
    `);
    return rows.map((row) => row.tag).filter(Boolean);
  }

  private normalizeTags(tags?: string[]): string[] {
    if (!tags?.length) return [];

    const normalized = tags
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean);

    const unique = [...new Set(normalized)];
    if (unique.length > 10) {
      throw new BadRequestException('Máximo 10 tags por enlace');
    }

    for (const tag of unique) {
      if (tag.length > 32) {
        throw new BadRequestException('Cada tag admite hasta 32 caracteres');
      }
      if (!/^[a-z0-9_-]+$/.test(tag)) {
        throw new BadRequestException(
          'Tags inválidos (solo minúsculas, números, _ y -)',
        );
      }
    }

    return unique;
  }

  private parseWhatsappFromUrl(targetUrl: string): {
    phone: string;
    text?: string;
  } {
    try {
      const parsed = new URL(targetUrl);
      const phone = parsed.searchParams.get('phone') ?? '';
      const text = parsed.searchParams.get('text') ?? undefined;
      return { phone, text };
    } catch {
      throw new BadRequestException('Enlace de WhatsApp inválido');
    }
  }

  private buildWhatsappUrl(phone: string, text?: string): string {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) {
      throw new BadRequestException(
        'Número inválido (8-15 dígitos con código de país)',
      );
    }

    const params = new URLSearchParams({ phone: digits });
    const message = text?.trim();
    if (message) {
      params.set('text', message);
    }

    return `https://api.whatsapp.com/send?${params.toString()}`;
  }

  /**
   * Catálogo WHATSAPP para mali-whatsapp (match por ref/texto).
   * Incluye enlaces archivados: archivar solo los oculta en la lista.
   */
  async listWhatsappCatalog(): Promise<
    Array<{
      slug: string;
      text: string;
      text_normalized: string;
      tags: string[];
      phone: string;
      curso: string | null;
      programa: string | null;
      sede: string | null;
    }>
  > {
    const links = await this.prisma.shortLink.findMany({
      where: { type: LinkType.WHATSAPP },
      orderBy: { slug: 'asc' },
      select: {
        slug: true,
        targetUrl: true,
        tags: true,
        catalogCurso: { select: { nombre: true } },
        catalogPrograma: { select: { nombre: true } },
        catalogSede: { select: { nombre: true } },
      },
    });

    return links.map((link) => {
      const parsed = this.parseWhatsappFromUrl(link.targetUrl);
      const text = String(parsed.text ?? '');
      return {
        slug: link.slug,
        text,
        text_normalized: this.normalizeWhatsappText(stripWhatsappRef(text)),
        tags: link.tags,
        phone: parsed.phone,
        curso: link.catalogCurso?.nombre ?? null,
        programa: link.catalogPrograma?.nombre ?? null,
        sede: link.catalogSede?.nombre ?? null,
      };
    });
  }

  /**
   * Deja `ref:{slug} ·` al inicio de todos los links WHATSAPP existentes.
   * También corrige los que aún lo tienen al final.
   * Idempotente: no cambia filas que ya tienen el ref correcto.
   */
  async backfillWhatsappRefs(): Promise<{
    updated: number;
    skipped: number;
    total: number;
  }> {
    const links = await this.prisma.shortLink.findMany({
      where: { type: LinkType.WHATSAPP },
      select: { id: true, slug: true, targetUrl: true },
    });

    let updated = 0;
    let skipped = 0;

    for (const link of links) {
      const current = this.parseWhatsappFromUrl(link.targetUrl);
      if (!current.phone) {
        skipped += 1;
        continue;
      }
      const nextText = ensureWhatsappRef(current.text, link.slug);
      const nextUrl = this.buildWhatsappUrl(current.phone, nextText);
      if (nextUrl === link.targetUrl) {
        skipped += 1;
        continue;
      }
      await this.prisma.shortLink.update({
        where: { id: link.id },
        data: { targetUrl: nextUrl },
      });
      await this.refreshCache(link.slug, nextUrl);
      updated += 1;
    }

    return { updated, skipped, total: links.length };
  }

  normalizeWhatsappText(text: string): string {
    return String(text ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private async resolveSlug(customSlug?: string): Promise<string> {
    const slug = customSlug?.trim() || generateSlug();
    if (!/^[a-zA-Z0-9_-]{3,32}$/.test(slug)) {
      throw new BadRequestException(
        'Slug inválido (3-32 caracteres alfanuméricos, _ o -)',
      );
    }

    const exists = await this.prisma.shortLink.findUnique({ where: { slug } });
    if (exists) {
      throw new BadRequestException('El slug ya está en uso');
    }
    return slug;
  }

  private async toDto(
    link: {
      id: string;
      slug: string;
      targetUrl: string;
      type: LinkType;
      s3Key: string | null;
      fileName: string | null;
      mimeType: string | null;
      qrStyle: unknown;
      qrLogoKey: string | null;
      clickCount: number;
      createdAt: Date;
      archivedAt: Date | null;
      tags: string[];
      catalogCurso?: { id: string; nombre: string } | null;
      catalogPrograma?: { id: string; nombre: string } | null;
      catalogSede?: { id: string; nombre: string } | null;
      leadSourceSlug?: string | null;
      leadCampaign?: string | null;
      createdById?: string;
      createdBy?: {
        id: string;
        name: string;
        email: string;
        qrDefaultStyle?: unknown;
      };
    },
    includeQr = true,
    userDefaultStyle?: unknown,
  ) {
    let defaultStyle = userDefaultStyle;
    if (defaultStyle === undefined && link.createdBy?.qrDefaultStyle !== undefined) {
      defaultStyle = link.createdBy.qrDefaultStyle;
    } else if (defaultStyle === undefined && link.createdById) {
      const creator = await this.prisma.user.findUnique({
        where: { id: link.createdById },
        select: { qrDefaultStyle: true },
      });
      defaultStyle = creator?.qrDefaultStyle;
    }

    const effectiveStyle = resolveEffectiveQrStyle(defaultStyle, link.qrStyle);
    const shortUrl = this.qr.buildShortUrl(link.slug);
    const qrBase64 = includeQr
      ? await this.qr.generateForUrl(
          shortUrl,
          effectiveStyle,
          link.qrLogoKey,
        )
      : undefined;

    return {
      id: link.id,
      slug: link.slug,
      targetUrl: link.targetUrl,
      shortUrl,
      type: link.type,
      fileName: link.fileName,
      mimeType: link.mimeType,
      s3Key: link.s3Key,
      clickCount: link.clickCount,
      createdAt: link.createdAt.toISOString(),
      archivedAt: link.archivedAt?.toISOString() ?? null,
      createdBy: link.createdBy
        ? {
            id: link.createdBy.id,
            name: link.createdBy.name,
            email: link.createdBy.email,
          }
        : undefined,
      tags: link.tags,
      catalogCurso: link.catalogCurso ?? null,
      catalogPrograma: link.catalogPrograma ?? null,
      catalogSede: link.catalogSede ?? null,
      leadSourceSlug: link.leadSourceSlug ?? null,
      leadCampaign: link.leadCampaign ?? null,
      qrStyle: effectiveStyle,
      qrLogoKey: link.qrLogoKey,
      qrBase64,
    };
  }

  /** Fuente elegida en el enlace: debe existir en la lista de fuentes de CRM Educación. */
  private async leadSource(slug?: string | null) {
    const value = slug?.trim();
    if (!value) return null;
    const found = await this.prisma.educacionLeadSource.findUnique({ where: { slug: value } });
    if (!found) throw new BadRequestException('Fuente no válida');
    return found.slug;
  }
}
