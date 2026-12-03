import { GESTION_CULTURAL_MODULES, GESTION_CULTURAL_FACULTY } from './gestion-cultural-content';
import type {
  NewsletterBrand,
  NewsletterBrandAssets,
} from './newsletter-brand';

export {
  NEWSLETTER_BRANDS,
  NEWSLETTER_BRAND_LABELS,
  buildNewsletterBrandFooter,
  buildNewsletterBrandHeader,
  newsletterCopyrightLine,
  wrapNewsletterWithBrandChrome,
} from './newsletter-brand';
export type { NewsletterBrand, NewsletterBrandAssets };
export {
  convertNewsletterParagraphsInDesignJson,
  markNewsletterHtmlParagraphsAsText,
} from './newsletter-paragraph-components';
export type { NewsletterParagraphConversion } from './newsletter-paragraph-components';

export type UserRole = 'admin' | 'operator';

export type AppModule =
  | 'links'
  | 'google_workspace'
  | 's3_manager'
  | 'password_vault'
  | 'widget_educacion'
  | 'widget_biblioteca'
  | 'widget_museo'
  | 'widget_pam'
  | 'screen_cast'
  | 'bsale_reports'
  | 'mailing'
  | 'email_hub'
  | 'malichimp'
  | 'landings'
  | 'crm_pam'
  | 'crm_educacion'
  | 'catalog_educacion'
  | 'portfolio'
  | 'files'
  | 'treasury';

export type MalichimpContactStatus =
  | 'subscribed'
  | 'unsubscribed'
  | 'cleaned'
  | 'nonsubscribed';

/** MALICHIMP campaign audience source. null/omitted = legacy groups. */
export type MalichimpAudienceMode = 'groups' | 'tags' | 'emails';

export const MALICHIMP_AUDIENCE_MODE = {
  groups: 'groups',
  tags: 'tags',
  emails: 'emails',
} as const satisfies Record<MalichimpAudienceMode, MalichimpAudienceMode>;

export const MALICHIMP_RESOLVE_EMAILS_MAX = 10_000;

export type MalichimpBlockedEmailReason =
  | 'unsubscribed'
  | 'cleaned'
  | 'suppressed'
  | 'nonsubscribed';

export interface MalichimpResolveEmailsRequestDto {
  emails: string[];
}

export interface MalichimpResolveEmailsDto {
  eligible: Array<{ id: string; email: string; name: string | null }>;
  notFound: string[];
  invalid: string[];
  blocked: Array<{ email: string; reason: MalichimpBlockedEmailReason }>;
  summary: {
    received: number;
    unique: number;
    eligible: number;
    notFound: number;
    invalid: number;
    blocked: number;
  };
}

export interface MalichimpTagDto {
  id: string;
  name: string;
  normalizedName: string;
  /** Historical membership count (all statuses). */
  contacts?: number;
  /** Subscribed + not suppressed — sendable for campaigns. */
  eligibleContacts?: number;
}

export interface MalichimpGroupOptionDto {
  id: string;
  name: string;
  normalizedName: string;
  contacts: number;
}

export interface MalichimpGroupDto {
  id: string;
  name: string;
  normalizedName: string;
  sortOrder: number;
  contacts: number;
  options: MalichimpGroupOptionDto[];
}

export interface MalichimpContactGroupOptionDto {
  id: string;
  name: string;
  normalizedName: string;
  group: {
    id: string;
    name: string;
    normalizedName: string;
  };
}

export interface MalichimpContactDto {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  institutionName: string | null;
  jobTitle: string | null;
  city: string | null;
  country: string | null;
  classification: string | null;
  source: string | null;
  status: MalichimpContactStatus;
  optInAt: string | null;
  confirmedAt: string | null;
  statusChangedAt: string | null;
  attributes: Record<string, string> | null;
  createdAt: string;
  updatedAt: string;
  tags: MalichimpTagDto[];
  groupOptions: MalichimpContactGroupOptionDto[];
}

export interface MalichimpStatsDto {
  total: number;
  eligible: number;
  byStatus: Record<MalichimpContactStatus, number>;
  suppressions: number;
  tags: number;
  groups: number;
  groupOptions: number;
  delivery: {
    provider: 'aws_ses';
    configured: boolean;
    region: string;
    defaultFromEmail: string;
    defaultFromName: string;
  };
  lastImport: {
    id: string;
    sourceKey: string;
    fileFingerprint: string;
    counts: unknown;
    startedAt: string;
    completedAt: string | null;
  } | null;
}

export interface EmailDeliveryQuotaDto {
  used: number;
  limit: number;
  remaining: number;
  measuredAt: string;
}

export type EmailSenderScope =
  | 'shared'
  | 'malichimp'
  | 'internal_communications';

export interface EmailSenderDto {
  id: string;
  email: string;
  scope: EmailSenderScope;
  createdAt: string;
  updatedAt: string;
  createdBy?: { name: string; email: string } | null;
}

export interface MalichimpImportReportDto {
  counts: Record<string, number>;
  totalUnique: number;
  eligibleContacts: number;
  retainedContacts: number;
  suppressions: number;
  tags: number;
  groups: number;
  groupOptions: number;
  errors: string[];
  fingerprint: string;
}

export interface MalichimpImportPreviewDto {
  previewId: string;
  fileName: string;
  report: MalichimpImportReportDto;
  expiresAt: string;
  previouslyImported: { id: string; completedAt: string | null } | null;
}

