import { UserRole, type AppModule, type User } from '@prisma/client';

/** full: las tres vistas · advisor: solo su bandeja · cashier: solo Caja · none: sin rol, no entra. */
export type EducacionAccess = 'full' | 'advisor' | 'cashier' | 'none';

export type EducacionAuthUser = User & {
  isBootstrapAdmin?: boolean;
  isSuperAdmin?: boolean;
  moduleAccess?: { module: AppModule }[];
  modules?: AppModule[];
  /** Los pone EducacionRoleGuard según el rol de la persona. */
  educacionAccess?: EducacionAccess;
  educacionRole?: string | null;
};

export function isEducacionBootstrap(user: EducacionAuthUser): boolean {
  return Boolean(
    user.isBootstrapAdmin
    || user.isSuperAdmin
    || user.role === UserRole.admin,
  );
}

/** Roles de mali-whatsapp: coordinador, supervisor, gestor, analista y master ven las tres vistas. */
export function educacionAccessOf(role: string | null | undefined): EducacionAccess {
  if (!role) return 'none';
  if (role === 'asesor_comercial') return 'advisor';
  if (role === 'cajero') return 'cashier';
  return ['coordinador', 'supervisor', 'gestor', 'analista', 'master'].includes(role) ? 'full' : 'none';
}

/** Cambia roles y equipos: solo coordinación, no todo el que ve las tres vistas. */
export function canManageEducacionTeam(user: EducacionAuthUser): boolean {
  return user.educacionRole === 'coordinador' || user.educacionRole === 'master';
}

/** Puede asignar, reasignar, mover etapas ajenas, importar y revisar vínculos. */
export function isEducacionCoordinator(user: EducacionAuthUser): boolean {
  return user.educacionAccess === 'full' || (user.educacionAccess === undefined && isEducacionBootstrap(user));
}

export function educacionActorEmail(user: EducacionAuthUser): string {
  return String(user.email ?? '').trim().toLowerCase();
}
