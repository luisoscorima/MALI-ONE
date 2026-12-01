import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { PamWelcomeDeliveryStatus } from '@mali-one/shared';
import type { PamRegistration, SesEventType } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { WhatsappCrmClientService } from '../crm/whatsapp-crm-client.service';

const EMAIL_DELIVERY_BY_EVENT = {
  bounce: 'bounced',
  reject: 'failed',
  rendering_failure: 'failed',
  delivery: 'delivered',
} as const;

@Injectable()
export class CrmPamService {
  private readonly logger = new Logger(CrmPamService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crm: WhatsappCrmClientService,
  ) {}

  async listContacts(query: {
    q?: string;
    segment?: string;
    attr_key?: string;
    attr_value?: string;
    has_email?: boolean;
    page?: number;
    limit?: number;
  }) {
    if (!this.crm.configured) {
      throw new BadRequestException(
        'WhatsApp CRM no configurado (WHATSAPP_CRM_BASE_URL / TOKEN)',
      );
    }
    return this.crm.fetchContacts({
      area: 'pam',
      q: query.q,
      segment: query.segment,
      attr_key: query.attr_key,
      attr_value: query.attr_value,
      has_email: query.has_email,
      page: query.page ?? 1,
      limit: query.limit ?? 100,
    });
  }

  listAttributeDefinitions() {
    if (!this.crm.configured) {
      throw new BadRequestException('WhatsApp CRM no configurado');
    }
    return this.crm.fetchAttributeDefinitions('pam');
  }

  listSegments() {
    if (!this.crm.configured) {
      throw new BadRequestException('WhatsApp CRM no configurado');
    }
    return this.crm.fetchSegments('pam');
  }

  createAttributeDefinition(dto: {
    scope: 'area' | 'segment';
    segment_slug?: string;
    slug: string;
    label: string;
    field_type?: string;
    sort_order?: number;
    required?: boolean;
  }) {
    if (!this.crm.configured) {
      throw new BadRequestException('WhatsApp CRM no configurado');
    }
    return this.crm.createAttributeDefinition({ area: 'pam', ...dto });
  }

  updateAttributeDefinition(
    id: number,
    dto: {
      label: string;
      field_type?: string;
      sort_order?: number;
      required?: boolean;
      active?: boolean;
    },
  ) {
    if (!this.crm.configured) {
      throw new BadRequestException('WhatsApp CRM no configurado');
    }
    return this.crm.updateAttributeDefinition(id, dto, 'pam');
  }

  patchContact(
    contactId: number,
    dto: {
      name?: string;
      last_name?: string;
      email?: string | null;
      dni?: string | null;
      opt_in?: boolean;
      opt_in_email?: boolean;
      segment_slugs?: string[];
      attributes?: Record<string, string>;
    },
  ) {
    if (!this.crm.configured) {
      throw new BadRequestException('WhatsApp CRM no configurado');
    }
    return this.crm.patchContact(contactId, dto, 'pam');
  }