export interface MalichimpImportJobDto {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  originalName: string;
  processed: number;
  total: number;
  progress: number;
  runId: string | null;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface MalichimpXlsxImportReportDto {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  importableContacts: number;
  newContacts: number;
  existingContacts: number;
  blockedContacts: number;
  errors: string[];
  sample: Array<{
    rowNumber: number;
    email: string;
    name: string | null;
    action: 'create' | 'update' | 'blocked';
  }>;
}

export interface MalichimpXlsxImportPreviewDto {
  previewId: string;
  fileName: string;
  groupOptionIds: string[];
  groupOptions: Array<{ id: string; name: string; groupName: string }>;
  report: MalichimpXlsxImportReportDto;
  expiresAt: string;
}

export interface MalichimpXlsxImportResultDto {
  created: number;
  updated: number;
  skipped: number;
  imported: number;
  membershipsAdded: number;
  runId: string;
  jobId: string;
}

export interface MalichimpAudienceFilterDto {
  /** Omitted/null → treated as groups (legacy clients). */
  audienceMode?: MalichimpAudienceMode | null;
  groupOptionIds?: string[];
  excludeGroupOptionIds?: string[];
  tagIds?: string[];
  excludeTagIds?: string[];
  /** Contact IDs to drop one-by-one after segment filters (groups/tags). */
  excludeContactIds?: string[];
  /** Allowlist after segment filters; in emails mode this is the primary audience. */
  includeContactIds?: string[];
}

export interface MalichimpAudiencePreviewRequestDto extends MalichimpAudienceFilterDto {
  page?: number;
  pageSize?: number;
  /** Filter recipients by name or email (preview only). */
  q?: string;
}

export interface MalichimpAudiencePreviewDto extends MalichimpAudienceFilterDto {
  audienceMode: MalichimpAudienceMode;
  groupOptionIds: string[];
  excludeGroupOptionIds: string[];
  tagIds: string[];
  excludeTagIds: string[];
  excludeContactIds: string[];
  includeContactIds: string[];
  subscribed: number;
  included: number;
  eligible: number;
  excluded: number;
  /** Recipients matching `q` (equals `eligible` when `q` is empty). */
  matched: number;
  q: string;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Current page of eligible contacts. */
  recipients: Array<{ id: string; email: string; name: string | null }>;
  /** @deprecated Prefer `recipients`; same page for older callers. */
  sample: Array<{ id: string; email: string; name: string | null }>;
}

export interface SaveMalichimpDraftDto extends MalichimpAudienceFilterDto {
  name: string;
  newsletterId: string;
  /** Token from campaign detail / content review; mismatch → 409. */
  contentRevision?: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  scheduledAt?: string;
}

export interface CreateMalichimpCampaignDto extends SaveMalichimpDraftDto {
  audienceRevision: string;
}

export interface MalichimpAudienceReviewDto {
  audienceRevision: string;
  totalRecipients: number;
  sample: Array<{ id: string; email: string; name: string | null }>;
}

export interface MalichimpCampaignCreatorDto {
  id: string;
  name: string;
  email: string;
}

export interface MalichimpCampaignDto {
  id: string;
  name: string;
  newsletterId: string;
  newsletterTitle: string;
  subject: string;
  status: EmailCampaignStatus;
  totalRecipients: number;
  sent: number;
  failed: number;
  suppressed: number;
  delivered: number;
  bounced: number;
  complaints: number;
  opened: number;
  clicked: number;
  replied: number;
  scheduledAt: string | null;
  createdAt: string;
  completedAt: string | null;
  createdBy: MalichimpCampaignCreatorDto | null;
}

export interface MalichimpCampaignDetailDto {
  id: string;
  name: string;
  newsletterId: string;
  /** Exclusive working copy for draft edit/preview/snapshot. */
  workingNewsletterId?: string | null;
  newsletterTitle: string;
  /** Catalog piece this campaign was sent from. */
  catalogTitle: string;
  /** Chosen group or tag names, or the recipient count when there is neither. */
  audienceLabel: string;
  /** Up to five recipients. Real sends when they exist; otherwise the email list. */
  recipientSample: Array<{ email: string; name: string | null }>;
  newsletter: NewsletterDto;
  contentRevision?: string | null;
  subject: string;
  previewHtml: string;
  status: EmailCampaignStatus;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  /** null = legacy campaign stored before audienceMode existed → treat as groups. */
  audienceMode: MalichimpAudienceMode | null;
  groupOptionIds: string[];
  excludeGroupOptionIds: string[];
  tagIds: string[];
  excludeTagIds: string[];
  includeContactIds?: string[];
  excludeContactIds?: string[];
  /** Hydrated contacts for emails-mode drafts (id/email/name). */
  includeContacts?: Array<{ id: string; email: string; name: string | null }>;
  totalRecipients: number;
  scheduledAt: string | null;
  createdAt: string;
  createdBy: MalichimpCampaignCreatorDto | null;
}

/** Lifetime totals + daily open/click series for a MALICHIMP campaign. */
export interface MalichimpCampaignStatsDto {
  campaignId: string;
  name: string;
  status: EmailCampaignStatus;
  totalRecipients: number;
  sent: number;
  failed: number;
  suppressed: number;
  delivered: number;
  bounced: number;
  complaints: number;
  opened: number;
  clicked: number;
  replied: number;
  /** Unique opens / delivered (0–1). */
  openRate: number;
  /** Unique clicks / delivered (0–1). */
  clickRate: number;
  /** Unique replies / delivered (0–1). */
  replyRate: number;
  opensByDay: Array<{ date: string; count: number }>;
  clicksByDay: Array<{ date: string; count: number }>;
  scope?: MalichimpSendScope;
}

export type MalichimpCampaignSendEvent =
  | 'all'
  | 'sent'
  | 'delivered'
  | 'opened'
  | 'clicked'
  | 'bounced'
  | 'complained'
  | 'suppressed'
  | 'failed'
  | 'pending'
  | 'replied';

export type MalichimpSendScope = 'production' | 'test' | 'all';

export interface MalichimpCampaignSendDto {
  id: string;
  email: string;
  name: string | null;
  status: string;
  sourceContactId: string | null;
  isTest?: boolean;
  sentAt: string | null;
  deliveredAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  bouncedAt: string | null;
  complainedAt: string | null;
  repliedAt: string | null;
  error: string | null;
}

export interface MalichimpCampaignSendsPageDto {
  items: MalichimpCampaignSendDto[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  event: MalichimpCampaignSendEvent;
  scope?: MalichimpSendScope;
}

export interface MalichimpTestRecipientDto {
  email: string;
  name: string;
}

export interface SendMalichimpTestDto {
  campaignId?: string;
  name: string;
  newsletterId: string;
  /** Token from campaign detail / content review; mismatch → 409. */
  contentRevision?: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  emails: string[];
}

export interface SendMalichimpTestResultDto {
  campaignId: string;
  sends: Array<{
    id: string;
    email: string;
    status: string;
    error: string | null;
  }>;
}

export interface UpdateMalichimpContactDto {
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  institutionName?: string | null;
  jobTitle?: string | null;
  city?: string | null;
  country?: string | null;
  classification?: string | null;
  groupOptionIds?: string[];
}

export interface ExportMalichimpCampaignsDto {
  campaignIds?: string[];
}

export interface InternalAudienceMemberDto {
  id: string;
  email: string;
  name: string;
  orgUnitPath: string;
  lastActivityAt: string;
}

export interface InternalAudienceDto {
  members: InternalAudienceMemberDto[];
  orgUnits: string[];
  orgUnitPaths: string[];
  excludeOrgUnitPaths: string[];
  activeDays: number;
  generatedAt: string;
  source: 'google_workspace_last_login';
  note: string;
}

export type InternalCampaignStatus = EmailCampaignStatus;

export interface InternalCampaignDto {
  id: string;
  name: string;
  newsletterId: string;
  newsletterTitle: string;
  subject: string;
  replyTo: string;
  status: InternalCampaignStatus;
  totalRecipients: number;
  sent: number;
  failed: number;
  suppressed: number;
  delivered: number;
  bounced: number;
  complaints: number;
  opened: number;
  clicked: number;
  scheduledAt: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface InternalCampaignDetailDto {
  id: string;
  name: string;
  newsletterId: string;
  newsletterTitle: string;
  newsletter: NewsletterDto;
  subject: string;
  previewHtml: string;
  status: InternalCampaignStatus;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  orgUnitPaths: string[];
  excludeOrgUnitPaths: string[];
  totalRecipients: number;
  scheduledAt: string | null;
  createdAt: string;
}

export interface CreateInternalCampaignDto {
  name: string;
  newsletterId: string;
  /** Draft newsletter created from Campañas internas; must match newsletterId. */
  draftNewsletterId?: string;
  subject: string;
  replyTo: string;
  fromEmail: string;
  fromName?: string;
  orgUnitPaths: string[];
  excludeOrgUnitPaths?: string[];
  activeDays?: number;
  scheduledAt?: string;
}

export interface CreateInternalNewsletterDraftDto {
  title: string;
  subject?: string;
}

export * from './treasury';

export type TodoPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TodoEffort = 'xs' | 's' | 'm' | 'l' | 'xl';
export type PortfolioArea =
  | 'infraestructura'
  | 'aplicaciones'
  | 'datos'
  | 'seguridad'
  | 'contenidos'
  | 'otros';
export type PortfolioImpact = 'low' | 'medium' | 'high';
export type PortfolioProjectType =
  | 'estrategico'
  | 'tactico'
  | 'operativo'
  | 'mejora'
  | 'migracion'
  | 'otro';
export type TodoOrigin = 'internal' | 'request' | 'incident';
export type OperationalServiceStatus =
  | 'up'
  | 'degraded'
  | 'down'
  | 'maintenance';

export interface TodoTypeDto {
  id: string;
  name: string;
  color: string | null;
  active: boolean;
  sortOrder: number;
}

export interface TodoStatusDto {
  id: string;
  key: string;
  name: string;
  color: string | null;
  isDone: boolean;
  sortOrder: number;
}

export interface PortfolioProjectStatusDto {
  id: string;
  key: string;
  name: string;
  color: string | null;
  isClosed: boolean;
  sortOrder: number;
}

export interface PortfolioProjectSummaryDto {
  id: string;
  name: string;
}

export interface PortfolioProjectDto {
  id: string;
  name: string;
  detail: string | null;
  statusId: string;
  status: PortfolioProjectStatusDto;
  area: PortfolioArea;
  projectType: PortfolioProjectType;
  stakeholder: string | null;
  impact: PortfolioImpact;
  link: string | null;
  targetAt: string | null;
  ownerId: string;
  ownerName?: string;
  ownerEmail?: string;
  sortOrder: number;
  archivedAt: string | null;
  progress: number;
  taskTotal: number;
  taskDone: number;
  createdAt: string;
  updatedAt: string;
}

export interface TodoItemDto {
  id: string;
  title: string;
  detail: string | null;
  typeId: string | null;
  type: TodoTypeDto | null;
  priority: TodoPriority;
  effort: TodoEffort | null;
  statusId: string;
  status: TodoStatusDto;
  ownerId: string;
  ownerName?: string;
  ownerEmail?: string;
  projectId: string | null;
  project: PortfolioProjectSummaryDto | null;
  area: PortfolioArea | null;
  origin: TodoOrigin;
  impact: PortfolioImpact;
  link: string | null;
  registeredAt: string;
  dueAt: string | null;
  scheduledAt: string | null;
  statusChangedAt: string;
  completedAt: string | null;
  archivedAt: string | null;
  sortOrder: number;
  timeSpentMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface TodoMetaDto {
  types: TodoTypeDto[];
  statuses: TodoStatusDto[];
}

export interface PortfolioMetaDto {
  projectStatuses: PortfolioProjectStatusDto[];
  areas: PortfolioArea[];
}

export interface PortfolioDashboardDto {
  projectsActive: number;
  projectsInProgress: number;
  projectsPlanned: number;
  projectsBlocked: number;
  projectsClosed: number;
  areaDistribution: { area: PortfolioArea; count: number; percent: number }[];
  weekCompletedTasks: number;
  weekTimeMinutes: number;
  upcomingMilestones: {
    kind: 'project' | 'task';
    id: string;
    title: string;
    at: string;
    projectName?: string | null;
  }[];
  weekCompletedTitles: string[];
}

export interface OperationalServiceDto {
  id: string;
  name: string;
  status: OperationalServiceStatus;
  notes: string | null;
  sortOrder: number;
  ownerId: string;
  ownerName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ListTodosQuery {
  ownerId?: string;
  statusId?: string;
  typeId?: string;
  projectId?: string;
  area?: PortfolioArea;
  origin?: TodoOrigin;
  priority?: TodoPriority;
  includeDone?: boolean;
  includeArchived?: boolean;
  dueBefore?: string;
  dueAfter?: string;
}

export interface CreateTodoItemDto {
  title: string;
  detail?: string;
  typeId?: string | null;
  priority?: TodoPriority;
  effort?: TodoEffort | null;
  statusId?: string;
  projectId?: string | null;
  area?: PortfolioArea | null;
  origin?: TodoOrigin;
  impact?: PortfolioImpact;
  link?: string | null;
  dueAt?: string | null;
  scheduledAt?: string | null;
}

export interface UpdateTodoItemDto {
  title?: string;
  detail?: string | null;
  typeId?: string | null;
  priority?: TodoPriority;
  effort?: TodoEffort | null;
  statusId?: string;
  projectId?: string | null;
  area?: PortfolioArea | null;
  origin?: TodoOrigin;
  impact?: PortfolioImpact;
  link?: string | null;
  dueAt?: string | null;
  scheduledAt?: string | null;
  sortOrder?: number;
  archived?: boolean;
  timeSpentMinutes?: number;
}

export interface ListProjectsQuery {
  ownerId?: string;
  statusId?: string;
  area?: PortfolioArea;
  includeArchived?: boolean;
  includeClosed?: boolean;
}

export interface CreatePortfolioProjectDto {
  name: string;
  detail?: string;
  statusId?: string;
  area?: PortfolioArea;
  projectType?: PortfolioProjectType;
  stakeholder?: string | null;
  impact?: PortfolioImpact;
  link?: string | null;
  targetAt?: string | null;
}

export interface UpdatePortfolioProjectDto {
  name?: string;
  detail?: string | null;
  statusId?: string;
  area?: PortfolioArea;
  projectType?: PortfolioProjectType;
  stakeholder?: string | null;
  impact?: PortfolioImpact;
  link?: string | null;
  targetAt?: string | null;
  sortOrder?: number;
  archived?: boolean;
}

export interface ReorderProjectsDto {
  statusId: string;
  orderedIds: string[];
}

export interface CreateOperationalServiceDto {
  name: string;
  status?: OperationalServiceStatus;
  notes?: string | null;
  sortOrder?: number;
}

export interface UpdateOperationalServiceDto {
  name?: string;
  status?: OperationalServiceStatus;
  notes?: string | null;
  sortOrder?: number;
}

export interface ReorderTodosDto {
  statusId: string;
  orderedIds: string[];
}

export interface AddTodoTimeDto {
  minutes: number;
}

export interface CreateTodoTypeDto {
  name: string;
  color?: string;
  active?: boolean;
  sortOrder?: number;
}

export interface UpdateTodoTypeDto {
  name?: string;
  color?: string | null;
  active?: boolean;
  sortOrder?: number;
}

export interface CreateTodoStatusDto {
  key: string;
  name: string;
  color?: string;
  isDone?: boolean;
  sortOrder?: number;
}

export interface UpdateTodoStatusDto {
  name?: string;
  color?: string | null;
  isDone?: boolean;
  sortOrder?: number;
}

export interface FilesListItemDto {
  name: string;
  path: string;
  isFolder: boolean;
  size: number | null;
  lastModified: string | null;
  locked: boolean;
}

export interface FilesListResultDto {
  path: string;
  items: FilesListItemDto[];
}

export interface FilesConfigDto {
  trashPath: string;
  protectedPaths: string[];
}

export type ScreenCastMediaType = 'image' | 'video' | 'gif';

export type ScreenCastOrientation =
  | 'LANDSCAPE'
  | 'PORTRAIT'
  | 'PORTRAIT_FLIPPED';

export function isScreenCastPortrait(
  orientation: ScreenCastOrientation | string | undefined,
): boolean {
  return orientation === 'PORTRAIT' || orientation === 'PORTRAIT_FLIPPED';
}

export interface ScreenCastPlaylistItemDto {
  id: string;
  playlistId: string;
  mediaUrl: string;
  mediaType: ScreenCastMediaType;
  durationMs: number;
  sortOrder: number;
  activo: boolean;
}

export interface ScreenCastPlaylistMonitorRefDto {
  id: string;
  name: string;
  screenKey: string;
  photoUrl?: string | null;
  /** Live WebSocket presence; only set on list endpoints that enrich via gateway. */
  online?: boolean;
}

export interface ScreenCastPlaylistDto {
  id: string;
  name: string;
  activo: boolean;
  /** Soft crossfade between still images (image/gif). */
  crossfade: boolean;
  /** Subtle Ken Burns zoom/pan while a still image is on screen. */
  kenBurns: boolean;
  createdAt: string;
  updatedAt: string;
  items?: ScreenCastPlaylistItemDto[];
  /** First items for list thumbnails (mediaUrl + mediaType only). */
  previewItems?: ScreenCastPlaylistPreviewDto[];
  monitorCount?: number;
  /** Monitors assigned to this playlist by default (for the avatar stack). */
  monitors?: ScreenCastPlaylistMonitorRefDto[];
}

export interface ScreenCastPlaylistPreviewDto {
  mediaUrl: string;
  mediaType: ScreenCastMediaType;
}

export interface ScreenCastPlaybackErrorDto {
  /** 0-based index of the failed item, when reported by the player. */
  itemIndex: number | null;
  mediaType: ScreenCastMediaType | null;
  /** Display name only, without the media URL or its query string. */
  mediaName: string | null;
  /** ISO timestamp from the server's first report of this failure. */
  since: string;
}

export type ScreenCastPowerState =
  | 'UNKNOWN'
  | 'ON'
  | 'SOFT_OFF'
  | 'POWERING_OFF'
  | 'OFF'
  | 'POWERING_ON';

export type ScreenCastControlProtocol = 'NONE' | 'MDC' | 'CONSUMER_WS';

export interface ScreenCastBridgeDto {
  id: string;
  name: string;
  siteKey: string;
  lastSeenAt: string | null;
  online: boolean;
  monitorCount: number;
  createdAt: string;
  updatedAt: string;
}

/** One-time plaintext secret returned only on create / rotate. */
export interface ScreenCastBridgeSecretDto extends ScreenCastBridgeDto {
  bridgeSecret: string;
}

export interface ScreenCastMonitorDto {
  id: string;
  screenKey: string;
  name: string;
  location: string | null;
  photoUrl?: string | null;
  orientation: ScreenCastOrientation;
  playlistId: string | null;
  playlistName?: string | null;
  /** First active item of the assigned playlist, if any. */
  playlistPreview?: ScreenCastPlaylistPreviewDto | null;
  /** Active schedule override right now, if any. */
  scheduleActive?: {
    endsAt: string;
    playlistId: string;
    playlistName: string;
  } | null;
  lastSeenAt: string | null;
  online: boolean;
  /** 0-based index of current slide when online, else null. */
  playbackIndex?: number | null;
  playbackTotal?: number | null;
  lastError?: string | null;
  lastErrorDetail?: ScreenCastPlaybackErrorDto | null;
  /** Hardware / control (fase 2). */
  deviceModel?: string | null;
  deviceFirmware?: string | null;
  lanIp?: string | null;
  macAddress?: string | null;
  isTizenShell?: boolean;
  lastTelemetryAt?: string | null;
  /** Desired soft blackout (modo noche). */
  blackout?: boolean;
  /** Last ack from player for desired blackout. */
  blackoutAcked?: boolean;
  blackoutAckAt?: string | null;
  powerState?: ScreenCastPowerState;
  controlProtocol?: ScreenCastControlProtocol;
  hasControlAuthToken?: boolean;
  bridgeId?: string | null;
  bridgeOnline?: boolean;
  bridgeName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScreenCastPlayerTelemetryDto {
  model?: string | null;
  firmware?: string | null;
  ip?: string | null;
  mac?: string | null;
  isTizenShell?: boolean;
}

export interface ScreenCastScheduleOverrideDto {
  id: string;
  monitorId: string;
  monitorName: string;
  screenKey: string;
  playlistId: string;
  playlistName: string;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScreenCastUploadResultDto {
  url: string;
  key: string;
  mediaType: ScreenCastMediaType;
  fileName: string;
  originalBytes: number;
  optimizedBytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
}

/** HTTP JSON ceiling for the rendered HTML and editable project together. */
export const NEWSLETTER_CONTENT_REQUEST_MAX_BYTES = 25 * 1024 * 1024;

export interface NewsletterAssetUploadResultDto {
  url: string;
  key: string;
  fileName: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  originalBytes: number;
  optimizedBytes: number;
}

export interface ScreenCastPublicItemDto {
  mediaUrl: string;
  /** Same-origin ranged stream for managed objects, raw URL for external media. */
  playbackUrl?: string;
  mediaType: ScreenCastMediaType;
  durationMs: number;
}

export interface ScreenCastPublicConfigDto {
  screenKey: string;
  name: string;
  orientation: ScreenCastOrientation;
  empty: boolean;
  playlistId: string | null;
  playlistName: string | null;
  /** Soft crossfade between still images when the playlist enables it. */
  crossfade: boolean;
  /** Subtle Ken Burns zoom/pan while a still image is on screen. */
  kenBurns: boolean;
  items: ScreenCastPublicItemDto[];
}

import { APP_PERMISSION_MODULES } from './permissions';

export type { AppPermission, PermissionAppModule } from './permissions';
export { APP_PERMISSION_MODULES };

export {
  EDUCACION_LEAD_FUENTE,
  EDUCACION_LEAD_SOURCE,
  normalizePersonName,
} from './educacion-leads';

export {
  formatLimaDateTime,
  normalizePamCelular,
  normalizePamDni,
  normalizePamEmail,
  normalizePamPlaceName,
  normalizePamRegistrationFields,
  planToPamSegmentSlug,
} from './pam-normalize';
export type {
  PamPlanSegmentSlug,
  PamRegistrationNormalizeInput,
} from './pam-normalize';

import type { QrStyleDto } from './qr-style';
export type {
  QrStyleDto,
  QrBodyShape,
  QrEyeFrameShape,
  QrEyeShape,
  LinkStatsDto,
} from './qr-style';
export { DEFAULT_QR_STYLE } from './qr-style';
export type { QrLogoPresetId } from './qr-logo-presets';
export { QR_LOGO_PRESETS } from './qr-logo-presets';

export const ACCENT_THEME_IDS = [
  'neutral',
  'amber',
  'terracotta',
  'emerald',
  'violet',
  'blue',
] as const;

export type AccentThemeId = (typeof ACCENT_THEME_IDS)[number];

/** Preset (`amber`) o color personalizado (`#3b82f6`). */
export type AccentThemeValue = AccentThemeId | string;

const ACCENT_HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export function isAccentThemeId(value: string): value is AccentThemeId {
  return (ACCENT_THEME_IDS as readonly string[]).includes(value);
}

export function isAccentHex(value: string): boolean {
  return ACCENT_HEX_RE.test(value);
}

/** Valida preset o #RRGGBB. */
export function isValidAccentTheme(value: string): boolean {
  return isAccentThemeId(value) || isAccentHex(value);
}

/** Fondo del loader de marca (spinner de pétalos). */
export type BrandSpinnerBackdrop = 'aurora' | 'solid';

/** Configuración global del spinner de pétalos en MALI ONE. */
export type BrandSpinnerConfigDto = {
  size: number;
  color: string;
  /** Duración del ciclo en segundos. */
  speed: number;
  backdrop: BrandSpinnerBackdrop;
};

export const BRAND_SPINNER_DEFAULTS: BrandSpinnerConfigDto = {
  size: 48,
  color: '#c3c8bf',
  speed: 1.2,
  backdrop: 'aurora',
};

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  picture: string | null;
  role: UserRole;
  isSuperAdmin: boolean;
  modules: AppModule[];
  /** Color de interfaz: preset o #RRGGBB; null = aún no guardado. */
  accentTheme: string | null;
}

export interface AppUserDto {
  id: string;
  email: string;
  name: string;
  picture: string | null;
  role: UserRole;
  modules: AppModule[];
  createdAt: string;
  /** Última actividad autenticada en MALI ONE (ISO). */
  lastSeenAt: string | null;
  /** true si lastSeenAt está dentro de la ventana de presencia (~3 min). */
  online: boolean;
}

export interface S3BucketInfo {
  name: string;
  creationDate?: string;
}

/** Screen-cast S3 picker: un solo bucket y prefijo inicial. */
export interface S3ScreenCastPickerConfigDto {
  bucket: string;
  defaultPrefix: string;
}

export interface S3ObjectItem {
  key: string;
  name: string;
  isFolder: boolean;
  size: number | null;
  lastModified: string | null;
}

export interface S3ListObjectsResult {
  items: S3ObjectItem[];
  prefix: string;
  nextContinuationToken: string | null;
}

export interface S3PublicUrlResult {
  url: string | null;
}

export interface ShortLinkDto {
  id: string;
  slug: string;
  targetUrl: string;
  shortUrl: string;
  type: 'URL' | 'FILE' | 'WHATSAPP';
  fileName: string | null;
  mimeType: string | null;
  s3Key: string | null;
  clickCount: number;
  createdAt: string;
  archivedAt: string | null;
  createdBy?: {
    id: string;
    name: string;
    email: string;
  };
  tags: string[];
  catalogCurso?: { id: string; nombre: string } | null;
  catalogPrograma?: { id: string; nombre: string } | null;
  catalogSede?: { id: string; nombre: string } | null;
  qrStyle?: QrStyleDto | null;
  qrLogoKey?: string | null;
  qrBase64?: string;
}

export interface ShortLinksPageDto {
  items: ShortLinkDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  tags: string[];
}

export interface UpdateShortLinkDto {
  url?: string;
  phone?: string;
  text?: string;
  tags?: string[];
  catalogCursoId?: string | null;
  catalogProgramaId?: string | null;
  catalogSedeId?: string | null;
}

export interface BulkLinkRowError {
  row: number;
  message: string;
}

export interface BulkLinksResultDto {
  created: ShortLinkDto[];
  errors: BulkLinkRowError[];
}

export interface GoogleWorkspaceUser {
  id: string;
  primaryEmail: string;
  name: { givenName: string; familyName: string; fullName?: string };
  suspended: boolean;
  orgUnitPath: string;
  creationTime?: string;
  lastLoginTime?: string;
}

export interface CreateWorkspaceUserDto {
  primaryEmail: string;
  givenName: string;
  familyName: string;
  password: string;
  orgUnitPath?: string;
  forceChangePassword?: boolean;
}

export interface UpdateWorkspaceUserDto {
  primaryEmail?: string;
  givenName?: string;
  familyName?: string;
  suspended?: boolean;
  orgUnitPath?: string;
}

export interface ResetWorkspacePasswordDto {
  forceChangePassword?: boolean;
  signOutAfterReset?: boolean;
}

export interface ResetWorkspacePasswordResult {
  temporaryPassword: string;
  forceChangePassword: boolean;
  signedOut: boolean;
}

export interface AdminAuditLogDto {
  id: string;
  actorEmail: string;
  action: string;
  targetEmail: string | null;
  payload: unknown;
  createdAt: string;
}

export interface EducacionWidgetSettingsDto {
  id: string;
  whatsapp: string;
  telefono: string;
  email: string;
  emailVirtual: string;
  soporteVirtual: string;
  imageRectangulo: string;
  imageWhatsapp: string;
  imageCirculo: string;
  imageCorreo: string;
  imageMarker: string;
  mapsApiKey: string | null;
  googleCalendarId: string | null;
}

export interface EducacionSelectorSedeDto {
  id: string;
  slug: string;
  nombre: string;
  nombreSelector: string | null;
  brochureUrl: string;
  icon: string;
  sortOrder: number;
  showOnSelector: boolean;
  activo: boolean;
}

export type EducacionAliadoCategoria =
  | 'patrocinador'
  | 'auspiciador'
  | 'aliado'
  | 'socio';

export interface PopupScheduleFieldsDto {
  scheduleEnabled: boolean;
  scheduleDateStart: string | null;
  scheduleDateEnd: string | null;
  scheduleTimeStart: string | null;
  scheduleTimeEnd: string | null;
  scheduleTimezone: string;
}

export interface EducacionPopupSettingsDto extends PopupScheduleFieldsDto {
  id: string;
  activo: boolean;
  imagenUrl: string;
  imagenLinkUrl: string | null;
  imagenTarget: string;
  titulo: string | null;
  botonTexto: string;
  botonUrl: string;
  botonTarget: string;
  showOnce: boolean;
  delayMs: number;
  animationSpeedMs: number;
}

export type MuseoPopupSettingsDto = EducacionPopupSettingsDto;

export interface EducacionAliadoDto {
  id: string;
  nombre: string;
  imageUrl: string;
  categoria: EducacionAliadoCategoria;
  url: string | null;
  sortOrder: number;
  activo: boolean;
}

export interface EducacionDistrictDto {
  id: string;
  name: string;
  slug: string;
  brochureUrl: string | null;
  sortOrder: number;
}

export interface EducacionSedeDto {
  id: string;
  slug: string;
  nombre: string;
  nombreMapa: string | null;
  direccion: string | null;
  whatsapp: string | null;
  correo: string | null;
  lat: number | null;
  lng: number | null;
  horarioHtml: string | null;
  brochureUrl: string;
  icon: string;
  districtId: string | null;
  showOnMap: boolean;
  sortOrder: number;
  activo: boolean;
  district?: EducacionDistrictDto | null;
}

export interface EducacionAdminStateDto {
  settings: EducacionWidgetSettingsDto;
  districts: (EducacionDistrictDto & { sedes?: EducacionSedeDto[] })[];
  sedes: EducacionSedeDto[];
  selectorSedes: EducacionSelectorSedeDto[];
  popup: EducacionPopupSettingsDto;
  aliados: EducacionAliadoDto[];
}

export interface BibliotecaCarouselItemDto {
  id: string;
  title: string;
  subtitle: string | null;
  descriptionHtml: string;
  link: string;
  imageSrc: string;
  imageAlt: string;
  backgroundSrc: string;
  sortOrder: number;
  activo: boolean;
}

export interface BibliotecaCarouselSettingsDto {
  id: string;
  headerTitle: string;
  headerColor: string;
  updatedAt: string;
}

export interface PamPlanDto {
  id: string;
  slug: string;
  name: string;
  color: string;
  exclusive: boolean;
  sortOrder: number;
  monthlyPrice: string;
  monthlyDuration: string;
  monthlyCheckout: string;
  monthlyValues: string[];
  yearlyPrice: string;
  yearlyDuration: string;
  yearlyCheckout: string;
  yearlyValues: string[];
  activo: boolean;
}

export type PamWelcomeDeliveryStatus =
  | 'pending'
  | 'sent'
  | 'delivered'
  | 'bounced'
  | 'failed'
  | 'invalid'
  | 'untracked'
  | 'unavailable';

export interface PamRegistrationDto {
  id: string;
  createdAt: string;
  nombres: string;
  apellidos: string;
  dni: string;
  celular: string;
  correo: string;
  direccion: string | null;
  ciudad: string | null;
  distrito: string | null;
  genero: string | null;
  fechaNacimiento: string | null;
  comoTeEnteraste: string | null;
  plan: string;
  frecuencia: string;
  checkoutUrl: string | null;
  /** Slug de PamPaymentMethod (default mercado_pago en widget). */
  paymentMethod: string;
  aceptaPrivacidad: boolean;
  mpStatus: string | null;
  welcomeEmail: string;
  welcomeEmailDelivery?: PamWelcomeDeliveryStatus;
  welcomeWhatsappDelivery?: PamWelcomeDeliveryStatus;
  expiryNotice: string;
  expiryDate: string | null;
}

export interface PaginatedPamPaymentsDto {
  items: PamRegistrationDto[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

/** Único medio de pago de sistema / default del widget. */
export const PAM_DEFAULT_PAYMENT_METHOD = 'mercado_pago';

export interface PamPaymentMethodDto {
  id: string;
  slug: string;
  label: string;
  active: boolean;
  system: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePamPaymentMethodDto {
  label: string;
  slug?: string;
  active?: boolean;
  sortOrder?: number;
}

export interface UpdatePamPaymentMethodDto {
  label?: string;
  active?: boolean;
  sortOrder?: number;
}

export interface UpdatePamRegistrationDto {
  nombres?: string;
  apellidos?: string;
  dni?: string;
  celular?: string;
  correo?: string;
  direccion?: string;
  ciudad?: string;
  distrito?: string;
  genero?: string;
  fechaNacimiento?: string;
  comoTeEnteraste?: string;
  plan?: string;
  frecuencia?: string;
  checkoutUrl?: string;
  paymentMethod?: string;
  aceptaPrivacidad?: boolean;
  mpStatus?: string;
  welcomeEmail?: string;
  expiryNotice?: string;
  expiryDate?: string;
}

export interface CreatePamPaymentDto {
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
}

export interface PamAdminStateDto {
  settings: { id: string; benefits: string[]; notes: string[] };
  plans: PamPlanDto[];
  registrations: PamRegistrationDto[];
  popup: MuseoPopupSettingsDto;
}

export type BsaleKardexMovementType =
  | 'document'
  | 'reception'
  | 'consumption'
  | 'opening'
  | 'ending'
  | 'transfer'
  | 'omission';

export interface BsaleOfficeDto {
  id: number;
  name: string;
  address: string;
  isVirtual: boolean;
  state: number;
}

export interface BsaleKardexQueryDto {
  from: string;
  to: string;
  officeIds?: number[];
  /** Incluir filas sintéticas de saldo inicial. Default true. */
  includeOpening?: boolean;
  /** Incluir filas sintéticas de saldo final. Default true. */
  includeEnding?: boolean;
  /** Etiquetar pares despacho interno como traslado. Default true. */
  includeTransfer?: boolean;
  /**
   * Añade filas por salidas de despacho interno sin recepción pareja
   * (olvidaron registrar la entrada). Al sumar endings + omisiones se
   * obtiene el saldo real del producto. Default false.
   */
  forceOmission?: boolean;
  /**
   * Invalida la caché del servidor y vuelve a consultar Bsale.
   * Solo debe enviarse en el primer poll de una sincronización forzada.
   */
  refresh?: boolean;
}

export interface BsaleKardexExportDto extends BsaleKardexQueryDto {
  format: 'csv' | 'xlsx';
}

export interface BsaleKardexMovementDto {
  date: number;
  dateIso: string;
  officeId: number;
  officeName: string;
  movementType: BsaleKardexMovementType;
  documentLabel: string;
  documentNumber: string;
  documentId: number | null;
  variantId: number;
  sku: string;
  productName: string;
  entryQty: number;
  exitQty: number;
  balanceQty: number;
  unitCost: number | null;
}

export interface BsaleKardexResultDto {
  from: string;
  to: string;
  officeIds: number[];
  totalMovements: number;
  movements: BsaleKardexMovementDto[];
}

/** Respuesta corta de POST /api/bsale/kardex (polling; evita 504 en proxies). */
export type BsaleKardexJobDto =
  | { status: 'ready'; data: BsaleKardexResultDto }
  | { status: 'pending'; startedAt: number }
  | { status: 'error'; message: string };

export type NewsletterStatus = 'draft' | 'published';
export type EmailCampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'queued'
  | 'sending'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface NewsletterDto {
  id: string;
  slug: string;
  title: string;
  subject: string;
  htmlBody: string;
  /** GrapesJS project JSON for re-editing. */
  designJson?: string | null;
  /** Optional brand selects header + footer chrome. */
  brand?: NewsletterBrand | null;
  status: NewsletterStatus;
  /** Present on campaign content pickers (shared vs malichimp catalog). */
  scope?: 'shared' | 'malichimp' | 'internal_communications';
  createdAt: string;
  updatedAt: string;
  publicUrl?: string;
}

/** Hub / catalog tables — metadata only (no htmlBody / designJson). */
export interface NewsletterListItemDto {
  id: string;
  slug: string;
  title: string;
  subject: string;
  brand?: NewsletterBrand | null;
  status: NewsletterStatus;
  scope?: 'shared' | 'malichimp' | 'internal_communications';
  createdAt: string;
  updatedAt: string;
  publicUrl?: string | null;
  campaignsCount?: number;
  createdBy?: { email: string; name: string | null } | null;
  editable?: boolean;
}

export interface PaginatedNewslettersDto {
  items: NewsletterListItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CreateNewsletterDto {
  slug: string;
  title: string;
  subject: string;
  htmlBody: string;
  designJson?: string | null;
  brand?: NewsletterBrand | null;
  status?: NewsletterStatus;
}

export interface UpdateNewsletterDto {
  title?: string;
  subject?: string;
  htmlBody?: string;
  designJson?: string | null;
  brand?: NewsletterBrand | null;
  status?: NewsletterStatus;
}

export type LandingStatus = 'draft' | 'published' | 'archived';

export type LandingBlockType =
  | 'hero'
  | 'text'
  | 'feature_list'
  | 'faculty'
  | 'gallery'
  | 'schedule'
  | 'curriculum'
  | 'investment'
  | 'faq'
  | 'cta'
  | 'lead_form'
  | 'footer';

export interface LandingBlock {
  id: string;
  type: LandingBlockType;
  enabled: boolean;
  data: Record<string, unknown>;
}

export interface LandingTheme {
  primary: string;
  secondary: string;
  accent: string;
  ink: string;
  surface: string;
}

export interface LandingDocument {
  logoUrl: string;
  logoAlt: string;
  headerCtaLabel: string;
  logoWidth?: number;
  navigation?: { blockId: string; label: string }[];
  leadFormLayout?: 'inline' | 'sticky';
  theme: LandingTheme;
  blocks: LandingBlock[];
}

export interface LandingPageDto {
  id: string;
  slug: string;
  name: string;
  status: LandingStatus;
  content?: LandingDocument;
  seoTitle: string | null;
  seoDescription: string | null;
  focusKeyphrase: string | null;
  ogImageUrl: string | null;
  publishedVersion: number;
  publishedAt: string | null;
  publicUrl: string | null;
  createdBy?: { name: string; email: string } | null;
  updatedBy?: { name: string; email: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLandingPageDto {
  slug: string;
  name: string;
  content: LandingDocument;
  seoTitle?: string | null;
  seoDescription?: string | null;
  focusKeyphrase?: string | null;
  ogImageUrl?: string | null;
}

export interface UpdateLandingPageDto {
  name?: string;
  content?: LandingDocument;
  seoTitle?: string | null;
  seoDescription?: string | null;
  focusKeyphrase?: string | null;
  ogImageUrl?: string | null;
}

export interface LandingPreviewDto {
  name: string;
  content: LandingDocument;
  seoTitle?: string | null;
  seoDescription?: string | null;
  ogImageUrl?: string | null;
}

/**
 * Plantilla inicial basada exclusivamente en la ficha pública vigente de
 * Gestión Cultural. El contenido comercial debe revisarse por edición antes
 * de publicarse.
 */
export const DEFAULT_LANDING_FOOTER = {
  title: 'MALI EDUCACIÓN',
  subtitle: 'Museo de Arte de Lima',
  links: [
    { label: 'Cursos y Talleres', url: 'https://educacion.mali.pe/cursos-de-arte/' },
    { label: 'Extensión Profesional', url: 'https://educacion.mali.pe/extension-profesional/' },
    { label: 'Experiencias Educativas', url: 'https://educacion.mali.pe/experiencias-educativas/' },
    { label: 'Arte Empresa', url: 'https://educacion.mali.pe/arte-empresa/' },
    { label: 'Nosotros', url: 'https://educacion.mali.pe/nosotros/' },
  ],
  instagramUrl: 'https://www.instagram.com/malieducacion/',
  tiktokUrl: 'https://www.tiktok.com/@malieducacion',
  facebookUrl: 'https://www.facebook.com/cursosmali',
  linkedinUrl: 'https://pe.linkedin.com/company/museodeartedelima',
};

export const DEFAULT_GESTION_CULTURAL_LANDING_CONTENT: LandingDocument = {
  logoUrl:
    'https://educacion.mali.pe/wp-content/uploads/2025/02/logo.png',
  logoAlt: 'MALI Educación',
  headerCtaLabel: 'Solicitar información',
  logoWidth: 270,
  leadFormLayout: 'sticky',
  navigation: [
    { blockId: 'programa', label: 'Programa' },
    { blockId: 'malla', label: 'Plan de estudios' },
    { blockId: 'docentes', label: 'Docentes' },
    { blockId: 'modalidades', label: 'Modalidades' },
    { blockId: 'inversion', label: 'Inversión' },
  ],
  theme: {
    primary: '#5c1599',
    secondary: '#7f21c3',
    accent: '#e2008c',
    ink: '#101018',
    surface: '#f8f6fb',
  },
  blocks: [
    {
      id: 'hero',
      type: 'hero',
      enabled: true,
      data: {
        backgroundColor: '#003C7C',
        videoUrl: 'https://educacion.mali.pe/wp-content/uploads/2026/10/Adobe-Express-Testimonios_PEGC_25mb.mp4',
        eyebrow: 'Extensión Profesional',
        title: 'Programa de Especialización en Gestión Cultural',
        body:
          'Formación integral para profesionalizar a quienes desean liderar, diseñar y gestionar proyectos culturales con impacto social, institucional y creativo.',
        imageUrl:
          'https://educacion.mali.pe/wp-content/uploads/2025/11/Gestion-Cultural.webp',
        imageAlt:
          'Gestor cultural presentando un proyecto durante la especialización en gestión cultural del MALI',
        ctaLabel: 'Quiero recibir información',
        facts: [
          { label: 'Duración', value: '9 meses · 280 horas académicas' },
          { label: 'Virtual', value: 'Inicio 25 de noviembre de 2026' },
          { label: 'Presencial', value: 'Inicio 26 de noviembre de 2026' },
        ],
      },
    },
    {
      id: 'programa',
      type: 'text',
      enabled: true,
      data: {
        eyebrow: 'Sobre el programa',
        title: 'Te contamos sobre el programa',
        body:
          'Desde 2008, el MALI forma gestores culturales con una visión estratégica, crítica y aplicada. A lo largo de 9 meses, los participantes adquieren herramientas prácticas para desarrollar proyectos culturales, analizar políticas culturales, gestionar organizaciones culturales y comprender el funcionamiento de la industria creativa en contextos locales y nacionales.',
      },
    },
    {
      id: 'beneficios',
      type: 'feature_list',
      enabled: true,
      data: {
        eyebrow: 'Beneficios',
        title: 'Una formación conectada con el sector cultural',
        intro: '',
        items: [
          {
            title: 'Experiencia docente',
            description:
              'Docentes con amplia experiencia nacional e internacional.',
          },
          {
            title: 'Red profesional',
            description:
              'Red de contactos profesionales en el sector cultural.',
          },
          {
            title: 'Enfoque aplicado',
            description:
              'Formación aplicada y alineada al contexto peruano.',
          },
          {
            title: 'Experiencia MALI',
            description:
              'Clases presenciales en el Museo de Arte de Lima.',
          },
        ],
      },
    },
    {
      id: 'perfil', type: 'feature_list', enabled: true,
      data: {
        eyebrow: 'Perfil del participante', title: '¿Dónde te ves hoy?',
        intro: 'Conecta el programa con tu siguiente paso profesional.',
        items: [
          { title: 'Trabajo en cultura', description: 'Profesionaliza tu experiencia y estructura mejor proyectos, presupuestos, estrategias de públicos, comunicación y evaluación.' },
          { title: 'Sector público', description: 'Fortalece tu capacidad para formular, articular y evaluar iniciativas culturales desde municipalidades, ministerios, instituciones y organismos públicos.' },
          { title: 'Artista o creativo', description: 'Convierte una idea artística en un proyecto con públicos, aliados, presupuesto y estrategia de comunicación.' },
          { title: 'Tengo un proyecto', description: 'Ordena tu propuesta, clarifica objetivos y construye una ruta de financiamiento.' },
          { title: 'Quiero ingresar al sector', description: 'Conoce el ecosistema, su marco institucional y las herramientas clave para participar en proyectos y organizaciones culturales.' },
        ],
      },
    },
    {
      id: 'malla', type: 'curriculum', enabled: true,
      data: {
        eyebrow: 'Plan de estudios', title: 'Una visión 360° del ecosistema cultural',
        intro: 'Fundamentos, gestión, comunicación, liderazgo y desarrollo de proyectos.',
        items: GESTION_CULTURAL_MODULES,
        finalTitle: 'Proyecto Integrador Final',
        finalDescription: 'Aplicación e integración de conceptos y herramientas aprendidas mediante el desarrollo y sustentación de una propuesta cultural.',
      },
    },
    {
      id: 'metodologia',
      type: 'feature_list',
      enabled: true,
      data: {
        eyebrow: 'Metodología',
        title: 'Aprendizaje teórico y práctico',
        intro: '',
        items: [
          {
            title: 'Clases aplicadas',
            description: 'Clases con enfoque teórico-práctico.',
          },
          {
            title: 'Casos reales',
            description: 'Resolución de casos reales del sector cultural.',
          },
          {
            title: 'Trabajo colaborativo',
            description: 'Talleres aplicados y trabajo colaborativo.',
          },
          {
            title: 'Especialistas',
            description:
              'Charlas maestras con especialistas nacionales e internacionales.',
          },
          {
            title: 'Proyecto final',
            description:
              'Acompañamiento docente y asesorías para el proyecto final.',
          },
        ],
      },
    },
    {
      id: 'docentes',
      type: 'faculty',
      enabled: true,
      data: {
        eyebrow: 'Plana docente',
        title: 'Aprende de profesionales vinculados al sector cultural',
        intro:
          'El programa cuenta con docentes de amplia experiencia nacional e internacional.',
        note: 'La participación de docentes puede variar según la edición del programa.',
        items: GESTION_CULTURAL_FACULTY,
      },
    },
    {
      id: 'experiencia-mali',
      type: 'gallery',
      enabled: true,
      data: {
        eyebrow: 'Experiencia MALI',
        title: 'Una formación conectada con la comunidad y el museo',
        intro:
          'Espacios, encuentros y experiencias que forman parte del ecosistema de MALI Educación.',
        items: [
          {
            imageUrl:
              'https://educacion.mali.pe/wp-content/uploads/2026/10/estudiantes_grupal_2.jpg',
            imageAlt:
              'Participantes y profesionales reunidos en una actividad cultural',
            caption: 'Comunidad y proyectos culturales',
          },
          {
            imageUrl:
              'https://educacion.mali.pe/wp-content/uploads/2026/10/ambiente_recepcion_area_educacion.jpg',
            imageAlt: 'Recepción del área de MALI Educación',
            caption: 'Espacios de MALI Educación',
          },
          {
            imageUrl:
              'https://educacion.mali.pe/wp-content/uploads/2026/10/estudiantes_grupal.jpg',
            imageAlt: 'Participantes del MALI mostrando sus certificados',
            caption: 'Cierre y certificación',
          },
        ],
      },
    },
    {
      id: 'modalidades',
      type: 'schedule',
      enabled: true,
      data: {
        eyebrow: 'Modalidades',
        title: 'Elige cómo participar',
        items: [
          {
            title: 'Virtual',
            date: 'Inicio: 25 de noviembre de 2026',
            location: 'Av. Paseo Colón 125 · Museo de Arte de Lima',
            schedule:
              'Lunes y miércoles de 7:00 a 10:30 p. m. (30 min de break)',
          },
          {
            title: 'Presencial',
            date: 'Inicio: 26 de noviembre de 2026',
            location: 'Museo de Arte de Lima · Av. Paseo Colón 125',
            schedule:
              'Martes y jueves de 7:00 a 10:10 p. m. (10 min de break)',
          },
        ],
      },
    },
    {
      id: 'inversion', type: 'investment', enabled: true,
      data: {
        eyebrow: 'Inversión referencial', title: 'Planifica tu siguiente paso',
        currency: 'S/', enrollment: '490', installments: '10', installmentAmount: '630',
        note: 'Inversión referencial. Consulta la tarifa, las condiciones y los beneficios vigentes de la edición.',
        regularTuition: '490', regularInstallments: '10', regularInstallmentAmount: '630',
        totalAmount: '6,790',
        cashPrice: '5,400', benefitInstallments: '12', benefitInstallmentAmount: '450',
        benefitLabel: '12 cuotas sin intereses',
        paymentMethods: 'BCP Visa, BBVA, Interbank, Diners Club, Scotiabank',
        paymentNote: 'Promoción exclusiva con tarjetas de crédito seleccionadas.\nCon BCP solo con tarjetas VISA.',
        label: 'Consultar beneficios',
      },
    },
    {
      id: 'whatsapp',
      type: 'cta',
      enabled: true,
      data: {
        eyebrow: 'Atención Extensión Profesional',
        title: '¿Tienes consultas sobre el programa?',
        body: 'Nuestros asesores están listos para atender tus consultas.',
        label: 'Conversar por WhatsApp',
        url: 'https://api.whatsapp.com/send?phone=922172157&text=%C2%A1Hola+MALI+Educaci%C3%B3n%21+Deseo+informaci%C3%B3n+del+curso+Programa+de+Especializaci%C3%B3n+en+Gesti%C3%B3n+Cultural',
      },
    },
    {
      id: 'brochure',
      type: 'cta',
      enabled: true,
      data: {
        eyebrow: 'Información completa',
        title: 'Conoce todos los detalles del programa',
        body:
          'Revisa la información académica y práctica en el brochure oficial.',
        label: 'Descargar brochure',
        url: 'https://educacion.mali.pe/wp-content/uploads/2026/01/Brochure-Gestion-Cultural.pdf',
      },
    },
    {
      id: 'preguntas',
      type: 'faq',
      enabled: true,
      data: {
        eyebrow: 'Preguntas frecuentes',
        title: 'Resolvemos tus dudas',
        items: [
          {
            question: '¿Qué es la gestión cultural y para qué sirve?',
            answer:
              'Es el conjunto de estrategias para planificar, gestionar y desarrollar proyectos culturales con impacto social.',
          },
          {
            question: '¿Quién puede estudiar esta especialización?',
            answer:
              'Profesionales del sector cultural, funcionarios públicos y personas interesadas en la formación cultural.',
          },
          {
            question: '¿Necesito experiencia previa?',
            answer:
              'No. El programa parte de bases y avanza hacia la aplicación práctica.',
          },
          {
            question: '¿Qué certificado obtengo?',
            answer:
              'Un certificado de especialización otorgado por el Museo de Arte de Lima – MALI.',
          },
          {
            question: '¿Dónde se dictan las clases?',
            answer:
              'De forma presencial en el Museo de Arte de Lima y de forma virtual a través de la plataforma del MALI.',
          },
        ],
      },
    },
    {
      id: 'contacto',
      type: 'lead_form',
      enabled: true,
      data: {
        eyebrow: 'Conversemos',
        title: 'Quiero recibir información',
        body: 'Estamos listos para brindarte la asesoría que necesitas.',
        submitLabel: 'Enviar información',
        area: 'educacion_ep',
        courseSlug:
          'industrias-culturales-programa-especializacion-gestion-cultural',
        courseTitle: 'Programa de Especialización en Gestión Cultural',
        whatsappPhone: '922172157',
        backgroundColor: '#f8f6fb',
        privacyUrl:
          'https://educacion.mali.pe/wp-content/uploads/2026/01/Uso_de_datos_Terminos_y_condiciones_Mali_Educacion_2026.pdf',
      },
    },
    {
      id: 'footer',
      type: 'footer',
      enabled: true,
      data: {
        ...DEFAULT_LANDING_FOOTER,
      },
    },
  ],
};

/** Añade contenido aprobado faltante sin reemplazar textos, tarifas o perfiles ya editados. */
export function upgradeGestionCulturalLanding(current: LandingDocument): LandingDocument {
  const defaults = DEFAULT_GESTION_CULTURAL_LANDING_CONTENT;
  const blocks = JSON.parse(JSON.stringify(current.blocks)) as LandingBlock[];
  for (const id of ['perfil', 'malla', 'docentes', 'experiencia-mali', 'inversion']) {
    const source = defaults.blocks.find((block) => block.id === id)!;
    const existing = blocks.find((block) => block.id === id);
    if (!existing) {
      const defaultIndex = defaults.blocks.indexOf(source);
      const preceding = defaults.blocks.slice(0, defaultIndex).reverse()
        .map((block) => blocks.findIndex((item) => item.id === block.id)).find((index) => index >= 0);
      blocks.splice(preceding === undefined ? blocks.length : preceding + 1, 0,
        JSON.parse(JSON.stringify(source)) as LandingBlock);
    } else if (id === 'docentes' && Array.isArray(existing.data.items) &&
      existing.data.items.every((item) => !item.name && !item.description && !item.role && !item.linkedinUrl)) {
      existing.data.items = JSON.parse(JSON.stringify(source.data.items));
    }
  }
  for (const block of blocks) {
    if (block.type === 'hero') {
      block.data = { backgroundColor: '#003C7C', ...block.data };
      if (typeof block.data.videoUrl !== 'string' || !block.data.videoUrl.trim()) {
        block.data.videoUrl = defaults.blocks.find((item) => item.type === 'hero')!.data.videoUrl;
      }
    }
    if (block.type === 'faculty' && Array.isArray(block.data.items)) {
      block.data.items = block.data.items.map((item) => item && typeof item === 'object' &&
        (typeof item.linkedinUrl !== 'string' || !item.linkedinUrl.trim())
        ? { ...item, linkedinUrl: 'https://www.linkedin.com/' } : item);
    }
  }
  return {
    ...current,
    logoUrl: !current.logoUrl || current.logoUrl === 'https://mali-assets.s3.us-east-1.amazonaws.com/assets-web-mali/Logo_MALI_Educacion.png'
      ? defaults.logoUrl : current.logoUrl,
    logoWidth: current.logoWidth ?? defaults.logoWidth,
    navigation: current.navigation ?? defaults.navigation?.map((item) => ({ ...item })),
    leadFormLayout: current.leadFormLayout ?? 'sticky',
    blocks,
  };
}

export interface EmailCampaignDto {
  id: string;
  newsletterId: string;
  name: string;
  status: EmailCampaignStatus;
  audienceArea: string;
  audienceSegment: string | null;
  audienceSegments: string[];
  audienceExcludeSegments: string[];
  audienceAttrKey: string | null;
  audienceAttrValue: string | null;
  totalRecipients: number;
  sentCount: number;
  openCount: number;
  clickCount: number;
  errorCount: number;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface CreateEmailCampaignDto {
  newsletterId: string;
  name: string;
  audienceArea?: string;
  /** @deprecated Prefer audienceSegments */
  audienceSegment?: string;
  audienceSegments?: string[];
  audienceExcludeSegments?: string[];
  audienceAttrKey?: string;
  audienceAttrValue?: string;
  /** ISO datetime; when set, campaign is created as scheduled. */
  scheduledAt?: string;
}

export interface PreviewEmailAudienceDto {
  audienceArea?: string;
  audienceSegments: string[];
  audienceExcludeSegments?: string[];
  audienceAttrKey?: string;
  audienceAttrValue?: string;
}

export interface EmailAudiencePreviewDto {
  total: number;
  area: string;
  sample: Array<{
    contact_id: number;
    email: string;
    name: string;
    last_name: string;
  }>;
}

export interface EmailCampaignStatsDto {
  openRate: number;
  clickRate: number;
  opensByDay: Array<{ day: string; count: number }>;
  clicksByDay: Array<{ day: string; count: number }>;
  campaign: EmailCampaignDto;
}
