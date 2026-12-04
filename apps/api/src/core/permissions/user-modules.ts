import { AppModule, User, UserRole } from '@prisma/client';

export const ALL_APP_MODULES: AppModule[] = [
  AppModule.links,
  AppModule.google_workspace,
  AppModule.s3_manager,
  AppModule.password_vault,
  AppModule.widget_educacion,
  AppModule.widget_biblioteca,
  AppModule.widget_museo,
  AppModule.widget_pam,
  AppModule.screen_cast,
  AppModule.bsale_reports,
  AppModule.email_hub,
  AppModule.malichimp,
  AppModule.landings,
  AppModule.crm_pam,
  AppModule.crm_educacion,
  AppModule.crm_educacion_coordinator,
  AppModule.catalog_educacion,
  AppModule.portfolio,
  AppModule.files,
  AppModule.treasury,
];

type UserWithModules = User & {
  moduleAccess?: { module: AppModule }[];
};

export function resolveUserModules(user: UserWithModules): AppModule[] {
  if (user.role === UserRole.admin) {
    return ALL_APP_MODULES;
  }
  return user.moduleAccess?.map((entry) => entry.module) ?? [];
}

export function userHasModule(
  user: UserWithModules,
  module: AppModule,
): boolean {
  return resolveUserModules(user).includes(module);
}