  async listPayments(query: { page?: number; limit?: number } = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const [total, items] = await Promise.all([
      this.prisma.pamRegistration.count(),
      this.prisma.pamRegistration.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      items: await this.withWelcomeDelivery(items),
      total,
      page,
      limit,
      pages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getPayment(id: string) {
    const payment = await this.prisma.pamRegistration.findUnique({ where: { id } });
    if (!payment) throw new NotFoundException('Pago PAM no encontrado');
    const [updated] = await this.withWelcomeDelivery([payment]);
    return updated;
  }

  private async withWelcomeDelivery(items: PamRegistration[]) {
    const emailIds = items.flatMap((item) => item.welcomeEmailMessageId ?? []);
    const whatsappIds = items.flatMap((item) => item.welcomeWhatsappMessageId ?? []);
    const [emailEvents, whatsappStatuses] = await Promise.all([
      emailIds.length ? this.prisma.sesEventRecord.groupBy({
        by: ['messageId', 'type'],
        where: {
          messageId: { in: emailIds },
          type: { in: ['bounce', 'reject', 'rendering_failure', 'delivery'] },
        },
      }) : [],
      whatsappIds.length ? this.crm.fetchPamWelcomeDelivery(whatsappIds).catch((error: unknown) => {
        this.logger.warn(`Consulta de entrega WhatsApp PAM fallida: ${String(error)}`);
        return null;
      }) : [],
    ]);

    const typesByEmail = new Map<string, Set<SesEventType>>();
    for (const event of emailEvents) {
      if (!event.messageId) continue;
      const types = typesByEmail.get(event.messageId) ?? new Set<SesEventType>();
      types.add(event.type);
      typesByEmail.set(event.messageId, types);
    }
    const statusesByWhatsapp = new Map(whatsappStatuses?.map((row) => [
      row.whatsapp_message_id, row.status,
    ]));

    return items.map((item) => {
      const { welcomeEmailMessageId, welcomeWhatsappMessageId, welcomeWhatsappFailed, ...payment } = item;
      const types = welcomeEmailMessageId ? typesByEmail.get(welcomeEmailMessageId) : undefined;
      const event = (Object.keys(EMAIL_DELIVERY_BY_EVENT) as Array<keyof typeof EMAIL_DELIVERY_BY_EVENT>)
        .find((type) => types?.has(type));

      let welcomeEmailDelivery: PamWelcomeDeliveryStatus;
      if (event) welcomeEmailDelivery = EMAIL_DELIVERY_BY_EVENT[event];
      else if (payment.welcomeEmail === 'ERROR_TEMP') welcomeEmailDelivery = 'failed';
      else if (payment.welcomeEmail === 'ERROR_DATOS') welcomeEmailDelivery = 'invalid';
      else if (welcomeEmailMessageId) welcomeEmailDelivery = 'sent';
      else welcomeEmailDelivery = payment.welcomeEmail === 'ENVIADO' ? 'untracked' : 'pending';

      let welcomeWhatsappDelivery: PamWelcomeDeliveryStatus;
      if (welcomeWhatsappFailed) welcomeWhatsappDelivery = 'failed';
      else if (!welcomeWhatsappMessageId) {
        welcomeWhatsappDelivery = payment.mpStatus === 'approved' || payment.mpStatus === 'authorized'
          ? 'untracked'
          : 'pending';
      } else if (!whatsappStatuses) welcomeWhatsappDelivery = 'unavailable';
      else {
        const status = statusesByWhatsapp.get(welcomeWhatsappMessageId);
        if (status === 'delivered' || status === 'read') welcomeWhatsappDelivery = 'delivered';
        else if (status === 'failed') welcomeWhatsappDelivery = 'failed';
        else if (status === 'sent' || status === 'accepted') welcomeWhatsappDelivery = 'sent';
        else welcomeWhatsappDelivery = 'unavailable';
      }
      return { ...payment, welcomeEmailDelivery, welcomeWhatsappDelivery };
    });
  }

  async ensureDefaultPaymentMethod() {
    await this.prisma.pamPaymentMethod.upsert({
      where: { slug: 'mercado_pago' },
      create: {
        slug: 'mercado_pago',
        label: 'Mercado Pago',
        active: true,
        system: true,
        sortOrder: 0,
      },
      update: { system: true },
    });
  }

  async listPaymentMethods(includeInactive = true) {
    await this.ensureDefaultPaymentMethod();
    return this.prisma.pamPaymentMethod.findMany({
      where: includeInactive ? undefined : { active: true },
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    });
  }

  private slugifyPaymentMethod(label: string, explicit?: string) {
    const base = String(explicit ?? label)
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 64);
    if (!base) {
      throw new BadRequestException('Slug de medio de pago inválido');
    }
    return base;
  }

  async createPaymentMethod(dto: {
    label: string;
    slug?: string;
    active?: boolean;
    sortOrder?: number;
  }) {
    const label = dto.label.trim();
    if (!label) throw new BadRequestException('Nombre requerido');
    const slug = this.slugifyPaymentMethod(label, dto.slug);
    if (slug === 'mercado_pago') {
      throw new BadRequestException(
        'Mercado Pago ya existe como medio de pago del sistema',
      );
    }
    try {
      return await this.prisma.pamPaymentMethod.create({
        data: {
          slug,
          label,
          active: dto.active ?? true,
          system: false,
          sortOrder: dto.sortOrder ?? 100,
        },
      });
    } catch {
      throw new BadRequestException(`Ya existe un medio de pago con slug "${slug}"`);
    }
  }

  async updatePaymentMethod(
    id: string,
    dto: { label?: string; active?: boolean; sortOrder?: number },
  ) {
    const existing = await this.prisma.pamPaymentMethod.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Medio de pago no encontrado');
    if (existing.system && dto.active === false) {
      throw new BadRequestException(
        'No se puede desactivar Mercado Pago (medio de sistema)',
      );
    }
    return this.prisma.pamPaymentMethod.update({
      where: { id },
      data: {
        ...(dto.label !== undefined ? { label: dto.label.trim() } : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });
  }

  async deletePaymentMethod(id: string) {
    const existing = await this.prisma.pamPaymentMethod.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Medio de pago no encontrado');
    if (existing.system) {
      throw new BadRequestException(
        'No se puede eliminar Mercado Pago (medio de sistema)',
      );
    }
    const inUse = await this.prisma.pamRegistration.count({
      where: { paymentMethod: existing.slug },
    });
    if (inUse > 0) {
      throw new BadRequestException(
        `Hay ${inUse} pago(s) con este medio. Desactívalo en lugar de eliminarlo.`,
      );
    }
    await this.prisma.pamPaymentMethod.delete({ where: { id } });
    return { ok: true };
  }

  async resolvePaymentMethodSlug(slug?: string) {
    await this.ensureDefaultPaymentMethod();
    const value = String(slug ?? 'mercado_pago').trim() || 'mercado_pago';
    const method = await this.prisma.pamPaymentMethod.findUnique({
      where: { slug: value },
    });
    if (!method || !method.active) {
      throw new BadRequestException(
        `Medio de pago inválido o inactivo: "${value}"`,
      );
    }
    return method.slug;
  }

  async createPayment(dto: {
    nombres: string;
    apellidos: string;
    dni: string;
    celular: string;
    correo: string;
    direccion?: string;
    ciudad?: string;
    distrito?: string;
    genero?: string;
    fechaNacimiento?: string;
    comoTeEnteraste?: string;
    plan: string;
    frecuencia: string;
    paymentMethod?: string;
    checkoutUrl?: string;
    mpStatus?: string;
    expiryDate?: string;
    aceptaPrivacidad?: boolean;
  }) {
    if (!this.crm.configured) {
      throw new BadRequestException('WhatsApp CRM no configurado');
    }

    const paymentMethod = await this.resolvePaymentMethodSlug(dto.paymentMethod);

    const created = await this.prisma.pamRegistration.create({
      data: {
        nombres: dto.nombres.trim(),
        apellidos: dto.apellidos.trim(),
        dni: dto.dni.trim(),
        celular: dto.celular.trim(),
        correo: dto.correo.trim().toLowerCase(),
        direccion: dto.direccion?.trim() || null,
        ciudad: dto.ciudad?.trim() || null,
        distrito: dto.distrito?.trim() || null,
        genero: dto.genero?.trim() || null,
        fechaNacimiento: dto.fechaNacimiento?.trim() || null,
        comoTeEnteraste: dto.comoTeEnteraste?.trim() || null,
        plan: dto.plan.trim(),
        frecuencia: dto.frecuencia.trim(),
        paymentMethod,
        checkoutUrl: dto.checkoutUrl?.trim() || null,
        aceptaPrivacidad: dto.aceptaPrivacidad ?? true,
        mpStatus: dto.mpStatus
          ? (dto.mpStatus as import('@prisma/client').PamMpStatus)
          : null,
        expiryDate: dto.expiryDate ? new Date(dto.expiryDate) : null,
      },
    });

    await this.crm.syncPamRegistrationAsync(created);
    return created;
  }

  /** Vincula un pago concreto al contacto WA (payment_id = este registro). */
  async linkPayment(paymentId: string) {
    const reg = await this.prisma.pamRegistration.findUnique({
      where: { id: paymentId },
    });
    if (!reg) throw new NotFoundException('Pago no encontrado');
    if (!this.crm.configured) {
      throw new BadRequestException('WhatsApp CRM no configurado');
    }
    await this.crm.syncPamRegistrationAsync(reg);
    return { ok: true, paymentId: reg.id, phone: reg.celular };
  }

  /**
   * Por cada teléfono con pagos, vincula el PamRegistration más reciente
   * (createdAt) al contacto WhatsApp vía payment_id.
   */
  async linkPaymentsByPhone() {
    if (!this.crm.configured) {
      throw new BadRequestException('WhatsApp CRM no configurado');
    }
    const regs = await this.prisma.pamRegistration.findMany({
      orderBy: { createdAt: 'desc' },
    });
    const latestByPhone = new Map<string, (typeof regs)[number]>();
    for (const reg of regs) {
      const phone = this.crm.toE164Pe(reg.celular);
      if (!phone) continue;
      if (!latestByPhone.has(phone)) {
        latestByPhone.set(phone, reg);
      }
    }

    let linked = 0;
    const errors: Array<{ paymentId: string; error: string }> = [];
    for (const reg of latestByPhone.values()) {
      try {
        await this.crm.syncPamRegistrationAsync(reg);
        linked += 1;
      } catch (err) {
        errors.push({
          paymentId: reg.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return {
      ok: true,
      linked,
      phones: latestByPhone.size,
      errors,
    };
  }

}
