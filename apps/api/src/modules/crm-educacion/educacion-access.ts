import { AppModule, UserRole, type User } from '@prisma/client';
import { userHasModule } from '../../core/permissions/user-modules';

export type EducacionAuthUser = User & {
  isBootstrapAdmin?: boolean;
  isSuperAdmin?: boolean;
  moduleAccess?: { module: AppModule }[];
  modules?: AppModule[];
};

export function isEducacionBootstrap(user: EducacionAuthUser): boolean {
  return Boolean(
    user.isBootstrapAdmin
    || user.isSuperAdmin
    || user.role === UserRole.admin,
  );
}

/**
 * shortcut: sin roles aún, todo usuario de CRM Educación hace lo del coordinador.
 * Para activar los roles, pasar a true: entonces solo cuenta hasEducacionCoordinatorRole.
 */
export const EDUCACION_ROLES_ACTIVE = false;

/** Rol real de coordinador / jefe: módulo crm_educacion_coordinator o administrador. */
export function hasEducacionCoordinatorRole(user: EducacionAuthUser): boolean {
  if (isEducacionBootstrap(user)) return true;
  return userHasModule(user, AppModule.crm_educacion_coordinator);
}

/** Puede asignar, reasignar, mover etapas ajenas, importar y revisar vínculos. */
export function isEducacionCoordinator(user: EducacionAuthUser, rolesActive = EDUCACION_ROLES_ACTIVE): boolean {
  return rolesActive ? hasEducacionCoordinatorRole(user) : true;
}

export function educacionActorEmail(user: EducacionAuthUser): string {
  return String(user.email ?? '').trim().toLowerCase();
}
