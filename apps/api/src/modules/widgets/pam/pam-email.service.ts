import { Injectable, Logger } from '@nestjs/common';
import { PamEmailStatus, PamMpStatus, PamRegistration } from '@prisma/client';
import { EmailDeliveryService } from '../../../core/email-delivery/email-delivery.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { MP_CONFIRMED } from './pam-widgets.service';

const DIAS_ANTES_AVISO = 5;
const PAM_EMAIL_SENDER = {
  fromEmail: 'pam@mali.pe',
  fromName: 'Programa Amigos del MALI',
};

/** Off hasta integración MP de renovaciones. Reactivar el cron cambiando a true. */
const EXPIRY_NOTICES_AUTO_ENABLED = false;

export type PamExpiryNoticeCandidate = {
  id: string;
  nombres: string;
  apellidos: string;
  correo: string;
  plan: string;
  frecuencia: string;
  mpStatus: PamMpStatus | null;
  expiryDate: Date;
};

@Injectable()
export class PamEmailService {
  private readonly logger = new Logger(PamEmailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailDelivery: EmailDeliveryService,
  ) {}

  private expiryWindow() {
    const now = new Date();
    const limit = new Date(now);
    limit.setDate(limit.getDate() + DIAS_ANTES_AVISO);
    return { now, limit };
  }

  private async findExpiryCandidates(take?: number) {
    const { now, limit } = this.expiryWindow();
    return this.prisma.pamRegistration.findMany({
      where: {
        expiryNotice: PamEmailStatus.PENDIENTE,
        mpStatus: { in: MP_CONFIRMED as PamMpStatus[] },
        expiryDate: { lte: limit, gte: now },
      },
      orderBy: { expiryDate: 'asc' },
      ...(take != null ? { take } : {}),
    });
  }

  async sendWelcomeIfNeeded(registrationId: string) {
    const reg = await this.prisma.pamRegistration.findUnique({
      where: { id: registrationId },
    });
    if (!reg || reg.welcomeEmail !== PamEmailStatus.PENDIENTE) return;
    if (!reg.mpStatus || !MP_CONFIRMED.includes(reg.mpStatus)) return;
    await this.sendWelcome(reg);
  }

  async resendWelcome(reg: PamRegistration) {
    await this.sendWelcome(reg);
  }

  async sendPendingWelcomeEmails() {
    const rows = await this.prisma.pamRegistration.findMany({
      where: {
        welcomeEmail: PamEmailStatus.PENDIENTE,
        mpStatus: { in: MP_CONFIRMED as PamMpStatus[] },
      },
      take: 50,
    });
    for (const reg of rows) {
      await this.sendWelcome(reg);
    }
  }

  async sendPendingExpiryNotices() {
    if (!EXPIRY_NOTICES_AUTO_ENABLED) {
      this.logger.debug(
        'Avisos de caducidad automáticos desactivados (EXPIRY_NOTICES_AUTO_ENABLED)',
      );
      return { skipped: true as const, reason: 'disabled' as const };
    }
    return this.sendExpiryNoticesBatch(50);
  }

  async previewExpiryNotices() {
    const { now, limit } = this.expiryWindow();
    const rows = await this.findExpiryCandidates();
    const candidates: PamExpiryNoticeCandidate[] = rows
      .filter((r): r is typeof r & { expiryDate: Date } => r.expiryDate != null)
      .map((r) => ({
        id: r.id,
        nombres: r.nombres,
        apellidos: r.apellidos,
        correo: r.correo,
        plan: r.plan,
        frecuencia: r.frecuencia,
        mpStatus: r.mpStatus,
        expiryDate: r.expiryDate,
      }));

    return {
      diasAntes: DIAS_ANTES_AVISO,
      autoEnabled: EXPIRY_NOTICES_AUTO_ENABLED,
      windowFrom: now.toISOString(),
      windowTo: limit.toISOString(),
      total: candidates.length,
      candidates,
    };
  }

  async sendExpiryNoticesManual() {
    return this.sendExpiryNoticesBatch();
  }

  private async sendExpiryNoticesBatch(take?: number) {
    const rows = await this.findExpiryCandidates(take);
    let sent = 0;
    let errors = 0;
    let skipped = 0;

    for (const reg of rows) {
      const result = await this.sendExpiryNotice(reg);
      if (result === 'sent') sent += 1;
      else if (result === 'error') errors += 1;
      else skipped += 1;
    }

    return { total: rows.length, sent, errors, skipped };
  }

