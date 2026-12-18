import { ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AppModule, UserRole, type EducacionMember, type Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { isBackgroundProcess } from '../../core/process-role';
import { WhatsappCrmClientService, type WaEducationUser } from '../crm/whatsapp-crm-client.service';
import { educacionAccessOf, isEducacionBootstrap, type EducacionAccess, type EducacionAuthUser } from './educacion-access';

/** Equipo = categoría CA o EP que tiene en mali-whatsapp; general y zonas no cuentan. */
export function teamOf(categories: string[]): 'ca' | 'ep' | 'ambos' | null {
  const ca = categories.includes('ca');
  const ep = categories.includes('ep');
  return ca && ep ? 'ambos' : ca ? 'ca' : ep ? 'ep' : null;
}

const rowOf = (user: WaEducationUser) => ({
  email: user.email.trim().toLowerCase(), waUserId: user.id, name: user.name, role: user.role, area: user.area,
  extraAreas: user.extra_areas, categories: user.categories,
  includeLines: user.include_lines, excludeLines: user.exclude_lines, editable: user.editable,
  exitCategories: user.exit_categories ?? [],
});

const same = (row: ReturnType<typeof rowOf>, saved?: EducacionMember) => Boolean(saved)
  && (Object.keys(row) as Array<keyof typeof row>).every(key => JSON.stringify(row[key]) === JSON.stringify(saved![key]));

/** Ciclos a su cargo o que cubre por ausencia del titular. */
const ownedBy = (email: string): Prisma.EducacionOpportunityWhereInput => {
  const me = { equals: email, mode: 'insensitive' } as const;
  return { OR: [{ advisorEmail: me }, { closedAt: null, nextActionOwnerEmail: me }] };
};

const view = (member: EducacionMember) => ({
  email: member.email, name: member.name, role: member.role, team: teamOf(member.categories),
  area: member.area, extra_areas: member.extraAreas, categories: member.categories,
  include_lines: member.includeLines, exclude_lines: member.excludeLines, editable: member.editable,
  exit_categories: member.exitCategories,
});

/** Personas del CRM Educación: copia de los usuarios de mali-whatsapp (rol, equipo y acceso), que es donde se guardan. */
@Injectable()
export class EducacionMembersService implements OnModuleInit {
  private readonly logger = new Logger(EducacionMembersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly wa: WhatsappCrmClientService,
  ) {}

  onModuleInit() {
    void this.refreshIfConfigured();
  }

  @Cron('* * * * *')
  async cronRefresh() {
    if (isBackgroundProcess()) await this.refreshIfConfigured();
  }

  private async refreshIfConfigured() {
    if (!this.wa.configured) return;
    await this.refresh().catch(err =>
      this.logger.warn(`Personas de mali-whatsapp: ${err instanceof Error ? err.message : err}`));
  }

  /** Trae los usuarios de mali-whatsapp y les da entrada a ONE, solo al CRM Educación. Los demás accesos no se tocan. */
  async refresh() {
    const rows = (await this.wa.fetchEducationUsers()).map(rowOf);
    // Una lista vacía es una falla, no un equipo vacío: no se quita el acceso a nadie.
    if (!rows.length) throw new Error('mali-whatsapp devolvió una lista vacía');
    const emails = rows.map(row => row.email);
    const saved = new Map((await this.prisma.educacionMember.findMany()).map(row => [row.email, row]));
    const changed = rows.filter(row => !same(row, saved.get(row.email)));
    const gone = [...saved.keys()].filter(email => !emails.includes(email));
    const users = new Map((await this.prisma.user.findMany({
      where: { email: { in: emails } }, select: { email: true, role: true, moduleAccess: true },
    })).map(user => [user.email, user]));
    const missing = rows.filter(row => {
      const user = users.get(row.email);
      return !user || (user.role !== UserRole.admin && !user.moduleAccess.some(item => item.module === AppModule.crm_educacion));
    });
    if (!changed.length && !gone.length && !missing.length) return;
    await this.prisma.$transaction(async tx => {
      if (gone.length) {
        await tx.educacionMember.deleteMany({ where: { email: { in: gone } } });
        await tx.userModuleAccess.deleteMany({ where: { module: AppModule.crm_educacion, user: { email: { in: gone } } } });
      }
      for (const { email, ...data } of changed) {
        await tx.educacionMember.upsert({ where: { email }, create: { email, ...data }, update: data });
      }
      if (!missing.length) return;
      // Entra con Google: el login reemplaza este googleId por el real.
      await tx.user.createMany({
        data: missing.map(row => ({ email: row.email, name: row.name, googleId: `provisioned:${row.email}` })),
        skipDuplicates: true,
      });
      const created = await tx.user.findMany({ where: { email: { in: missing.map(row => row.email) } }, select: { id: true } });
      await tx.userModuleAccess.createMany({
        data: created.map(user => ({ userId: user.id, module: AppModule.crm_educacion })), skipDuplicates: true,
      });
    });
    if (changed.length || gone.length) this.wa.clearEducationAdvisorDirectory();
  }

  async accessFor(user: EducacionAuthUser): Promise<{ access: EducacionAccess; role: string | null }> {
    const member = await this.prisma.educacionMember.findUnique({ where: { email: user.email.trim().toLowerCase() } });
    const role = member?.role ?? null;
    if (!role && isEducacionBootstrap(user)) return { access: 'full', role };
    return { access: educacionAccessOf(role), role };
  }

  /** La asignación corresponde al ciclo, aunque el cliente tenga otros programas. */
  async worksCycle(email: string, id: string): Promise<boolean> {
    const waCycleId = /^wa-cycle-(\d+)$/.exec(id)?.[1];
    const cycle = await this.prisma.educacionOpportunity.findFirst({
      where: waCycleId ? { waCycleId: Number(waCycleId) } : { id },
      orderBy: { createdAt: 'desc' }, select: { id: true },
    });
    if (!cycle) return false;
    return await this.prisma.educacionOpportunity.count({ where: { id: cycle.id, ...ownedBy(email) } }) > 0;
  }

  /** Cliente o alumno de un ciclo suyo, o familiar de uno de ellos. */
  async worksPerson(email: string, id: string): Promise<boolean> {
    const person = await this.prisma.educacionPerson.findUnique({ where: { id }, select: { id: true, familyId: true } });
    if (!person) return false;
    const who = person.familyId ? { OR: [{ id: person.id }, { familyId: person.familyId }] } : { id: person.id };
    return await this.prisma.educacionOpportunity.count({
      where: { AND: [ownedBy(email), { OR: [{ person: who }, { beneficiary: who }] }] },
    }) > 0;
  }

  /** Correos con rol asesor: los que entran al reparto y al calendario. */
  async advisorEmails() {
    return (await this.prisma.educacionMember.findMany({
      where: { role: 'asesor_comercial', editable: true }, select: { email: true },
    })).map(row => row.email);
  }

  async list() {
    // Lo último de mali-whatsapp al abrir la pantalla; si no responde, la copia guardada.
    const stale = await this.refresh().then(() => false, () => true);
    const [members, shifts] = await Promise.all([
      this.prisma.educacionMember.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.educacionAdvisorShift.findMany({ where: { active: true }, orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }] }),
    ]);
    return { stale, members: members.map(member => ({
      ...view(member),
      shifts: shifts.filter(shift => shift.advisorEmail === member.email).map(shift => ({
        weekday: shift.weekday, start: shift.startTime, end: shift.endTime,
        lunch_start: shift.lunchStart, lunch_end: shift.lunchEnd, remote: shift.remote,
      })),
    })) };
  }

  /** El cambio se guarda en mali-whatsapp y vuelve a la copia de ONE. */
  async update(email: string, change: { role?: string; team?: 'ca' | 'ep' }, actorEmail: string) {
    const member = await this.prisma.educacionMember.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!member) throw new NotFoundException('Persona no encontrada');
    if (!member.editable) throw new ForbiddenException('Esta persona se administra en mali-whatsapp');
    if (member.email === actorEmail) throw new ForbiddenException('No puedes cambiar tu propio rol o equipo');
    await this.wa.updateEducationUser(member.waUserId, { role_slug: change.role, team: change.team, actor_email: actorEmail });
    await this.refresh();
    return view(await this.prisma.educacionMember.findUniqueOrThrow({ where: { email: member.email } }));
  }
}
