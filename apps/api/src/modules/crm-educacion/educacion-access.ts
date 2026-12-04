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

/** Coordinador / jefe: visión de equipo y reasignación. */
export function isEducacionCoordinator(user: EducacionAuthUser): boolean {
  if (isEducacionBootstrap(user)) return true;
  return userHasModule(user, AppModule.crm_educacion_coordinator);
}

/**
 * Caja confirma dinero con el permiso Treasury de App Users.
 * Acceso solo a CRM Educación no basta.
 */
export function isEducacionCaja(user: EducacionAuthUser): boolean {
  if (isEducacionBootstrap(user)) return true;
  if (userHasModule(user, AppModule.treasury)) return true;
  if (Array.isArray(user.modules) && user.modules.includes(AppModule.treasury)) {
    return true;
  }
  return false;
}

export function educacionActorEmail(user: EducacionAuthUser): string {
  return String(user.email ?? '').trim().toLowerCase();
}