  private async sendWelcome(reg: PamRegistration) {
    if (!this.isValidEmail(reg.correo)) {
      await this.setWelcomeStatus(reg.id, PamEmailStatus.ERROR_DATOS);
      return;
    }

    if (!this.emailDelivery.status.configured) {
      this.logger.warn('SES no configurado; omitiendo correo de bienvenida PAM');
      return;
    }

    let messageId: string | null;
    try {
      ({ messageId } = await this.emailDelivery.sendHtml({
        ...PAM_EMAIL_SENDER,
        to: reg.correo,
        subject: 'Bienvenido al Programa Amigos del MALI',
        html: `<p>¡Bienvenido/a al Programa Amigos del MALI!</p>
<p>Nos alegra mucho darte la bienvenida a la comunidad PAM. 💙</p>
<p>Desde ahora podrás disfrutar de una serie de beneficios especiales pensados para que vivas el MALI de una manera más cercana y participativa.</p>
<p><strong>🎟️ Algunos de tus beneficios</strong></p>
<p>Como miembro del PAM podrás disfrutar, entre otros, de:</p>
<ul>
<li>Ingreso gratuito al MALI durante la vigencia de tu membresía.</li>
<li>Descuentos en talleres y actividades organizadas por el museo.</li>
<li>Descuentos especiales en productos del MALI.</li>
<li>Invitaciones a inauguraciones y visitas guiadas.</li>
<li>Acceso a actividades especiales, como La Noche MALI y otras experiencias para nuestra comunidad.</li>
<li>Una visita guiada especial durante tu mes de cumpleaños. 🎂</li>
</ul>
<p>Además, recibirás información sobre nuevas exposiciones, actividades y beneficios exclusivos para miembros.</p>
<p><strong>¿Tienes alguna consulta?</strong></p>
<p>Si tienes dudas sobre tu membresía, beneficios o cómo utilizarlos, puedes comunicarte con nosotros por <a href="https://wa.me/51907825846">WhatsApp al +51 907 825 846</a>. Estaremos encantados de ayudarte.</p>
<p>¡Gracias por ser parte del Programa Amigos del MALI!<br>Esperamos verte pronto en el museo. 💙</p>
<p>Programa Amigos del MALI (PAM)</p>`,
      }));
    } catch (err) {
      this.logger.error('Error enviando bienvenida PAM', err);
      await this.setWelcomeStatus(reg.id, PamEmailStatus.ERROR_TEMP);
      return;
    }
    await this.setWelcomeStatus(reg.id, PamEmailStatus.ENVIADO, messageId);
  }

  private async sendExpiryNotice(
    reg: PamRegistration,
  ): Promise<'sent' | 'error' | 'skipped'> {
    if (!reg.expiryDate || !this.isValidEmail(reg.correo)) {
      await this.setExpiryStatus(reg.id, PamEmailStatus.ERROR_DATOS);
      return 'error';
    }

    if (!this.emailDelivery.status.configured) {
      this.logger.warn('SES no configurado; omitiendo aviso de caducidad PAM');
      return 'skipped';
    }

    const fecha = reg.expiryDate.toLocaleDateString('es-PE');

    try {
      await this.emailDelivery.sendHtml({
        ...PAM_EMAIL_SENDER,
        to: reg.correo,
        subject: 'Tu membresía PAM está por vencer',
        html: `<p>Hola ${reg.nombres},</p>
<p>Te recordamos que tu membresía del Programa Amigos del MALI vence el ${fecha}.</p>
<p>Renueva para seguir disfrutando de tus beneficios.</p>
<p>Equipo PAM — Museo de Arte de Lima</p>`,
      });
      await this.setExpiryStatus(reg.id, PamEmailStatus.ENVIADO);
      return 'sent';
    } catch (err) {
      this.logger.error('Error enviando aviso caducidad PAM', err);
      await this.setExpiryStatus(reg.id, PamEmailStatus.ERROR_TEMP);
      return 'error';
    }
  }

  private isValidEmail(email: string) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  }

  private setWelcomeStatus(id: string, status: PamEmailStatus, messageId: string | null = null) {
    return this.prisma.pamRegistration.update({
      where: { id },
      data: { welcomeEmail: status, welcomeEmailMessageId: messageId },
    });
  }

  private setExpiryStatus(id: string, status: PamEmailStatus) {
    return this.prisma.pamRegistration.update({
      where: { id },
      data: { expiryNotice: status },
    });
  }
}
