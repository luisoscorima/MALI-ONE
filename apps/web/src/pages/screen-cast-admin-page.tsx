import { PageHeader } from '@/components/page-header';
import { IconActionButton } from '@/components/icon-action-button';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowLeft,
  Cast,
  Copy,
  CopyPlus,
  Eye,
  Film,
  LifeBuoy,
  Link2,
  ListMusic,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  isScreenCastPortrait,
  type ScreenCastBridgeDto,
  type ScreenCastControlProtocol,
  type ScreenCastMediaType,
  type ScreenCastMonitorDto,
  type ScreenCastOrientation,
  type ScreenCastPlaylistDto,
  type ScreenCastPlaylistItemDto,
  type ScreenCastPlaylistMonitorRefDto,
  type ScreenCastPlaylistPreviewDto,
} from '@mali-one/shared';
import { PageLoading, EmptyState, AlertBanner } from '@/components/feedback';
import { ScreenCastMediaUrlField } from '@/components/screen-cast-media-url-field';
import {
  ScheduleActiveBadge,
  ScreenCastSchedulePanel,
} from '@/components/screen-cast-schedule-panel';
import { api } from '@/lib/api';
import {
  isFloatingLayerBlockingDismiss,
  notifyFloatingLayerOpen,
  withNativeFilePickerGuard,
} from '@/lib/floating-layer';
import { useToast } from '@/contexts/toast-context';
import { useConfirm } from '@/hooks/use-confirm';
import { cn } from '@/lib/utils';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingSwitchInline,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableShell,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui';

type PlaylistSummary = ScreenCastPlaylistDto & {
  _count?: { monitors: number; items: number };
  monitors?: ScreenCastPlaylistMonitorRefDto[];
  previewItems?: ScreenCastPlaylistPreviewDto[];
};

type ItemDraft = {
  id?: string;
  mediaUrl: string;
  mediaType: ScreenCastMediaType;
  durationMs: number;
  activo: boolean;
};

type MonitorDraft = {
  id?: string;
  screenKey: string;
  name: string;
  location: string;
  orientation: ScreenCastOrientation;
  playlistId: string;
  photoUrl: string;
  controlProtocol: ScreenCastControlProtocol;
  bridgeId: string;
  macAddress: string;
  lanIp: string;
};

type AdminTab = 'playlists' | 'monitors' | 'schedule' | 'preview';

const ADMIN_TABS = new Set<AdminTab>([
  'playlists',
  'monitors',
  'schedule',
  'preview',
]);

function parseAdminTab(tab: string | null, section: string | null): AdminTab {
  if (tab && ADMIN_TABS.has(tab as AdminTab)) return tab as AdminTab;
  // Compat: URLs anteriores con ?section= dentro de Configuración
  if (section === 'monitors' || section === 'schedule' || section === 'playlists') {
    return section;
  }
  return 'playlists';
}

const DURATION_PRESETS_SEC = [5, 10, 15, 30] as const;

function emptyItem(): ItemDraft {
  return {
    mediaUrl: '',
    mediaType: 'image',
    durationMs: 10_000,
    activo: true,
  };
}

function itemDraftEquals(a: ItemDraft, b: ItemDraft): boolean {
  return (
    a.id === b.id &&
    a.mediaUrl === b.mediaUrl &&
    a.mediaType === b.mediaType &&
    a.durationMs === b.durationMs &&
    a.activo === b.activo
  );
}

function cloneItemDraft(draft: ItemDraft): ItemDraft {
  return { ...draft };
}

function emptyMonitorDraft(): MonitorDraft {
  return {
    screenKey: '',
    name: '',
    location: '',
    orientation: 'LANDSCAPE',
    playlistId: '',
    photoUrl: '',
    controlProtocol: 'NONE',
    bridgeId: '',
    macAddress: '',
    lanIp: '',
  };
}

function powerStateLabel(state: ScreenCastMonitorDto['powerState']): string {
  switch (state) {
    case 'ON':
      return 'Encendido';
    case 'SOFT_OFF':
      return 'Modo noche';
    case 'POWERING_OFF':
      return 'Apagando…';
    case 'OFF':
      return 'Apagado';
    case 'POWERING_ON':
      return 'Encendiendo…';
    default:
      return 'Desconocido';
  }
}

function playerUrl(screenKey: string, path: '/screen-cast' | '/kiosk'): string {
  return `${window.location.origin}${path}?id=${encodeURIComponent(screenKey)}`;
}

function orientationLabel(orientation: ScreenCastOrientation): string {
  if (orientation === 'PORTRAIT') return 'Vertical';
  if (orientation === 'PORTRAIT_FLIPPED') return 'Vertical invertido';
  return 'Horizontal';
}

function formatLastSeen(iso: string | null | undefined): string {
  if (!iso) return 'Nunca visto';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 0) return date.toLocaleString();
  const sec = Math.floor(diffMs / 1000);
  if (sec < 45) return 'hace unos segundos';
  const min = Math.floor(sec / 60);
  if (min < 60) return `hace ${min} min`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `hace ${hrs} h`;
  return date.toLocaleString();
}

function OnlineStatusBadge({
  online,
  lastSeenAt,
}: {
  online: boolean;
  lastSeenAt: string | null | undefined;
}) {
  const absolute =
    lastSeenAt && !Number.isNaN(new Date(lastSeenAt).getTime())
      ? new Date(lastSeenAt).toLocaleString()
      : null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          variant={online ? 'default' : 'secondary'}
          className="cursor-default"
        >
          {online ? 'Conectado' : 'Desconectado'}
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs text-center">
        <p>Última vez: {formatLastSeen(lastSeenAt)}</p>
        {absolute ? (
          <p className="mt-0.5 text-[11px] opacity-80">{absolute}</p>
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}

const playbackErrorDate = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Lima',
});

function MonitorPlaybackError({
  monitor,
  className,
}: {
  monitor: ScreenCastMonitorDto;
  className?: string;
}) {
  if (!monitor.lastError) return null;
  const detail = monitor.lastErrorDetail;
  const since = detail ? new Date(detail.since) : null;
  const item = detail?.itemIndex == null ? null : `Ítem ${detail.itemIndex + 1}`;
  const source = [item, detail?.mediaName].filter(Boolean).join(' · ');

  return (
    <div className={cn('space-y-0.5 text-destructive', className)}>
      <p className="font-medium">{monitor.lastError}</p>
      {source && <p className="break-all text-foreground">{source}</p>}
      {since && !Number.isNaN(since.getTime()) && (
        <p className="text-muted-foreground">
          Desde <time dateTime={detail?.since}>{playbackErrorDate.format(since)}</time>
        </p>
      )}
    </div>
  );
}

function monitorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

function MediaThumb({
  mediaUrl,
  mediaType,
  className,
}: {
  mediaUrl: string;
  mediaType: ScreenCastMediaType;
  className?: string;
}) {
  if (mediaType === 'video') {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center gap-1 bg-muted text-muted-foreground',
          className,
        )}
      >
        <Film size={20} />
        <span className="text-[10px] font-semibold tracking-wide">MP4</span>
      </div>
    );
  }
  return (
    <img src={mediaUrl} alt="" className={cn('object-cover', className)} />
  );
}

function MonitorAvatar({
  name,
  photoUrl,
  className,
}: {
  name: string;
  photoUrl?: string | null;
  className?: string;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);

  if (photoUrl) {
    return (
      <>
        <button
          type="button"
          title={`Ver foto de ${name}`}
          aria-label={`Ver foto de ${name}`}
          className={cn(
            'size-7 shrink-0 overflow-hidden rounded-full border border-background transition-opacity hover:opacity-90',
            className,
          )}
          onClick={(e) => {
            e.stopPropagation();
            setPreviewOpen(true);
          }}
        >
          <img
            src={photoUrl}
            alt=""
            className="size-full object-cover"
            draggable={false}
          />
        </button>
        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className="max-w-md gap-3 p-4 sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{name}</DialogTitle>
              <DialogDescription className="sr-only">
                Vista previa de la foto del monitor
              </DialogDescription>
            </DialogHeader>
            <img
              src={photoUrl}
              alt={name}
              className="max-h-[min(70vh,560px)] w-full rounded-md object-contain bg-muted"
            />
          </DialogContent>
        </Dialog>
      </>
    );
  }
  return (
    <span
      className={cn(
        'flex size-7 items-center justify-center rounded-full border border-background bg-muted text-[10px] font-semibold text-muted-foreground',
        className,
      )}
    >
      {monitorInitials(name)}
    </span>
  );
}

function MonitorAvatarStack({
  monitors,
}: {
  monitors: ScreenCastPlaylistMonitorRefDto[];
}) {
  if (monitors.length === 0) {
    return <span className="text-muted">—</span>;
  }

  const visible = monitors.slice(0, 3);
  const overflow = monitors.length - visible.length;
  const names = monitors.map((m) => m.name).join(', ');

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex cursor-default items-center">
          {visible.map((m, index) => (
            <span
              key={m.id}
              title={m.name}
              className={cn(index > 0 && '-ml-1.5')}
            >
              <MonitorAvatar name={m.name} photoUrl={m.photoUrl} />
            </span>
          ))}
          {overflow > 0 ? (
            <span className="-ml-1.5 flex size-7 items-center justify-center rounded-full border border-background bg-muted text-[10px] font-semibold text-muted-foreground">
              +{overflow}
            </span>
          ) : null}
        </div>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs">
        {names}
      </TooltipContent>
    </Tooltip>
  );
}

