import type { LucideIcon } from 'lucide-react';
import {
  BookOpen,
  GraduationCap,
  HardDrive,
  Heart,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Library,
  Link2,
  ListTodo,
  MonitorPlay,
  PackageSearch,
  Shield,
  Users,
  Newspaper,
  Contact,
  FolderOpen,
  ScrollText,
  PanelsTopLeft,
  Database,
  LoaderCircle,
} from 'lucide-react';
import type { AppModule, AuthUser } from '@mali-one/shared';
import {
  EMAIL_HUB_PATH,
  MALICHIMP_PATH,
  WORKSPACE_PATH,
} from '@/lib/email-admin-routes';
import { hasModule } from '@/lib/user-modules';

export type AppNavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  module?: AppModule;
  superAdminOnly?: boolean;
};

export type AppNavSection = {
  label: string;
  items: AppNavItem[];
};

export const appNavSections: AppNavSection[] = [
  {
    label: 'General',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/portfolio', label: 'Portafolio de área', icon: ListTodo, module: 'portfolio' },
    ],
  },
  {
    label: 'Finanzas',
    items: [
      { to: '/treasury', label: 'Verificación de pagos', icon: Landmark, module: 'treasury' },
    ],
  },
  {
    label: 'Operaciones',
    items: [
      { to: '/links', label: 'Enlaces y QR', icon: Link2, module: 'links' },
      {
        to: WORKSPACE_PATH,
        label: 'Google Workspace',
        icon: Users,
        module: 'google_workspace',
      },
      {
        to: '/admin/s3',
        label: 'Gestor S3',
        icon: HardDrive,
        module: 's3_manager',
      },
      {
        to: '/files',
        label: 'Archivos TMS',
        icon: FolderOpen,
        module: 'files',
      },
      {
        to: '/admin/screen-cast',
        label: 'Transmisión a pantallas',
        icon: MonitorPlay,
        module: 'screen_cast',
      },
      {
        to: '/vault',
        label: 'Bóveda de Contraseñas',
        icon: KeyRound,
        module: 'password_vault',
      },
      {
        to: '/bsale/kardex',
        label: 'Kardex Bsale',
        icon: PackageSearch,
        module: 'bsale_reports',
      },
    ],
  },
  {
    label: 'Contenido',
    items: [
      {
        to: '/admin/landings',
        label: 'Landings',
        icon: PanelsTopLeft,
        module: 'landings',
      },
    ],
  },
  {
    label: 'CRMs',
    items: [
      {
        to: EMAIL_HUB_PATH,
        label: 'Campañas y boletines',
        icon: Newspaper,
        module: 'email_hub',
      },
      {
        to: MALICHIMP_PATH,
        label: 'MALICHIMP',
        icon: Database,
        module: 'malichimp',
      },
      {
        to: '/admin/crm-pam',
        label: 'CRM PAM',
        icon: Contact,
        module: 'crm_pam',
      },
      {
        to: '/admin/crm-educacion',
        label: 'CRM Educación',
        icon: GraduationCap,
        module: 'crm_educacion',
      },
      {
        to: '/admin/catalogo-educacion',
        label: 'Catálogo Educación',
        icon: Library,
        module: 'catalog_educacion',
      },
    ],
  },
  {
    label: 'Widgets',
    items: [
      {
        to: '/admin/widgets/educacion',
        label: 'Educación',
        icon: GraduationCap,
        module: 'widget_educacion',
      },
      {
        to: '/admin/widgets/biblioteca',
        label: 'Biblioteca',
        icon: BookOpen,
        module: 'widget_biblioteca',
      },
      {
        to: '/admin/widgets/museo',
        label: 'Museo',
        icon: Landmark,
        module: 'widget_museo',
      },
      {
        to: '/admin/widget-pam',
        label: 'Widget PAM',
        icon: Heart,
        module: 'widget_pam',
      },
    ],
  },
  {
    label: 'Administración',
    items: [
      {
        to: '/admin/app-users',
        label: 'Accesos MALI ONE',
        icon: Shield,
        superAdminOnly: true,
      },
      {
        to: '/admin/audit',
        label: 'Auditoría admin',
        icon: ScrollText,
        superAdminOnly: true,
      },
      {
        to: '/admin/ui/spinner',
        label: 'Spinner de pétalos',
        icon: LoaderCircle,
        superAdminOnly: true,
      },
    ],
  },
];

export function getVisibleNavSections(user: AuthUser | null): AppNavSection[] {
  return appNavSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (item.superAdminOnly) return user?.isSuperAdmin;
        if (item.module) return hasModule(user, item.module);
        return true;
      }),
    }))
    .filter((section) => section.items.length > 0);
}

export function isNavItemActive(
  pathname: string,
  item: AppNavItem,
): boolean {
  if (item.end) return pathname === item.to;
  if (item.to === '/') return pathname === '/';
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}
