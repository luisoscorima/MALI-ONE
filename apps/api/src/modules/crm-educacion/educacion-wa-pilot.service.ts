import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { isOpenEducacionStage, normalizeEducacionStage } from './educacion-stages';

export type WaPilotCommand = {
  requestId: string;
  actorEmail: string;
  canAssign?: boolean;
  stage?: string;
  advisorEmail?: string;
  followupAt?: string;
};

@Injectable()
export class EducacionWaPilotService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  includes(cycleId: number) {
    const ids = String(this.config.get('CRM_EDUCACION_ONE_PILOT_CYCLE_IDS') ?? '').split(',');
    return ids.some(id => id.trim() === String(cycleId));
  }

  private async findCycle(db: Prisma.TransactionClient, cycleId: number) {
    if (!this.includes(cycleId)) {
      throw new NotFoundException('Ciclo fuera del piloto de ONE');
    }
    const rows = await db.educacionOpportunity.findMany({ where: { waCycleId: cycleId }, take: 2 });
    if (rows.length !== 1 || rows[0].commercialAuthority !== 'one' || rows[0].requiresReview) {
      throw new ConflictException('El ciclo requiere un vínculo único y validado en ONE');
    }
    return rows[0];
  }

  private view(cycle: Awaited<ReturnType<EducacionWaPilotService['findCycle']>>) {
    return {
      id: cycle.id,
      stage: cycle.stageSlug,
      advisorEmail: cycle.advisorEmail,
      closedAt: cycle.closedAt,
      followupAt: cycle.nextActionAt,
      nextActionType: cycle.nextActionType,
    };
  }

  async get(cycleId: number) {
    return this.view(await this.findCycle(this.prisma, cycleId));
  }

  async update(cycleId: number, input: WaPilotCommand) {
    const actorEmail = input.actorEmail.trim().toLowerCase();
    const advisorEmail = input.advisorEmail?.trim().toLowerCase();
    const stage = input.stage === undefined ? undefined : normalizeEducacionStage(input.stage);
    const followupAt = input.followupAt === undefined ? undefined : new Date(input.followupAt);
    if ((!stage && !advisorEmail && !followupAt) || (followupAt && !Number.isFinite(followupAt.getTime()))) {
      throw new BadRequestException('Indica una etapa, un asesor o una fecha válida');
    }
    if (stage && !isOpenEducacionStage(stage) && stage !== 'no_interesado') {
      throw new BadRequestException('Esta etapa se gestiona desde CRM Educación. La venta requiere confirmación de Caja');
    }
    if (stage === 'no_interesado' && followupAt) {
      throw new BadRequestException('Un ciclo cerrado no puede tener próxima acción');
    }
    if (advisorEmail && !input.canAssign) throw new ForbiddenException('Reasignación no autorizada');

    const eventType = 'wa.pilot.management';
    const eventId = `wa:pilot:${cycleId}:${input.requestId}`;
    const fingerprint = JSON.stringify({ actorEmail, advisorEmail, stage, followupAt, canAssign: input.canAssign === true });
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(20261204::integer, ${cycleId}::integer)`;
      const cycle = await this.findCycle(tx, cycleId);
      await tx.$queryRaw`SELECT id FROM "EducacionOpportunity" WHERE id = ${cycle.id} FOR UPDATE`;
      const current = await this.findCycle(tx, cycleId);
      const receipt = await tx.educacionChannelEvent.findUnique({ where: { eventId } });
      if (receipt) {
        if (receipt.eventType !== eventType || receipt.payload !== fingerprint) {
          throw new ConflictException('La solicitud ya se usó con otros datos');
        }
        return this.view(current);
      }
      if (current.closedAt) throw new ConflictException('El ciclo ya está cerrado');
      if (!input.canAssign && current.advisorEmail?.toLowerCase() !== actorEmail) {
        throw new ForbiddenException('Solo el titular puede gestionar este ciclo');
      }
      const now = new Date();
      const changedOwner = Boolean(advisorEmail && advisorEmail !== current.advisorEmail);
      const owner = advisorEmail ?? current.advisorEmail;
      const data: Prisma.EducacionOpportunityUpdateInput = {};
      if (changedOwner) {
        await tx.educacionOwnershipChange.create({ data: {
          opportunityId: current.id, fromEmail: current.advisorEmail, toEmail: advisorEmail!,
          actorEmail, source: 'coordinator', reason: 'Asignación desde bandeja de WhatsApp',
        } });
        Object.assign(data, {
          advisorEmail: owner, nextActionOwnerEmail: owner,
          nextActionType: current.nextActionType ?? 'primer_contacto',
          nextActionAt: current.nextActionAt ?? now, deadlineStartedAt: current.deadlineStartedAt ?? now,
        });
      }
      if (stage) data.stageSlug = stage;
      if (followupAt) Object.assign(data, {
        nextActionType: stage === 'promesa_de_pago' ? 'consultar_pago' : 'contacto_acordado',
        nextActionAt: followupAt, nextActionOwnerEmail: owner, deadlineStartedAt: followupAt, inactivitySide: 'team',
      });
      if (stage === 'no_interesado') Object.assign(data, {
        closedAt: now, closeReason: stage, nextActionType: null, nextActionAt: null,
        nextActionOwnerEmail: null, deadlineStartedAt: null,
      });
      const updated = await tx.educacionOpportunity.update({ where: { id: current.id }, data });
      await tx.educacionChannelEvent.create({ data: {
        eventId, eventType, payload: fingerprint, occurredAt: now, processedAt: now,
      } });
      return this.view(updated);
    });
  }
}