function PlaylistPreviewStack({
  items,
}: {
  items: ScreenCastPlaylistPreviewDto[];
}) {
  if (items.length === 0) {
    return <span className="text-muted">—</span>;
  }
  return (
    <div className="flex items-center gap-1">
      {items.slice(0, 4).map((item, index) => (
        <span
          key={`${item.mediaUrl}-${index}`}
          className="size-8 shrink-0 overflow-hidden rounded bg-muted"
        >
          <MediaThumb
            mediaUrl={item.mediaUrl}
            mediaType={item.mediaType}
            className="h-full w-full"
          />
        </span>
      ))}
    </div>
  );
}

function LivePlaylistBadge({ monitorNames }: { monitorNames: string[] }) {
  if (monitorNames.length === 0) return null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="default" className="cursor-default gap-1">
          <Cast size={12} />
          Live
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs">
        En pantalla: {monitorNames.join(', ')}
      </TooltipContent>
    </Tooltip>
  );
}

function SortablePlaylistItemCard({
  item,
  disabled,
  onEdit,
  onDuplicate,
  onRemove,
  onPreview,
}: {
  item: ScreenCastPlaylistItemDto;
  disabled?: boolean;
  onEdit: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onPreview: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id, disabled });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={cn(
        'group relative aspect-video overflow-hidden rounded-md border bg-muted',
        isDragging && 'z-10 opacity-80 shadow-lg ring-2 ring-primary/40',
        !item.activo && 'opacity-60',
      )}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-grab touch-none active:cursor-grabbing"
        aria-label="Arrastrar para reordenar"
        {...attributes}
        {...listeners}
      >
        <MediaThumb
          mediaUrl={item.mediaUrl}
          mediaType={item.mediaType}
          className="pointer-events-none h-full w-full"
        />
      </button>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 to-transparent px-2 pb-1.5 pt-6 text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {item.mediaType === 'video'
          ? 'video'
          : `${item.mediaType} · ${Math.round(item.durationMs / 1000)}s`}
        {!item.activo ? ' · inactivo' : ''}
      </div>
      <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <IconActionButton
          variant="secondary"
          className="pointer-events-auto size-10 shadow-sm"
          label="Ver en pantalla completa"
          onClick={onPreview}
        >
          <Eye size={18} />
        </IconActionButton>
      </div>
      <div className="absolute inset-x-0 top-0 z-20 flex justify-end gap-1 p-1.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <IconActionButton
          id={`sc-item-edit-${item.id}`}
          variant="secondary"
          className="size-7 shadow-sm"
          label="Editar"
          onClick={onEdit}
        >
          <Pencil size={14} />
        </IconActionButton>
        <IconActionButton
          variant="secondary"
          className="size-7 shadow-sm"
          label="Duplicar"
          onClick={onDuplicate}
        >
          <CopyPlus size={14} />
        </IconActionButton>
        <IconActionButton
          variant="secondary"
          className="size-7 shadow-sm"
          label="Eliminar"
          onClick={onRemove}
        >
          <Trash2 size={14} />
        </IconActionButton>
      </div>
    </div>
  );
}

