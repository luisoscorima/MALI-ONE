import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { educacionActorEmail, type EducacionAuthUser } from './educacion-access';
import { EducacionMembersService } from './educacion-members.service';

/**
 * Rutas de CrmEducacionController que abre un asesor. Lo que no está aquí queda cerrado para él.
 * open: no depende de un cliente · cycle: :id es un ciclo suyo ·
 * person: :id es un cliente suyo, su alumno o alguien de su familia.
 */
export const ADVISOR_ROUTES: Record<string, 'open' | 'cycle' | 'person'> = {
  captacionCatalog: 'open', lookupLead: 'open', addLead: 'open', events: 'open', commercialStages: 'open',
  lookupPayment: 'open', searchPersons: 'open', saleOptions: 'open', saleOffers: 'open',
  listQueue: 'open', queueFilterOptions: 'open', listQueueAdvisors: 'open', advisorPending: 'open', shiftHeartbeat: 'open',
  getOpportunity: 'cycle', cycleDetail: 'cycle',
  patchOpportunity: 'cycle', setParticipant: 'cycle', scheduleNextAction: 'cycle', firstContact: 'cycle',
  coverTask: 'cycle', linkMessage: 'cycle', confirmAnura: 'cycle', reportPayment: 'cycle', resolveUnclearPayment: 'cycle',
  patchPerson: 'person', personFamily: 'person', familyRole: 'person', reportFamily: 'person',
  joinFamily: 'person', leaveFamily: 'person', additionalCycle: 'person',
};

/** Rutas de Caja: validar, observar y revertir pagos. */
export const CASHIER_ROUTES = [
  'events', 'commercialStages', 'saleOptions', 'saleOffers', 'lookupPayment',
  'paymentProof', 'pendingPayments', 'sharedDeposit', 'confirmCaja', 'observePayment', 'reversePayment',
];

/** Abre cada ruta del CRM Educación según el rol de la persona (EducacionMember). */
@Injectable()
export class EducacionRoleGuard implements CanActivate {
  constructor(private readonly members: EducacionMembersService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{ user: EducacionAuthUser; params: { id?: string } }>();
    const user = req.user;
    const { access, role } = await this.members.accessFor(user);
    user.educacionAccess = access;
    user.educacionRole = role;
    const route = context.getHandler().name;
    if (route === 'me' || access === 'full') return true;
    if (access === 'none') {
      throw new ForbiddenException('Todavía no tienes un rol en CRM Educación. Pídelo a coordinación.');
    }
    if (access === 'cashier') {
      if (CASHIER_ROUTES.includes(route)) return true;
      throw new ForbiddenException('Tu rol solo abre Caja');
    }
    const rule = Object.hasOwn(ADVISOR_ROUTES, route) ? ADVISOR_ROUTES[route] : undefined;
    if (!rule) throw new ForbiddenException('Solo coordinación');
    if (rule === 'open') return true;
    const id = String(req.params.id ?? '');
    const email = educacionActorEmail(user);
    const own = rule === 'person' ? await this.members.worksPerson(email, id)
      : await this.members.worksCycle(email, id);
    if (!own) throw new ForbiddenException('Este cliente no está en tu bandeja');
    return true;
  }
}