export function ScreenCastAdminPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseAdminTab(
    searchParams.get('tab'),
    searchParams.get('section'),
  );

  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [monitors, setMonitors] = useState<ScreenCastMonitorDto[]>([]);
  const [bridges, setBridges] = useState<ScreenCastBridgeDto[]>([]);
  const [bridgeName, setBridgeName] = useState('');
  const [bridgeSiteKey, setBridgeSiteKey] = useState('');
  const [lastBridgeSecret, setLastBridgeSecret] = useState<string | null>(null);
  const [controlBusyId, setControlBusyId] = useState<string | null>(null);
  const [pairingMonitorId, setPairingMonitorId] = useState<string | null>(null);
  const [pairingSecondsLeft, setPairingSecondsLeft] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [playlistSearch, setPlaylistSearch] = useState('');
  const [playlistLiveFilter, setPlaylistLiveFilter] = useState('all');
  const [playlistActivoFilter, setPlaylistActivoFilter] = useState('all');
  const [monitorSearch, setMonitorSearch] = useState('');
  const [connectionFilter, setConnectionFilter] = useState('all');
  const [assignmentFilter, setAssignmentFilter] = useState('all');
  const [scheduleMonthCursor, setScheduleMonthCursor] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );

  function setActiveTab(next: AdminTab) {
    const params = new URLSearchParams(searchParams);
    params.delete('section');
    if (next === 'playlists') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  }

  const [playlistDialogOpen, setPlaylistDialogOpen] = useState(false);
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(
    null,
  );
  const [playlistName, setPlaylistName] = useState('');
  const [playlistCrossfade, setPlaylistCrossfade] = useState(false);
  const [playlistKenBurns, setPlaylistKenBurns] = useState(false);
  const [items, setItems] = useState<ScreenCastPlaylistItemDto[]>([]);
  const [loadingPlaylist, setLoadingPlaylist] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [reordering, setReordering] = useState(false);

  const [itemDraft, setItemDraft] = useState<ItemDraft | null>(null);
  const [itemMediaPreview, setItemMediaPreview] =
    useState<ScreenCastPlaylistItemDto | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const itemBaselineRef = useRef<ItemDraft | null>(null);
  const itemFocusReturnRef = useRef<string | null>(null);

  const [monitorDialogOpen, setMonitorDialogOpen] = useState(false);
  const [monitorDraft, setMonitorDraft] = useState<MonitorDraft | null>(null);
  const [savingMonitor, setSavingMonitor] = useState(false);
  const [uploadingMonitorPhoto, setUploadingMonitorPhoto] = useState(false);
  const monitorPhotoInputRef = useRef<HTMLInputElement>(null);

  const itemSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const [previewKey, setPreviewKey] = useState(0);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingMonitorId, setSyncingMonitorId] = useState<string | null>(null);
  const [previewMonitorId, setPreviewMonitorId] = useState<string | null>(null);

  const loadLists = useCallback(async () => {
    try {
      const [p, m, b] = await Promise.all([
        api.listScreenCastPlaylists(),
        api.listScreenCastMonitors(),
        api.listScreenCastBridges().catch(() => [] as ScreenCastBridgeDto[]),
      ]);
      setPlaylists(p);
      setMonitors(m);
      setBridges(b);
      setError('');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error al cargar';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const loadPlaylistDetail = useCallback(
    async (id: string) => {
      setLoadingPlaylist(true);
      try {
        const data = await api.getScreenCastPlaylist(id);
        setPlaylistName(data.name);
        setPlaylistCrossfade(data.crossfade ?? false);
        setPlaylistKenBurns(data.kenBurns ?? false);
        setItems(data.items ?? []);
      } catch (e) {
        toast.error(
          e instanceof Error ? e.message : 'Error al cargar playlist',
        );
        setPlaylistDialogOpen(false);
        setEditingPlaylistId(null);
      } finally {
        setLoadingPlaylist(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  useEffect(() => {
    if (playlistDialogOpen && editingPlaylistId) {
      void loadPlaylistDetail(editingPlaylistId);
    }
  }, [playlistDialogOpen, editingPlaylistId, loadPlaylistDetail]);

  const itemPanelKey = itemDraft ? (itemDraft.id ?? 'new') : null;
  useEffect(() => {
    if (!itemPanelKey || !playlistDialogOpen) return;
    const timer = window.setTimeout(() => {
      document.getElementById('sc-item-media-url')?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [itemPanelKey, playlistDialogOpen]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void Promise.all([
        api.listScreenCastPlaylists(),
        api.listScreenCastMonitors(),
      ])
        .then(([p, m]) => {
          setPlaylists(p);
          setMonitors(m);
        })
        .catch(() => undefined);
    }, 5_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (monitors.length === 0) {
      setPreviewMonitorId(null);
      return;
    }
    setPreviewMonitorId((current) => {
      if (current && monitors.some((m) => m.id === current)) return current;
      return monitors[0]!.id;
    });
  }, [monitors]);

  const playlistMonitorOrients = useMemo(() => {
    if (!editingPlaylistId) {
      return { hasPortraitMonitors: false, hasLandscapeMonitors: false };
    }
    const assigned = monitors.filter((m) => m.playlistId === editingPlaylistId);
    return {
      hasPortraitMonitors: assigned.some((m) =>
        isScreenCastPortrait(m.orientation),
      ),
      hasLandscapeMonitors: assigned.some((m) => m.orientation === 'LANDSCAPE'),
    };
  }, [editingPlaylistId, monitors]);

  function openPlaylistEditor(id: string) {
    setEditingPlaylistId(id);
    setLoadingPlaylist(true);
    itemBaselineRef.current = null;
    itemFocusReturnRef.current = null;
    setItemDraft(null);
    setPlaylistDialogOpen(true);
  }

  function openCreatePlaylist() {
    setEditingPlaylistId(null);
    setPlaylistName('');
    setPlaylistCrossfade(false);
    setPlaylistKenBurns(false);
    setItems([]);
    setLoadingPlaylist(false);
    itemBaselineRef.current = null;
    itemFocusReturnRef.current = null;
    setItemDraft(null);
    setPlaylistDialogOpen(true);
  }

  function closePlaylistEditor() {
    setPlaylistDialogOpen(false);
    setEditingPlaylistId(null);
    itemBaselineRef.current = null;
    itemFocusReturnRef.current = null;
    setItemDraft(null);
    setItemMediaPreview(null);
    setItems([]);
    setPlaylistCrossfade(false);
    setPlaylistKenBurns(false);
  }

  function closeItemMediaPreview() {
    setItemMediaPreview(null);
    // Evita que el mismo click cierre el dialog de playlist.
    notifyFloatingLayerOpen(false);
  }

  async function ensurePlaylistSaved(): Promise<string | null> {
    const trimmed = playlistName.trim();
    if (!trimmed) {
      toast.error('Pon un nombre a la playlist antes de continuar');
      return null;
    }
    if (editingPlaylistId) return editingPlaylistId;

    setSavingMeta(true);
    try {
      const created = await api.createScreenCastPlaylist({
        name: trimmed,
        activo: true,
        crossfade: playlistCrossfade,
        kenBurns: playlistKenBurns,
      });
      setEditingPlaylistId(created.id);
      await loadLists();
      await loadPlaylistDetail(created.id);
      return created.id;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al crear');
      return null;
    } finally {
      setSavingMeta(false);
    }
  }

  async function savePlaylistMeta() {
    const trimmed = playlistName.trim();
    if (!trimmed) {
      toast.error('El nombre es obligatorio');
      return;
    }

    setSavingMeta(true);
    try {
      if (!editingPlaylistId) {
        await api.createScreenCastPlaylist({
          name: trimmed,
          activo: true,
          crossfade: playlistCrossfade,
          kenBurns: playlistKenBurns,
        });
        toast.success('Playlist creada');
      } else {
        await api.updateScreenCastPlaylist(editingPlaylistId, {
          name: trimmed,
          crossfade: playlistCrossfade,
          kenBurns: playlistKenBurns,
        });
        toast.success('Playlist guardada');
      }
      await loadLists();
      closePlaylistEditor();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al guardar');
    } finally {
      setSavingMeta(false);
    }
  }

  async function duplicatePlaylist(playlist: PlaylistSummary) {
    try {
      const created = await api.duplicateScreenCastPlaylist(playlist.id);
      toast.success('Playlist duplicada');
      await loadLists();
      openPlaylistEditor(created.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al duplicar');
    }
  }

  async function removePlaylist(playlist: PlaylistSummary) {
    const ok = await confirm({
      title: `¿Eliminar «${playlist.name}»?`,
      description: 'Los monitores asignados quedarán sin playlist.',
      confirmLabel: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api.deleteScreenCastPlaylist(playlist.id);
      toast.success('Playlist eliminada');
      if (editingPlaylistId === playlist.id) closePlaylistEditor();
      await loadLists();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al eliminar');
    }
  }

  async function togglePlaylistActivo(
    playlist: PlaylistSummary,
    next: boolean,
  ) {
    if (!next) {
      const assigned =
        playlist.monitors?.length ?? playlist._count?.monitors ?? 0;
      if (assigned > 0) {
        const ok = await confirm({
          title: `¿Desactivar «${playlist.name}»?`,
          description: `Se desasignará de ${assigned} monitor${assigned === 1 ? '' : 'es'}.`,
          confirmLabel: 'Desactivar',
          variant: 'destructive',
        });
        if (!ok) return;
      }
    }

    const previous = playlist.activo;
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlist.id
          ? {
              ...p,
              activo: next,
              monitors: next ? p.monitors : [],
              _count: p._count
                ? {
                    ...p._count,
                    monitors: next ? p._count.monitors : 0,
                  }
                : p._count,
            }
          : p,
      ),
    );

    try {
      await api.updateScreenCastPlaylist(playlist.id, { activo: next });
      await loadLists();
    } catch (e) {
      setPlaylists((prev) =>
        prev.map((p) =>
          p.id === playlist.id ? { ...p, activo: previous } : p,
        ),
      );
      toast.error(
        e instanceof Error ? e.message : 'Error al cambiar el estado',
      );
    }
  }

  function restoreItemFocus() {
    const target = itemFocusReturnRef.current;
    itemFocusReturnRef.current = null;
    window.setTimeout(() => {
      const el = document.getElementById(
        target === 'create' || !target
          ? 'sc-playlist-add-item'
          : `sc-item-edit-${target}`,
      );
      el?.focus();
    }, 0);
  }

  function closeItemPanel() {
    setItemDraft(null);
    itemBaselineRef.current = null;
    restoreItemFocus();
  }

  async function requestLeaveItemPanel() {
    if (!itemDraft) return;
    const baseline = itemBaselineRef.current;
    const dirty = !baseline || !itemDraftEquals(itemDraft, baseline);
    if (dirty) {
      const ok = await confirm({
        title: '¿Descartar cambios del ítem?',
        description: 'Se perderán los cambios no guardados.',
        confirmLabel: 'Descartar',
        cancelLabel: 'Seguir editando',
        variant: 'destructive',
      });
      if (!ok) return;
    }
    closeItemPanel();
  }

  async function openItemCreate() {
    const playlistId = await ensurePlaylistSaved();
    if (!playlistId) return;
    const draft = emptyItem();
    itemFocusReturnRef.current = 'create';
    itemBaselineRef.current = cloneItemDraft(draft);
    setItemDraft(draft);
  }

  function openItemEdit(item: ScreenCastPlaylistItemDto) {
    const draft: ItemDraft = {
      id: item.id,
      mediaUrl: item.mediaUrl,
      mediaType: item.mediaType,
      durationMs: item.durationMs,
      activo: item.activo,
    };
    itemFocusReturnRef.current = item.id;
    itemBaselineRef.current = cloneItemDraft(draft);
    setItemDraft(draft);
  }

  async function persistItem() {
    if (!editingPlaylistId || !itemDraft) return;
    const mediaUrl = itemDraft.mediaUrl.trim();
    if (!mediaUrl) {
      toast.error('La URL del medio es obligatoria');
      return;
    }
    const payload = {
      mediaUrl,
      mediaType: itemDraft.mediaType,
      durationMs: itemDraft.durationMs,
      activo: itemDraft.activo,
    };
    setSavingItem(true);
    try {
      if (itemDraft.id) {
        await api.updateScreenCastPlaylistItem(itemDraft.id, payload);
        toast.success('Ítem guardado');
      } else {
        await api.createScreenCastPlaylistItem(editingPlaylistId, payload);
        toast.success('Ítem creado');
      }
      closeItemPanel();
      await loadLists();
      await loadPlaylistDetail(editingPlaylistId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al guardar ítem');
    } finally {
      setSavingItem(false);
    }
  }

  async function duplicateItem(item: ScreenCastPlaylistItemDto) {
    if (!editingPlaylistId) return;
    try {
      await api.duplicateScreenCastPlaylistItem(item.id);
      toast.success('Ítem duplicado');
      await loadLists();
      await loadPlaylistDetail(editingPlaylistId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al duplicar ítem');
    }
  }

  async function removeItem(item: ScreenCastPlaylistItemDto) {
    if (!editingPlaylistId) return;
    const ok = await confirm({
      title: '¿Eliminar este ítem?',
      confirmLabel: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api.deleteScreenCastPlaylistItem(item.id);
      toast.success('Ítem eliminado');
      await loadLists();
      await loadPlaylistDetail(editingPlaylistId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al eliminar');
    }
  }

  async function handleItemDragEnd(event: DragEndEvent) {
    if (!editingPlaylistId || reordering) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = items.findIndex((item) => item.id === active.id);
    const newIndex = items.findIndex((item) => item.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const ordered = arrayMove(items, oldIndex, newIndex);
    setItems(ordered);
    setReordering(true);
    try {
      const updated = await api.reorderScreenCastPlaylistItems(
        editingPlaylistId,
        ordered.map((i) => i.id),
      );
      setItems(updated);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al reordenar');
      await loadPlaylistDetail(editingPlaylistId);
    } finally {
      setReordering(false);
    }
  }

  function openMonitorCreate() {
    setMonitorDraft(emptyMonitorDraft());
    setMonitorDialogOpen(true);
  }

  function openMonitorEdit(m: ScreenCastMonitorDto) {
    setMonitorDraft({
      id: m.id,
      screenKey: m.screenKey,
      name: m.name,
      location: m.location ?? '',
      orientation: m.orientation ?? 'LANDSCAPE',
      playlistId: m.playlistId ?? '',
      photoUrl: m.photoUrl ?? '',
      controlProtocol: m.controlProtocol ?? 'NONE',
      bridgeId: m.bridgeId ?? '',
      macAddress: m.macAddress ?? '',
      lanIp: m.lanIp ?? '',
    });
    setMonitorDialogOpen(true);
  }

  function closeMonitorDialog() {
    setMonitorDialogOpen(false);
    setMonitorDraft(null);
    setUploadingMonitorPhoto(false);
  }

  async function uploadMonitorPhoto(file: File) {
    if (!monitorDraft) return;
    if (!file.type.startsWith('image/') || file.type === 'image/gif') {
      toast.error('Usa una foto JPG o PNG');
      return;
    }
    setUploadingMonitorPhoto(true);
    try {
      const uploaded = await api.uploadScreenCastMedia(file);
      setMonitorDraft({ ...monitorDraft, photoUrl: uploaded.url });
      toast.success('Foto subida');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al subir la foto');
    } finally {
      setUploadingMonitorPhoto(false);
    }
  }

  async function saveMonitorDraft() {
    if (!monitorDraft) return;
    const screenKey = monitorDraft.screenKey.trim().toLowerCase();
    const name = monitorDraft.name.trim();
    if (!screenKey || !name) {
      toast.error('ID y nombre son obligatorios');
      return;
    }
    const payload = {
      screenKey,
      name,
      location: monitorDraft.location.trim() || undefined,
      orientation: monitorDraft.orientation,
      playlistId: monitorDraft.playlistId || null,
      photoUrl: monitorDraft.photoUrl.trim() || null,
    };
    setSavingMonitor(true);
    try {
      if (monitorDraft.id) {
        await api.updateScreenCastMonitor(monitorDraft.id, payload);
        await api.updateScreenCastMonitorControl(monitorDraft.id, {
          controlProtocol: monitorDraft.controlProtocol,
          bridgeId: monitorDraft.bridgeId || null,
          macAddress: monitorDraft.macAddress.trim() || null,
          lanIp: monitorDraft.lanIp.trim() || null,
        });
        toast.success('Monitor actualizado');
      } else {
        const created = await api.createScreenCastMonitor(payload);
        if (
          monitorDraft.controlProtocol !== 'NONE' ||
          monitorDraft.bridgeId ||
          monitorDraft.macAddress.trim() ||
          monitorDraft.lanIp.trim()
        ) {
          await api.updateScreenCastMonitorControl(created.id, {
            controlProtocol: monitorDraft.controlProtocol,
            bridgeId: monitorDraft.bridgeId || null,
            macAddress: monitorDraft.macAddress.trim() || null,
            lanIp: monitorDraft.lanIp.trim() || null,
          });
        }
        toast.success('Monitor creado');
      }
      closeMonitorDialog();
      setPreviewKey((k) => k + 1);
      await loadLists();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al guardar');
    } finally {
      setSavingMonitor(false);
    }
  }

  async function toggleBlackout(monitor: ScreenCastMonitorDto) {
    setControlBusyId(monitor.id);
    try {
      await api.setScreenCastMonitorBlackout(monitor.id, !monitor.blackout);
      toast.success(
        monitor.blackout ? 'Modo noche desactivado' : 'Modo noche activado',
      );
      await loadLists();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error en modo noche');
    } finally {
      setControlBusyId(null);
    }
  }

  async function reloadMonitorPlayer(monitor: ScreenCastMonitorDto, hard = false) {
    setControlBusyId(monitor.id);
    try {
      await api.reloadScreenCastMonitor(monitor.id, hard);
      toast.success(hard ? 'Recarga forzada enviada' : 'Recarga enviada');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al recargar');
    } finally {
      setControlBusyId(null);
    }
  }

  async function powerMonitor(monitor: ScreenCastMonitorDto, action: 'ON' | 'OFF') {
    setControlBusyId(monitor.id);
    try {
      const result = await api.powerScreenCastMonitor(monitor.id, action);
      if (result.result === 'TOKEN_REQUIRED') {
        toast.error(result.message || 'Vincula la TV primero');
      } else {
        toast.success(action === 'ON' ? 'Encendido enviado' : 'Apagado enviado');
      }
      await loadLists();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error de energía');
    } finally {
      setControlBusyId(null);
    }
  }

  async function linkTv(monitor: ScreenCastMonitorDto) {
    setControlBusyId(monitor.id);
    setPairingMonitorId(monitor.id);
    setPairingSecondsLeft(45);
    const tick = window.setInterval(() => {
      setPairingSecondsLeft((s) => {
        if (s <= 1) {
          window.clearInterval(tick);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    try {
      const result = await api.linkScreenCastTv(monitor.id);
      toast.success(result.message || 'Acepta el permiso en el televisor');
      window.setTimeout(() => {
        setPairingMonitorId(null);
        setControlBusyId(null);
        void loadLists();
      }, result.timeoutMs || 45_000);
    } catch (e) {
      window.clearInterval(tick);
      setPairingMonitorId(null);
      setPairingSecondsLeft(0);
      setControlBusyId(null);
      toast.error(e instanceof Error ? e.message : 'Error al vincular');
    }
  }

  async function createBridge() {
    const name = bridgeName.trim();
    const siteKey = bridgeSiteKey.trim().toLowerCase();
    if (!name || !siteKey) {
      toast.error('Nombre y sede son obligatorios');
      return;
    }
    try {
      const created = await api.createScreenCastBridge({ name, siteKey });
      setLastBridgeSecret(created.bridgeSecret);
      setBridgeName('');
      setBridgeSiteKey('');
      toast.success('Puente creado — copia el secreto ahora');
      await loadLists();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al crear puente');
    }
  }

  async function rotateBridge(id: string) {
    try {
      const row = await api.rotateScreenCastBridgeSecret(id);
      setLastBridgeSecret(row.bridgeSecret);
      toast.success('Secreto rotado — cópialo ahora');
      await loadLists();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al rotar secreto');
    }
  }

  async function removeBridge(bridge: ScreenCastBridgeDto) {
    const ok = await confirm({
      title: `¿Eliminar puente ${bridge.name}?`,
      confirmLabel: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api.deleteScreenCastBridge(bridge.id);
      toast.success('Puente eliminado');
      await loadLists();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al eliminar puente');
    }
  }

  async function removeMonitor(monitor: ScreenCastMonitorDto) {
    const ok = await confirm({
      title: `¿Eliminar ${monitor.name}?`,
      confirmLabel: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await api.deleteScreenCastMonitor(monitor.id);
      toast.success('Monitor eliminado');
      await loadLists();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al eliminar');
    }
  }

  async function syncAllMonitors(targets: ScreenCastMonitorDto[]) {
    if (targets.length === 0) {
      toast.error('No hay monitores para sincronizar');
      return;
    }
    setSyncingAll(true);
    try {
      let notified: number;
      if (targets.length === monitors.length) {
        const result = await api.syncAllScreenCastMonitors();
        notified = result.notified;
      } else {
        notified = 0;
        for (const monitor of targets) {
          const result = await api.syncScreenCastMonitor(monitor.id);
          notified += result.notified;
        }
      }
      toast.success(
        notified === 1
          ? '1 pantalla notificada'
          : `${notified} pantallas notificadas`,
      );
      setPreviewKey((k) => k + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al sincronizar');
    } finally {
      setSyncingAll(false);
    }
  }

  async function syncOneMonitor(monitor: ScreenCastMonitorDto) {
    setSyncingMonitorId(monitor.id);
    try {
      const result = await api.syncScreenCastMonitor(monitor.id);
      toast.success(
        result.notified > 0
          ? `Pantalla «${monitor.name}» sincronizada`
          : `«${monitor.name}» no está conectada`,
      );
      setPreviewKey((k) => k + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al sincronizar');
    } finally {
      setSyncingMonitorId(null);
    }
  }

  async function copyUrl(
    screenKey: string,
    path: '/screen-cast' | '/kiosk' = '/screen-cast',
  ) {
    try {
      await navigator.clipboard.writeText(playerUrl(screenKey, path));
      toast.success(
        path === '/kiosk' ? 'Enlace de recuperación copiado' : 'URL copiada',
      );
    } catch {
      toast.error('No se pudo copiar');
    }
  }

  function selectMonitorForPreview(monitorId: string) {
    setPreviewMonitorId(monitorId);
    setPreviewKey((k) => k + 1);
    setActiveTab('preview');
  }

  function goToPlaylistFromMonitor(playlistId: string | null | undefined) {
    if (!playlistId) return;
    setActiveTab('playlists');
    openPlaylistEditor(playlistId);
  }

  const playlistQuery = playlistSearch.trim().toLocaleLowerCase();
  const livePlaylistIds = new Set(
    monitors
      .filter(
        (monitor) =>
          monitor.online &&
          (monitor.scheduleActive?.playlistId ?? monitor.playlistId),
      )
      .map(
        (monitor) =>
          monitor.scheduleActive?.playlistId ?? monitor.playlistId!,
      ),
  );
  const filteredPlaylists = playlists.filter((playlist) => {
    const matchesSearch =
      !playlistQuery ||
      playlist.name.toLocaleLowerCase().includes(playlistQuery);
    const isLive = livePlaylistIds.has(playlist.id);
    const matchesLive =
      playlistLiveFilter === 'all' ||
      (playlistLiveFilter === 'live' ? isLive : !isLive);
    const matchesActivo =
      playlistActivoFilter === 'all' ||
      (playlistActivoFilter === 'active'
        ? playlist.activo
        : !playlist.activo);
    return matchesSearch && matchesLive && matchesActivo;
  });
  const hasPlaylistFilters = !!(
    playlistQuery ||
    playlistLiveFilter !== 'all' ||
    playlistActivoFilter !== 'all'
  );
  function resetPlaylistFilters() {
    setPlaylistSearch('');
    setPlaylistLiveFilter('all');
    setPlaylistActivoFilter('all');
  }

  const monitorQuery = monitorSearch.trim().toLocaleLowerCase();
  const hasMonitorFilters = !!(monitorQuery || connectionFilter !== 'all' || assignmentFilter !== 'all');
  const filteredMonitors = monitors.filter((monitor) =>
    (!monitorQuery || [monitor.name, monitor.screenKey, monitor.location, monitor.playlistName]
      .some((value) => value?.toLocaleLowerCase().includes(monitorQuery))) &&
    (connectionFilter === 'all' || (connectionFilter === 'online' ? monitor.online : !monitor.online)) &&
    (assignmentFilter === 'all' || (assignmentFilter === 'assigned' ? !!monitor.playlistId : !monitor.playlistId)),
  );
  const connectedCount = monitors.filter((monitor) => monitor.online).length;
  const unassignedCount = monitors.filter((monitor) => !monitor.playlistId).length;
  function resetMonitorFilters() {
    setMonitorSearch('');
    setConnectionFilter('all');
    setAssignmentFilter('all');
  }

  if (loading) return <PageLoading />;

  const previewMonitor =
    monitors.find((m) => m.id === previewMonitorId) ?? monitors[0] ?? null;
  const previewScreenKey = previewMonitor?.screenKey;
  const itemDurationSec = itemDraft
    ? Math.max(1, Math.round(itemDraft.durationMs / 1000))
    : 10;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transmisión a pantallas"
        description="Configura listas de reproducción y monitores quiosco desde un solo panel."
      />

      {error ? <AlertBanner>{error}</AlertBanner> : null}

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as AdminTab)}
      >
        <TabsList>
          <TabsTrigger value="playlists">Listas de reproducción</TabsTrigger>
          <TabsTrigger value="monitors">Monitores</TabsTrigger>
          <TabsTrigger value="schedule">Programación</TabsTrigger>
          <TabsTrigger value="preview">Vista previa</TabsTrigger>
        </TabsList>

        <TabsContent value="playlists" className="space-y-4">
              <section className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="flex items-center gap-2 text-lg font-medium">
                      <ListMusic size={18} />
                      Listas de reproducción
                    </h3>
                    <p className="mt-1 text-sm text-muted">
                      Playlists reutilizables con imágenes, GIFs y videos.
                    </p>
                  </div>
                  <Button type="button" onClick={openCreatePlaylist}>
                    <Plus size={16} />
                    Nueva playlist
                  </Button>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <label className="grid min-w-0 flex-1 basis-64 gap-1 text-sm">
                    Buscar playlist
                    <Input
                      type="search"
                      placeholder="Nombre de la playlist"
                      value={playlistSearch}
                      onChange={(event) =>
                        setPlaylistSearch(event.target.value)
                      }
                    />
                  </label>
                  <div className="grid gap-1 text-sm">
                    <Label htmlFor="playlist-live">Live</Label>
                    <Select
                      value={playlistLiveFilter}
                      onValueChange={setPlaylistLiveFilter}
                    >
                      <SelectTrigger id="playlist-live" className="w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas</SelectItem>
                        <SelectItem value="live">En vivo</SelectItem>
                        <SelectItem value="idle">Sin live</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1 text-sm">
                    <Label htmlFor="playlist-activo">Estado</Label>
                    <Select
                      value={playlistActivoFilter}
                      onValueChange={setPlaylistActivoFilter}
                    >
                      <SelectTrigger id="playlist-activo" className="w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas</SelectItem>
                        <SelectItem value="active">Activas</SelectItem>
                        <SelectItem value="inactive">Inactivas</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {hasPlaylistFilters ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={resetPlaylistFilters}
                    >
                      Restablecer filtros
                    </Button>
                  ) : null}
                </div>
                <p role="status" className="text-sm text-muted-foreground">
                  {filteredPlaylists.length} de {playlists.length} playlists
                </p>

                {playlists.length === 0 ? (
                  <EmptyState
                    title="Sin playlists"
                    description="Crea una lista y añade imágenes o videos."
                  />
                ) : filteredPlaylists.length === 0 ? (
                  <EmptyState
                    title="Sin coincidencias"
                    description="Prueba otra búsqueda o restablece los filtros."
                  />
                ) : (
                  <TableShell>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Nombre</TableHead>
                          <TableHead>Vista previa</TableHead>
                          <TableHead>Estado</TableHead>
                          <TableHead>Ítems</TableHead>
                          <TableHead>Monitores</TableHead>
                          <TableHead className="w-36" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredPlaylists.map((p) => {
                          const assigned = p.monitors ?? [];
                          const liveMonitorNames = monitors
                            .filter(
                              (monitor) =>
                                monitor.online &&
                                (monitor.scheduleActive?.playlistId ??
                                  monitor.playlistId) === p.id,
                            )
                            .map((monitor) => monitor.name);
                          return (
                            <TableRow key={p.id}>
                              <TableCell className="font-medium">
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    className="text-left hover:underline"
                                    onClick={() => openPlaylistEditor(p.id)}
                                  >
                                    {p.name}
                                  </button>
                                  {p.activo ? (
                                    <LivePlaylistBadge
                                      monitorNames={liveMonitorNames}
                                    />
                                  ) : null}
                                </div>
                              </TableCell>
                              <TableCell>
                                <PlaylistPreviewStack
                                  items={p.previewItems ?? []}
                                />
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-2">
                                  <Switch
                                    checked={p.activo}
                                    onCheckedChange={(checked) =>
                                      void togglePlaylistActivo(p, checked)
                                    }
                                    aria-label={
                                      p.activo
                                        ? `Desactivar ${p.name}`
                                        : `Activar ${p.name}`
                                    }
                                  />
                                  <span className="text-sm text-muted-foreground">
                                    {p.activo ? 'Activa' : 'Inactiva'}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell>{p._count?.items ?? 0}</TableCell>
                              <TableCell>
                                <MonitorAvatarStack monitors={assigned} />
                              </TableCell>
                              <TableCell>
                                <div className="flex justify-end gap-1">
                                  <IconActionButton
                                    variant="ghost"
                                    label="Editar"
                                    onClick={() => openPlaylistEditor(p.id)}
                                  >
                                    <Pencil size={16} />
                                  </IconActionButton>
                                  <IconActionButton
                                    variant="ghost"
                                    label="Duplicar"
                                    onClick={() => void duplicatePlaylist(p)}
                                  >
                                    <CopyPlus size={16} />
                                  </IconActionButton>
                                  <IconActionButton
                                    variant="ghost"
                                    label="Eliminar"
                                    onClick={() => void removePlaylist(p)}
                                  >
                                    <Trash2 size={16} />
                                  </IconActionButton>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </TableShell>
                )}
              </section>
            </TabsContent>

            <TabsContent value="monitors" className="space-y-4">
              <section className="space-y-3 rounded-lg border p-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium">Puentes LAN (fase 2b)</h3>
                    <p className="text-xs text-muted-foreground">
                      Un agente por sede para WoL / MDC / Consumer WS. El secreto
                      solo se muestra al crear o rotar.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="bridge-name">Nombre</Label>
                    <Input
                      id="bridge-name"
                      value={bridgeName}
                      placeholder="Sede Miraflores"
                      onChange={(e) => setBridgeName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="bridge-site">Sede (clave)</Label>
                    <Input
                      id="bridge-site"
                      value={bridgeSiteKey}
                      placeholder="miraflores"
                      onChange={(e) => setBridgeSiteKey(e.target.value)}
                    />
                  </div>
                  <Button type="button" onClick={() => void createBridge()}>
                    Crear puente
                  </Button>
                </div>
                {lastBridgeSecret ? (
                  <AlertBanner variant="info" onDismiss={() => setLastBridgeSecret(null)}>
                    <p className="font-medium">Secreto del puente (cópialo ahora)</p>
                    <p className="mt-1 break-all font-mono text-xs">
                      {lastBridgeSecret}
                    </p>
                  </AlertBanner>
                ) : null}
                {bridges.length > 0 ? (
                  <ul className="space-y-2 text-sm">
                    {bridges.map((bridge) => (
                      <li
                        key={bridge.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2"
                      >
                        <div>
                          <p className="font-medium">
                            {bridge.name}{' '}
                            <Badge
                              variant={bridge.online ? 'default' : 'secondary'}
                            >
                              {bridge.online ? 'Online' : 'Offline'}
                            </Badge>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {bridge.siteKey} · {bridge.monitorCount} monitores ·{' '}
                            <span className="font-mono">{bridge.id}</span>
                          </p>
                        </div>
                        <div className="flex gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void rotateBridge(bridge.id)}
                          >
                            Rotar secreto
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void removeBridge(bridge)}
                          >
                            Eliminar
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Sin puentes todavía.
                  </p>
                )}
              </section>

              <section className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="flex items-center gap-2 text-lg font-medium">
                      <Monitor size={18} />
                      Monitores
                    </h3>
                    <p className="mt-1 text-sm text-muted">
                      Registra pantallas físicas y asigna una playlist.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={syncingAll || filteredMonitors.length === 0}
                      onClick={() => void syncAllMonitors(filteredMonitors)}
                    >
                      <RefreshCw
                        size={16}
                        className={syncingAll ? 'animate-spin' : undefined}
                      />
                      {hasMonitorFilters
                        ? `Sincronizar visibles (${filteredMonitors.length})`
                        : `Sincronizar todos (${monitors.length})`}
                    </Button>
                    <Button type="button" onClick={openMonitorCreate}>
                      <Plus size={16} />
                      Nuevo monitor
                    </Button>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  {[
                    ['Total', monitors.length],
                    ['Conectados', connectedCount],
                    ['Desconectados', monitors.length - connectedCount],
                    ['Sin playlist', unassignedCount],
                  ].map(([label, count]) => (
                    <div key={label} className="rounded-lg border bg-card p-3">
                      <dt className="text-sm text-muted-foreground">{label}</dt>
                      <dd className="mt-1 text-xl font-semibold tabular-nums">
                        {count}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="grid min-w-0 flex-1 basis-64 gap-1 text-sm">
                    Buscar monitores
                    <Input
                      type="search"
                      placeholder="Nombre, identificador, ubicación o playlist"
                      value={monitorSearch}
                      onChange={(event) => setMonitorSearch(event.target.value)}
                    />
                  </label>
                  <div className="grid gap-1 text-sm">
                    <Label htmlFor="monitor-connection">Conexión</Label>
                    <Select
                      value={connectionFilter}
                      onValueChange={setConnectionFilter}
                    >
                      <SelectTrigger
                        id="monitor-connection"
                        className="w-44"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas</SelectItem>
                        <SelectItem value="online">Conectados</SelectItem>
                        <SelectItem value="offline">Desconectados</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1 text-sm">
                    <Label htmlFor="monitor-assignment">Asignación</Label>
                    <Select
                      value={assignmentFilter}
                      onValueChange={setAssignmentFilter}
                    >
                      <SelectTrigger
                        id="monitor-assignment"
                        className="w-44"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas</SelectItem>
                        <SelectItem value="assigned">Con playlist</SelectItem>
                        <SelectItem value="unassigned">Sin playlist</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {hasMonitorFilters ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={resetMonitorFilters}
                    >
                      Restablecer filtros
                    </Button>
                  ) : null}
                </div>
                <p role="status" className="text-sm text-muted-foreground">
                  {filteredMonitors.length} de {monitors.length} monitores
                </p>
                {monitors.length === 0 ? (
                  <EmptyState
                    title="Sin monitores"
                    description="Crea el primero para obtener su URL de reproducción."
                  />
                ) : filteredMonitors.length === 0 ? (
                  <EmptyState
                    title="Sin coincidencias"
                    description="Prueba otra búsqueda o restablece los filtros."
                  />
                ) : (
                  <TableShell>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Estado</TableHead>
                          <TableHead>Nombre</TableHead>
                          <TableHead>Dispositivo</TableHead>
                          <TableHead>ID</TableHead>
                          <TableHead>Orientación</TableHead>
                          <TableHead>Reproducción</TableHead>
                          <TableHead>Playlist</TableHead>
                          <TableHead className="w-72 text-right">
                            Acciones
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredMonitors.map((m) => {
                          const slideLabel =
                            m.online &&
                            m.playbackTotal != null &&
                            m.playbackTotal > 0 &&
                            m.playbackIndex != null
                              ? `${m.playbackIndex + 1}/${m.playbackTotal}`
                              : '—';
                          return (
                            <TableRow key={m.id}>
                              <TableCell>
                                <div className="space-y-1.5">
                                  <OnlineStatusBadge
                                    online={m.online}
                                    lastSeenAt={m.lastSeenAt}
                                  />
                                  <p className="text-xs text-muted-foreground">
                                    Última conexión:{' '}
                                    {formatLastSeen(m.lastSeenAt)}
                                  </p>
                                  {m.scheduleActive ? (
                                    <div>
                                      <ScheduleActiveBadge
                                        scheduleActive={m.scheduleActive}
                                      />
                                    </div>
                                  ) : null}
                                  <MonitorPlaybackError
                                    monitor={m}
                                    className="max-w-56 text-xs"
                                  />
                                </div>
                              </TableCell>
                              <TableCell className="font-medium">
                                <div className="flex items-center gap-2">
                                  <MonitorAvatar
                                    name={m.name}
                                    photoUrl={m.photoUrl}
                                  />
                                  <div>
                                    <p>{m.name}</p>
                                    {m.location ? (
                                      <p className="text-xs font-normal text-muted-foreground">
                                        {m.location}
                                      </p>
                                    ) : null}
                                    <p className="text-xs font-normal text-muted-foreground">
                                      {powerStateLabel(m.powerState)}
                                      {m.blackout
                                        ? m.blackoutAcked
                                          ? ' · noche OK'
                                          : ' · noche pendiente'
                                        : ''}
                                    </p>
                                  </div>
                                </div>
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                <div className="space-y-0.5">
                                  <p>{m.deviceModel || '—'}</p>
                                  <p className="font-mono">
                                    {m.lanIp || 'sin IP'}
                                  </p>
                                  <p className="font-mono">
                                    {m.macAddress || 'sin MAC'}
                                  </p>
                                  {m.isTizenShell ? (
                                    <Badge variant="secondary">Tizen</Badge>
                                  ) : null}
                                </div>
                              </TableCell>
                              <TableCell className="font-mono text-sm">
                                {m.screenKey}
                              </TableCell>
                              <TableCell>
                                {orientationLabel(m.orientation)}
                              </TableCell>
                              <TableCell className="tabular-nums">
                                {slideLabel}
                              </TableCell>
                              <TableCell>
                                {m.playlistName ? (
                                  <button
                                    type="button"
                                    className="flex max-w-56 items-center gap-2 text-left text-sm underline-offset-2 hover:underline"
                                    onClick={() =>
                                      goToPlaylistFromMonitor(m.playlistId)
                                    }
                                  >
                                    {m.playlistPreview ? (
                                      <span className="size-8 shrink-0 overflow-hidden rounded bg-muted">
                                        <MediaThumb
                                          mediaUrl={
                                            m.playlistPreview.mediaUrl
                                          }
                                          mediaType={
                                            m.playlistPreview.mediaType
                                          }
                                          className="h-full w-full"
                                        />
                                      </span>
                                    ) : (
                                      <span className="flex size-8 shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
                                        <Film size={14} />
                                      </span>
                                    )}
                                    <span className="truncate">
                                      {m.playlistName}
                                    </span>
                                  </button>
                                ) : (
                                  <span className="text-muted-foreground">
                                    Sin asignar
                                  </span>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-wrap justify-end gap-1">
                                  <IconActionButton
                                    variant="ghost"
                                    label={
                                      m.blackout
                                        ? 'Salir de modo noche'
                                        : 'Modo noche'
                                    }
                                    disabled={controlBusyId === m.id}
                                    onClick={() => void toggleBlackout(m)}
                                  >
                                    {m.blackout ? (
                                      <Sun size={16} />
                                    ) : (
                                      <Moon size={16} />
                                    )}
                                  </IconActionButton>
                                  <IconActionButton
                                    variant="ghost"
                                    label="Recargar player"
                                    disabled={controlBusyId === m.id}
                                    onClick={() => void reloadMonitorPlayer(m)}
                                  >
                                    <RotateCcw size={16} />
                                  </IconActionButton>
                                  {m.controlProtocol === 'CONSUMER_WS' &&
                                  !m.hasControlAuthToken ? (
                                    <IconActionButton
                                      variant="ghost"
                                      label={
                                        pairingMonitorId === m.id
                                          ? `Vincular (${pairingSecondsLeft}s)`
                                          : 'Vincular TV'
                                      }
                                      disabled={
                                        controlBusyId === m.id ||
                                        !m.bridgeOnline
                                      }
                                      onClick={() => void linkTv(m)}
                                    >
                                      <Link2 size={16} />
                                    </IconActionButton>
                                  ) : null}
                                  {m.controlProtocol &&
                                  m.controlProtocol !== 'NONE' ? (
                                    <>
                                      <IconActionButton
                                        variant="ghost"
                                        label="Encender"
                                        disabled={
                                          controlBusyId === m.id ||
                                          !m.bridgeOnline ||
                                          m.powerState === 'POWERING_ON' ||
                                          m.powerState === 'ON'
                                        }
                                        onClick={() =>
                                          void powerMonitor(m, 'ON')
                                        }
                                      >
                                        <Power size={16} />
                                      </IconActionButton>
                                      <IconActionButton
                                        variant="ghost"
                                        label="Apagar físico"
                                        disabled={
                                          controlBusyId === m.id ||
                                          !m.bridgeOnline ||
                                          m.powerState === 'POWERING_OFF' ||
                                          m.powerState === 'OFF'
                                        }
                                        onClick={() =>
                                          void powerMonitor(m, 'OFF')
                                        }
                                      >
                                        <Power
                                          size={16}
                                          className="text-destructive"
                                        />
                                      </IconActionButton>
                                    </>
                                  ) : null}
                                  <IconActionButton
                                    variant="ghost"
                                    label="Previsualizar"
                                    onClick={() =>
                                      selectMonitorForPreview(m.id)
                                    }
                                  >
                                    <Eye size={16} />
                                  </IconActionButton>
                                  <IconActionButton
                                    variant="ghost"
                                    label="Sincronizar"
                                    disabled={syncingMonitorId === m.id}
                                    onClick={() => void syncOneMonitor(m)}
                                  >
                                    <RefreshCw
                                      size={16}
                                      className={
                                        syncingMonitorId === m.id
                                          ? 'animate-spin'
                                          : undefined
                                      }
                                    />
                                  </IconActionButton>
                                  <IconActionButton
                                    variant="ghost"
                                    label="Copiar URL"
                                    onClick={() => void copyUrl(m.screenKey)}
                                  >
                                    <Copy size={16} />
                                  </IconActionButton>
                                  <IconActionButton
                                    variant="ghost"
                                    label="Copiar enlace de recuperación"
                                    onClick={() =>
                                      void copyUrl(m.screenKey, '/kiosk')
                                    }
                                  >
                                    <LifeBuoy size={16} aria-hidden="true" />
                                  </IconActionButton>
                                  <IconActionButton
                                    variant="ghost"
                                    label="Editar"
                                    onClick={() => openMonitorEdit(m)}
                                  >
                                    <Pencil size={16} />
                                  </IconActionButton>
                                  <IconActionButton
                                    variant="ghost"
                                    label="Eliminar"
                                    onClick={() => void removeMonitor(m)}
                                  >
                                    <Trash2 size={16} />
                                  </IconActionButton>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </TableShell>
                )}
              </section>
            </TabsContent>

        <TabsContent value="schedule" className="space-y-4">
          <ScreenCastSchedulePanel
            monitors={monitors}
            playlists={playlists}
            monthCursor={scheduleMonthCursor}
            onMonthChange={setScheduleMonthCursor}
            onChanged={() => void loadLists()}
          />
        </TabsContent>

        <TabsContent value="preview" className="space-y-4">
          {previewScreenKey && previewMonitor ? (
            <div className="space-y-4">
              <div className="w-full max-w-sm space-y-2">
                <Label htmlFor="sc-preview-monitor">
                  Monitor a previsualizar
                </Label>
                <Select
                  value={previewMonitor.id}
                  onValueChange={(id) => selectMonitorForPreview(id)}
                >
                  <SelectTrigger id="sc-preview-monitor">
                    <SelectValue placeholder="Elige un monitor" />
                  </SelectTrigger>
                  <SelectContent>
                    {monitors.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} ({m.screenKey})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)] lg:items-start">
                <div className="flex justify-center lg:justify-start">
                  <div
                    key={`${previewKey}-${previewMonitor.id}`}
                    className={cn(
                      'overflow-hidden rounded-lg border border-border bg-black shadow-sm',
                      isScreenCastPortrait(previewMonitor.orientation)
                        ? 'aspect-9/16 w-[min(100%,360px)]'
                        : 'aspect-video w-full max-w-4xl',
                    )}
                  >
                    <iframe
                      title={`Vista previa ${previewMonitor.name}`}
                      src={`/screen-cast?id=${encodeURIComponent(previewScreenKey)}&preview=1`}
                      className="h-full w-full border-0 bg-black"
                      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                    />
                  </div>
                </div>

                <aside className="space-y-4 rounded-lg border border-border bg-card p-4">
                  <h3 className="text-sm font-medium">Estado del monitor</h3>
                  <div className="space-y-3 text-sm">
                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Playlist</p>
                      {previewMonitor.scheduleActive ? (
                        <div className="space-y-2">
                          <p className="font-medium">
                            {previewMonitor.scheduleActive.playlistName}
                          </p>
                          <ScheduleActiveBadge
                            scheduleActive={previewMonitor.scheduleActive}
                          />
                          {previewMonitor.playlistName ? (
                            <p className="text-xs text-muted-foreground">
                              Por defecto: {previewMonitor.playlistName}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <p className="font-medium">
                          {previewMonitor.playlistName ??
                            'Sin playlist asignada'}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <p className="text-xs text-muted-foreground">Conexión</p>
                      <OnlineStatusBadge
                        online={previewMonitor.online}
                        lastSeenAt={previewMonitor.lastSeenAt}
                      />
                      <p className="text-xs text-muted-foreground">
                        Última conexión:{' '}
                        {formatLastSeen(previewMonitor.lastSeenAt)}
                      </p>
                    </div>

                    {previewMonitor.online &&
                    previewMonitor.playbackTotal != null &&
                    previewMonitor.playbackTotal > 0 &&
                    previewMonitor.playbackIndex != null ? (
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">
                          Ítem reportado
                        </p>
                        <p className="tabular-nums font-medium">
                          {previewMonitor.playbackIndex + 1} /{' '}
                          {previewMonitor.playbackTotal}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Posición reportada por el monitor físico (no por esta
                          vista previa).
                        </p>
                      </div>
                    ) : null}

                    <MonitorPlaybackError monitor={previewMonitor} />
                  </div>
                </aside>
              </div>
            </div>
          ) : (
            <EmptyState
              title="Sin vista previa"
              description="Crea un monitor para previsualizar el reproductor."
            />
          )}
        </TabsContent>
      </Tabs>

      <Dialog
        open={playlistDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            if (itemMediaPreview || isFloatingLayerBlockingDismiss()) return;
            if (itemDraft) {
              void requestLeaveItemPanel();
              return;
            }
            closePlaylistEditor();
            return;
          }
          setPlaylistDialogOpen(true);
        }}
      >
        <DialogContent
          className="flex max-h-[min(90vh,900px)] w-[min(calc(100vw-2rem),56rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
          onPointerDownOutside={(e) => {
            if (itemMediaPreview || isFloatingLayerBlockingDismiss()) {
              e.preventDefault();
              return;
            }
            if (itemDraft) {
              e.preventDefault();
              void requestLeaveItemPanel();
            }
          }}
          onFocusOutside={(e) => {
            if (
              itemMediaPreview ||
              isFloatingLayerBlockingDismiss() ||
              itemDraft
            ) {
              e.preventDefault();
            }
          }}
          onInteractOutside={(e) => {
            if (itemMediaPreview || isFloatingLayerBlockingDismiss()) {
              e.preventDefault();
              return;
            }
            if (itemDraft) {
              e.preventDefault();
              void requestLeaveItemPanel();
            }
          }}
          onEscapeKeyDown={(e) => {
            if (itemMediaPreview) {
              e.preventDefault();
              closeItemMediaPreview();
              return;
            }
            if (isFloatingLayerBlockingDismiss()) {
              e.preventDefault();
              return;
            }
            if (itemDraft) {
              e.preventDefault();
              void requestLeaveItemPanel();
            }
          }}
        >
          {itemDraft ? (
            <>
              <DialogHeader className="shrink-0 border-b px-6 py-4">
                <button
                  type="button"
                  className="mb-2 inline-flex cursor-pointer items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                  onClick={() => void requestLeaveItemPanel()}
                >
                  <ArrowLeft size={14} aria-hidden />
                  Volver a la playlist
                </button>
                <DialogTitle>
                  {itemDraft.id ? 'Editar ítem' : 'Nuevo ítem'}
                </DialogTitle>
                <DialogDescription>
                  Duración en segundos para imagen/GIF. El video avanza al
                  terminar.
                  {playlistName.trim()
                    ? ` · Playlist: ${playlistName.trim()}`
                    : ''}
                </DialogDescription>
              </DialogHeader>

              <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
                {itemDraft.mediaUrl.trim() ? (
                  <div className="overflow-hidden rounded-md border bg-muted">
                    {itemDraft.mediaType === 'video' ? (
                      <div className="flex aspect-video flex-col items-center justify-center gap-2 text-muted-foreground">
                        <Film size={40} />
                        <span className="text-sm font-semibold tracking-wide">
                          MP4
                        </span>
                      </div>
                    ) : (
                      <img
                        src={itemDraft.mediaUrl}
                        alt=""
                        className="mx-auto max-h-56 w-full object-contain"
                      />
                    )}
                  </div>
                ) : null}

                <div className="space-y-2">
                  <Label htmlFor="sc-item-media-url">URL del medio</Label>
                  <ScreenCastMediaUrlField
                    id="sc-item-media-url"
                    value={itemDraft.mediaUrl}
                    hasPortraitMonitors={
                      playlistMonitorOrients.hasPortraitMonitors
                    }
                    hasLandscapeMonitors={
                      playlistMonitorOrients.hasLandscapeMonitors
                    }
                    onChange={(url, type, meta) =>
                      setItemDraft({
                        ...itemDraft,
                        mediaUrl: url,
                        ...(type ? { mediaType: type } : {}),
                        ...(type === 'video' &&
                        meta?.durationMs &&
                        meta.durationMs > 0
                          ? { durationMs: meta.durationMs }
                          : {}),
                      })
                    }
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Tipo</Label>
                    <Select
                      value={itemDraft.mediaType}
                      onValueChange={(v) =>
                        setItemDraft({
                          ...itemDraft,
                          mediaType: v as ScreenCastMediaType,
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="image">Imagen (JPG/PNG)</SelectItem>
                        <SelectItem value="gif">GIF</SelectItem>
                        <SelectItem value="video">Video (MP4)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="dur-sec">Duración (segundos)</Label>
                    <Input
                      id="dur-sec"
                      type="number"
                      min={1}
                      step={1}
                      value={itemDurationSec}
                      disabled={itemDraft.mediaType === 'video'}
                      onChange={(e) => {
                        const sec = Math.max(1, Number(e.target.value) || 1);
                        setItemDraft({
                          ...itemDraft,
                          durationMs: sec * 1000,
                        });
                      }}
                    />
                    <div className="flex flex-wrap gap-1">
                      {DURATION_PRESETS_SEC.map((sec) => (
                        <Button
                          key={sec}
                          type="button"
                          size="sm"
                          variant={
                            itemDraft.mediaType !== 'video' &&
                            itemDurationSec === sec
                              ? 'default'
                              : 'outline'
                          }
                          disabled={itemDraft.mediaType === 'video'}
                          onClick={() =>
                            setItemDraft({
                              ...itemDraft,
                              durationMs: sec * 1000,
                            })
                          }
                        >
                          {sec}s
                        </Button>
                      ))}
                    </div>
                    {itemDraft.mediaType === 'video' ? (
                      <p className="text-xs text-muted">
                        El video avanza al terminar (onEnded).
                      </p>
                    ) : null}
                  </div>
                </div>

                <SettingSwitchInline
                  label="Activo"
                  checked={itemDraft.activo}
                  onCheckedChange={(v) =>
                    setItemDraft({ ...itemDraft, activo: v })
                  }
                />
              </div>

              <DialogFooter className="shrink-0 border-t px-6 py-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void requestLeaveItemPanel()}
                >
                  Descartar
                </Button>
                <Button
                  type="button"
                  disabled={savingItem}
                  onClick={() => void persistItem()}
                >
                  Guardar ítem
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader className="shrink-0 border-b px-6 py-4">
                <DialogTitle>
                  {editingPlaylistId ? 'Editar playlist' : 'Nueva playlist'}
                </DialogTitle>
                <DialogDescription>
                  JPG, PNG, GIF, MP4 o MOV (iPhone → MP4). Pega una URL o elige
                  desde S3. Arrastra las celdas para reordenar.
                </DialogDescription>
              </DialogHeader>

              <div className="flex-1 space-y-6 overflow-y-auto px-6 py-4">
                {loadingPlaylist ? (
                  <p className="text-sm text-muted">Cargando playlist…</p>
                ) : (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="pl-detail-name">Nombre</Label>
                      <Input
                        id="pl-detail-name"
                        autoFocus={!editingPlaylistId}
                        value={playlistName}
                        placeholder="Ej. Lobby principal"
                        onChange={(e) => setPlaylistName(e.target.value)}
                      />
                    </div>

                    <div>
                      <h4 className="mb-3 font-medium">
                        Ítems ({items.length})
                      </h4>
                      <DndContext
                        sensors={itemSensors}
                        collisionDetection={closestCenter}
                        onDragEnd={(event) => void handleItemDragEnd(event)}
                      >
                        <SortableContext
                          items={items.map((item) => item.id)}
                          strategy={rectSortingStrategy}
                        >
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            {items.map((item) => (
                              <SortablePlaylistItemCard
                                key={item.id}
                                item={item}
                                disabled={reordering}
                                onEdit={() => openItemEdit(item)}
                                onDuplicate={() => void duplicateItem(item)}
                                onRemove={() => void removeItem(item)}
                                onPreview={() => setItemMediaPreview(item)}
                              />
                            ))}
                            <button
                              id="sc-playlist-add-item"
                              type="button"
                              className="flex aspect-video cursor-pointer items-center justify-center rounded-md border border-dashed text-muted transition-colors hover:border-foreground/40 hover:text-foreground"
                              onClick={() => void openItemCreate()}
                            >
                              <Plus size={28} aria-hidden />
                              <span className="sr-only">Añadir ítem</span>
                            </button>
                          </div>
                        </SortableContext>
                      </DndContext>
                    </div>

                    <div className="space-y-3 border-t pt-4">
                      <h4 className="font-medium">Transiciones</h4>
                      <SettingSwitchInline
                        label="Animación entre imágenes (crossfade)"
                        checked={playlistCrossfade}
                        onCheckedChange={setPlaylistCrossfade}
                        activeLabel="Activa"
                        inactiveLabel="Inactiva"
                      />
                      <SettingSwitchInline
                        label="Movimiento suave en cada imagen (Ken Burns)"
                        checked={playlistKenBurns}
                        onCheckedChange={setPlaylistKenBurns}
                        activeLabel="Activa"
                        inactiveLabel="Inactiva"
                      />
                    </div>
                  </>
                )}
              </div>

              <DialogFooter className="shrink-0 border-t px-6 py-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={closePlaylistEditor}
                >
                  Cerrar
                </Button>
                <Button
                  type="button"
                  disabled={savingMeta || loadingPlaylist}
                  onClick={() => void savePlaylistMeta()}
                >
                  {savingMeta
                    ? 'Guardando…'
                    : editingPlaylistId
                      ? 'Guardar playlist'
                      : 'Crear playlist'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(itemMediaPreview)}
        onOpenChange={(open) => {
          if (!open) closeItemMediaPreview();
        }}
      >
        <DialogContent className="gap-3 p-4 sm:max-w-[min(96vw,1100px)]">
          <DialogHeader>
            <DialogTitle>Vista previa</DialogTitle>
            <DialogDescription>
              {itemMediaPreview?.mediaType === 'video'
                ? 'Video de la playlist'
                : `Imagen de la playlist${
                    itemMediaPreview
                      ? ` · ${Math.round(itemMediaPreview.durationMs / 1000)}s`
                      : ''
                  }`}
            </DialogDescription>
          </DialogHeader>
          {itemMediaPreview ? (
            <div className="overflow-hidden rounded-md bg-black">
              {itemMediaPreview.mediaType === 'video' ? (
                <video
                  key={itemMediaPreview.mediaUrl}
                  src={itemMediaPreview.mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[min(85dvh,860px)] w-full object-contain"
                />
              ) : (
                <img
                  src={itemMediaPreview.mediaUrl}
                  alt=""
                  className="max-h-[min(85dvh,860px)] w-full object-contain"
                />
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={monitorDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            if (isFloatingLayerBlockingDismiss()) return;
            closeMonitorDialog();
            return;
          }
          setMonitorDialogOpen(true);
        }}
      >
        <DialogContent
          className="max-w-lg"
          onPointerDownOutside={(e) => {
            if (isFloatingLayerBlockingDismiss()) {
              e.preventDefault();
              return;
            }
            const t = e.target as HTMLElement | null;
            if (t?.closest('[data-slot="select-content"]')) e.preventDefault();
          }}
          onFocusOutside={(e) => {
            if (isFloatingLayerBlockingDismiss()) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (isFloatingLayerBlockingDismiss()) {
              e.preventDefault();
              return;
            }
            const t = e.target as HTMLElement | null;
            if (t?.closest('[data-slot="select-content"]')) e.preventDefault();
          }}
          onEscapeKeyDown={(e) => {
            if (isFloatingLayerBlockingDismiss()) e.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {monitorDraft?.id ? 'Editar monitor' : 'Nuevo monitor'}
            </DialogTitle>
            <DialogDescription>
              El ID de pantalla forma parte de la URL del reproductor.
            </DialogDescription>
          </DialogHeader>

          {monitorDraft ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label>Foto (opcional)</Label>
                <div className="flex flex-wrap items-center gap-3">
                  <MonitorAvatar
                    name={monitorDraft.name || monitorDraft.screenKey || 'M'}
                    photoUrl={monitorDraft.photoUrl || null}
                    className="size-14 text-sm"
                  />
                  <input
                    ref={monitorPhotoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void uploadMonitorPhoto(file);
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={uploadingMonitorPhoto}
                    onClick={() => {
                      withNativeFilePickerGuard(() => {
                        monitorPhotoInputRef.current?.click();
                      });
                    }}
                  >
                    {uploadingMonitorPhoto ? 'Subiendo…' : 'Subir foto'}
                  </Button>
                  {monitorDraft.photoUrl ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() =>
                        setMonitorDraft({ ...monitorDraft, photoUrl: '' })
                      }
                    >
                      Quitar
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="sc-key">ID de pantalla</Label>
                <Input
                  id="sc-key"
                  value={monitorDraft.screenKey}
                  placeholder="pantalla_001"
                  onChange={(e) =>
                    setMonitorDraft({
                      ...monitorDraft,
                      screenKey: e.target.value,
                    })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sc-name">Nombre</Label>
                <Input
                  id="sc-name"
                  value={monitorDraft.name}
                  onChange={(e) =>
                    setMonitorDraft({
                      ...monitorDraft,
                      name: e.target.value,
                    })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sc-loc">Ubicación</Label>
                <Input
                  id="sc-loc"
                  value={monitorDraft.location}
                  onChange={(e) =>
                    setMonitorDraft({
                      ...monitorDraft,
                      location: e.target.value,
                    })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Orientación</Label>
                <Select
                  value={monitorDraft.orientation}
                  onValueChange={(v) =>
                    setMonitorDraft({
                      ...monitorDraft,
                      orientation: v as ScreenCastOrientation,
                    })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="LANDSCAPE">
                      Horizontal (Landscape)
                    </SelectItem>
                    <SelectItem value="PORTRAIT">
                      Vertical (Portrait)
                    </SelectItem>
                    <SelectItem value="PORTRAIT_FLIPPED">
                      Vertical invertido (Portrait flipped)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Playlist</Label>
                <Select
                  value={monitorDraft.playlistId || '__none__'}
                  onValueChange={(v) =>
                    setMonitorDraft({
                      ...monitorDraft,
                      playlistId: v === '__none__' ? '' : v,
                    })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Sin playlist" />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="__none__">Sin playlist</SelectItem>
                    {playlists
                      .filter(
                        (p) =>
                          p.activo ||
                          p.id === (monitorDraft.playlistId || ''),
                      )
                      .map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.activo ? p.name : `${p.name} (inactiva)`}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Protocolo de control</Label>
                <Select
                  value={monitorDraft.controlProtocol}
                  onValueChange={(value) =>
                    setMonitorDraft({
                      ...monitorDraft,
                      controlProtocol: value as ScreenCastControlProtocol,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="NONE">Ninguno</SelectItem>
                    <SelectItem value="MDC">MDC (comercial)</SelectItem>
                    <SelectItem value="CONSUMER_WS">
                      Consumer WS (doméstica)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Puente LAN</Label>
                <Select
                  value={monitorDraft.bridgeId || '__none__'}
                  onValueChange={(value) =>
                    setMonitorDraft({
                      ...monitorDraft,
                      bridgeId: value === '__none__' ? '' : value,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Sin puente" />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value="__none__">Sin puente</SelectItem>
                    {bridges.map((bridge) => (
                      <SelectItem key={bridge.id} value={bridge.id}>
                        {bridge.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="sc-mac">MAC (WoL)</Label>
                <Input
                  id="sc-mac"
                  value={monitorDraft.macAddress}
                  placeholder="AA:BB:CC:DD:EE:FF"
                  onChange={(e) =>
                    setMonitorDraft({
                      ...monitorDraft,
                      macAddress: e.target.value,
                    })
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sc-ip">IP LAN</Label>
                <Input
                  id="sc-ip"
                  value={monitorDraft.lanIp}
                  placeholder="192.168.1.50"
                  onChange={(e) =>
                    setMonitorDraft({
                      ...monitorDraft,
                      lanIp: e.target.value,
                    })
                  }
                />
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeMonitorDialog}>
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={savingMonitor || !monitorDraft}
              onClick={() => void saveMonitorDraft()}
            >
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
